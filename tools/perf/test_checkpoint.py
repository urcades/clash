"""Reject partial, incomparable and incorrectly configured disk replays."""

import csv
import io
import unittest
from unittest.mock import patch

import checkpoint


class CheckpointTest(unittest.TestCase):
    def setUp(self):
        self.lines = [
            "stats: seed tables=1 block=512 index=2048 wal=0",
            "stats: replay cpu=15µs runnable=7µs",
            "stats: result cache=256 wal=72",
            "case=chain hits=123 order=0123456789abcdef state=0123456789abcdef us=22",
        ] + ["blow: 1"] * 123

    def test_requires_matching_storage_and_complete_records(self):
        key, log, metrics = checkpoint.parse(self.lines, "chain", "512")
        self.assertEqual(key[:2], ("chain", "123"))
        self.assertEqual(len(log), 123)
        self.assertEqual(tuple(map(int, metrics)), (22, 15, 7, 1, 512, 2048, 0, 256, 72))
        for lines, mode in [(self.lines, "default"), (self.lines, "wal"),
                            (self.lines[1:], "512"), (self.lines[:-1], "512"),
                            (self.lines + self.lines[:1], "512")]:
            with self.assertRaises(ValueError):
                checkpoint.parse(lines, "chain", mode)

    def test_balances_trials_and_checks_warmup_log(self):
        out = io.StringIO()
        result = checkpoint.parse(self.lines, "chain", "512")
        with patch.dict(checkpoint.HITS, {"chain": 123}, clear=True), \
                patch.object(checkpoint, "run", return_value=result) as play:
            checkpoint.compare("example", 6, csv.writer(out))
            self.assertEqual(play.call_count, 21)
            rows = list(csv.DictReader(io.StringIO(out.getvalue())))
            self.assertEqual(len(rows), 18)
            self.assertEqual({row["execution_order"] for row in rows},
                             {"/".join(order) for order in checkpoint.ORDERS})
            altered = (result[0], ["a different strike"], result[2])
            play.side_effect = [result, result, result, altered]
            with self.assertRaisesRegex(ValueError, "changed the combat result"):
                checkpoint.compare("example", 6, csv.writer(out))


if __name__ == "__main__":
    unittest.main()
