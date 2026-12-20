from contextlib import redirect_stderr
import io
import json
from pathlib import Path
import tempfile
import unittest

from round_trace import from_logs, timeline


def attempt(item, t, **extras):
    return dict(body=1, round=item, trigger_us=t, send_us=t + 10, send_end_us=t + 20, **extras)


def event(item, receipt, due, accepted=1, body=1):
    return (f"stats: trigger body={body} round={item} received_us={receipt} at_ms={receipt // 1000} "
            f"due_ms={due} dispatch_us=111 handler_us=1234 accepted={accepted}\n")


class RoundTraceTests(unittest.TestCase):
    def test_combining_cases_includes_rejections_and_restarts_round_numbers(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            match = root / "first match"
            match.mkdir()
            trace = [attempt(3, 0), attempt(4, 90000, fire_error="early")]
            (match / "result.json").write_text(json.dumps(dict(roundTrace=trace)))
            (match / "server.log").write_text(event(3, 0, 0) + event(4, 90000, 95000, accepted=0))
            log = root / "trial.log"
            log.write_text(f"before 1 2,3,1040 {match}\nafter 1 2,0,1040 {match}\n")
            duel = (log, "2,0,1040", "duel")
            bots = (log, "2,3,1040", "bots")
            rows = list(from_logs([duel, bots]))
            self.assertEqual([(r["layout"], r["number"]) for r in rows],
                             [("duel", 1), ("duel", 2), ("bots", 1), ("bots", 2)])
            self.assertEqual(rows[1]["accepted"], 0)
            self.assertEqual(rows[2]["build"], "before")
            with self.assertRaisesRegex(ValueError, "duplicate volley"):
                list(from_logs([duel, duel]))
            with self.assertRaisesRegex(ValueError, "no matches"):
                list(from_logs([(log, "3,0,1040", "nearby")]))
            result = match / "result.json"
            result.write_text("")
            with self.assertRaises(ValueError):
                list(from_logs([duel]))
            with redirect_stderr(io.StringIO()) as warnings:
                self.assertEqual(list(from_logs([duel], skip_empty=True)), [])
                self.assertIn("Empty client result", warnings.getvalue())
            result.write_text("{")
            with self.assertRaises(ValueError):
                list(from_logs([duel], skip_empty=True))

    def test_refusal_between_successes_stays_in_place(self):
        result = dict(roundTrace=[
            attempt(41, 0, fired_us=61000, shot_us=70000),
            attempt(21, 90000, fire_error_us=95000, fire_error="37 ms early"),
            attempt(13, 180000, fired_us=180500, shot_us=219000),
        ])
        log = (event(41, 1000000, 0) + event(21, 1001000, 0, body=2)
               + event(21, 1046000, 1083, accepted=0) + event(13, 1136000, 1083))
        first, rejected, last = timeline(result, log)
        self.assertIsNone(first["early_ms"])
        self.assertIsNone(first["send_gap_us"])
        self.assertEqual(rejected["accepted"], 0)
        self.assertEqual(rejected["early_ms"], 37)
        self.assertEqual(rejected["send_gap_us"], 90000)
        self.assertEqual(rejected["received_gap_us"], 46000)
        self.assertEqual(rejected["fire_error"], "37 ms early")
        self.assertIsNone(rejected["confirmation_us"])
        self.assertEqual(last["ack_latency_us"], 500)
        self.assertEqual(last["confirmation_us"], 39000)
        self.assertEqual(last["received_gap_us"], 90000)
        self.assertEqual(last["send_duration_us"], 10)

    def test_missing_server_event_breaks_gaps_and_absent_deadline_stays_blank(self):
        result = dict(roundTrace=[attempt(i, 90000 * i) for i in range(3)])
        log = event(0, 34000, 0) + event(2, 214000, "-", accepted=0)
        _, missing, last = timeline(result, log)
        self.assertIsNone(missing["accepted"])
        self.assertIsNone(last["received_gap_us"])
        self.assertIsNone(last["at_gap_ms"])
        self.assertIsNone(last["early_ms"])
        self.assertEqual(last["send_end_gap_us"], 90000)

    def test_committed_contacts_survive_gaps_and_unrelated_shooters(self):
        result = dict(roundTrace=[
            attempt(3, 0, contact_us=34000, shot_us=38000),
            attempt(2, 90000, fire_error="early"),
            attempt(1, 180000, contact_us=214000, shot_us=420000),
        ])
        last_shot = "stats: shot body=1 round=1 dispatch_us=200000 reply_us=5000"
        log = "\n".join([
            "stats: shot body=2 round=2 dispatch_us=111 reply_us=321",
            "stats: shot body=1 round=3 dispatch_us=9 reply_us=3210 followup_us=375000",
            last_shot,
        ])
        first, refused, last = timeline(result, log)
        self.assertEqual(first["impact_followup_us"], 375000)
        self.assertEqual(first["contact_latency_us"], 4000)
        self.assertIsNone(refused["impact_dispatch_us"])
        self.assertIsNone(refused["contact_latency_us"])
        self.assertEqual(last["impact_dispatch_us"], 200000)
        self.assertEqual(last["impact_reply_us"], 5000)
        self.assertEqual(last["contact_latency_us"], 206000)
        self.assertIsNone(last["impact_primary_cpu_us"])
        with self.assertRaisesRegex(ValueError, "ambiguous server event"):
            list(timeline(result, log + "\n" + last_shot))

    def test_untraced_and_ambiguous_inputs(self):
        with self.assertRaisesRegex(ValueError, "no client rounds"):
            list(timeline({}, ""))
        result = dict(roundTrace=[attempt(7, 0)])
        with self.assertRaisesRegex(ValueError, "server event"):
            list(timeline(result, event(7, 1000, 0) * 2))
        with self.assertRaisesRegex(ValueError, "client round"):
            list(timeline(dict(roundTrace=result["roundTrace"] * 2), ""))


if __name__ == "__main__":
    unittest.main()
