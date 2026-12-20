import unittest

from fold3.probes import counts


class ProbeTest(unittest.TestCase):
    def test_separates_tables_and_counts_misses_and_repeated_blocks(self):
        a = "probe 1 30 18 2 5 1"
        b = "probe 2 30 9 1 4 0"
        samples = [a, "feeds: start", a, b, a, "unrelated", "feeds: end", b]
        self.assertEqual(counts(samples), (3, 2, 2, 2, 45, 5, 14))

    def test_refuses_truncation_unexpected_markers_and_bad_counts(self):
        begin, end, row = "feeds: start", "feeds: end", "probe 1 30 9 1 4 0"
        for lines in [[begin, row], [begin, end], [end, row], [begin, row, begin, end],
                      [begin, row, end, end], [begin, "probe 1 30 1 2 3 4", end]]:
            with self.assertRaises(ValueError):
                counts(lines)
