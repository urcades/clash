import tempfile
from pathlib import Path
import unittest

from round_budget import positions, summary


class RoundBudgetTest(unittest.TestCase):
    def test_late_shots_and_missing_replies_stay_at_their_original_positions(self):
        def result(elapsed, wait, handler):
            return dict(confirmation_us=elapsed, impact_dispatch_us=wait, impact_reply_us=handler,
                        trigger_us="0", contact_us="34000")

        rows = [
            (1, result("50000", "0", "16000")),
            (1, result("54000", "0", "20000")),
            (2, result("", "", "")),
            (2, result("109000", "73000", "2000")),
            (8, result("39000", "", "")),
            (12, result("", "", "")),
        ]
        self.assertEqual(list(summary(rows)), [
            ("1", 2, 2, 1, 52.0, 0.0, 18.0, 0, 1),
            ("2", 2, 1, 0, 109.0, 73.0, 2.0, 1, 0),
            ("5-12", 2, 1, 1, 39.0, "", "", 0, 0),
        ])

    def test_each_file_resets_the_position_unless_explicitly_numbered(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "volley.csv"
            path.write_text("round\n93\n42\n")
            self.assertEqual([n for n, _ in positions([path, path])], [1, 2, 1, 2])
            path.write_text("number,round\n2,42\n1,93\n")
            self.assertEqual([n for n, _ in positions([path])], [2, 1])
            path.write_text("number,round\n0,93\n")
            with self.assertRaises(ValueError):
                list(positions([path]))
