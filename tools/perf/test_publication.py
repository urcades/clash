import re
from collections import Counter
from pathlib import Path
import unittest

from publication import publication


class PublicationTest(unittest.TestCase):
    def test_counts_delivery_to_each_receiver_and_checks_clock(self):
        receiver = "stats: receiver table=items deliveries=3 changes=7 opening=2"
        result = ("stats: publish primary=12 later=98 commits=4 receivers=36 "
                  "bytes=500 deliveries=108 changes=252 opening=72")
        lines = [receiver] * 36 + [result]
        self.assertEqual(publication(lines, "hub", 110),
                         (4, {"items": (36, (3, 7, 2))}, (12, 98, 500)))
        for sample in [lines[1:], lines + [result], [result],
                       [receiver.replace("opening=2", "opening=0"), *lines[1:]]]:
            with self.assertRaises(ValueError):
                publication(sample, "hub", 110)
        with self.assertRaises(ValueError):
            publication(lines, "hub", 111)
        with self.assertRaises(ValueError):
            publication(lines, "bare", 110)

    def test_mirror_keeps_the_hub_subscription_multiplicities(self):
        game = Path(__file__).resolve().parents[2] / "game"
        feeds = (game / "src/feeds.rs").read_text()
        hub = feeds.split("impl Hub {", 1)[1].split("fn hubs(", 1)[0]
        characters = feeds.split("impl Characters {", 1)[1].split("fn run(", 1)[0]
        tables = re.findall(r"r\.(\w+)\.subscribe\(\)", hub + characters)
        mirror = (game / "examples/perf/observers.rs").read_text().split("listen!(", 1)[1].split(");", 1)[0]
        self.assertEqual(len(tables), 36)
        self.assertEqual(Counter(tables), Counter(re.findall(r"\w+", re.sub("//.*", "", mirror))))
