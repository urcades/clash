import unittest

from serial_budget import FIELDS, latency, summary


class SerialBudgetTest(unittest.TestCase):
    def test_order_overlap_and_idle_time(self):
        # Shot one just meets its deadline. Its follow-up outlasts the
        # next two contacts. The fourth arrives after all prior work.
        shots = [(0, 34000, 16000, 200000, 54000), (90000, 124000, 2000, 4000, 163000),
                 (180000, 214000, 3000, 0, 80000), (270000, 304000, 1000, 0, 37000)]
        self.assertEqual(list(latency(shots, 1, 1)), [50000, 162000, 79000, 35000])
        self.assertEqual(list(latency(shots, .5, 1)), [42000, 153000, 68500, 34500])
        self.assertEqual(list(latency(shots, 1, .5)), [50000, 62000, 37000, 35000])

    def test_incomplete_volleys_are_reported_and_never_spliced_together(self):
        def row(pair, n):
            start = 90000 * n
            fields = dict(zip(FIELDS, map(str, (start, start + 34000, 16000, 0, 50001))))
            return dict(layout="bots", build="before", body=1, number=n, pair=pair, **fields)

        good = [row(1, i) for i in range(1, 13)]
        missing = [row(2, i) for i in range(1, 13)]
        missing[3]["impact_followup_cpu_us"] = ""
        result = list(summary(good[::-1] + missing + [row(3, 1)]))
        self.assertEqual(result, [("bots", "before", 2, 12, 0, 12, 12, 12, 12, 12)])
        with self.assertRaises(ValueError):
            list(summary(good + good))
        good[7]["body"] = 2
        with self.assertRaises(ValueError):
            list(summary(good))
        good[7]["body"] = 1
        good[7]["trigger_us"] = "0"
        with self.assertRaises(ValueError):
            list(summary(good))
