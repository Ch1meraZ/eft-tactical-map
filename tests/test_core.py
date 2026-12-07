# -*- coding: utf-8 -*-
"""Offline regression tests for the local tactical map core.

Run:  python -m unittest discover -s tests -v
"""

import datetime as dt
import json
import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import app  # noqa: E402

DATA = json.loads((ROOT / "data" / "maps.json").read_text(encoding="utf-8"))
SWITCHES = json.loads((ROOT / "data" / "switches.json").read_text(encoding="utf-8"))["maps"]
EVIDENCE = json.loads((ROOT / "data" / "floor_evidence.json").read_text(encoding="utf-8"))
BY_ID = {m["id"]: m for m in DATA["maps"]}
SHOTS = Path(r"D:\Documents\Escape from Tarkov\Screenshots")
LOGS = r"F:\EFTgame\Escape from Tarkov\Logs"


def project(cfg, x, z):
    sx, ox, sz, oz = cfg["transform"]
    rad = math.radians(cfg["rotation"])
    c, s = math.cos(rad), math.sin(rad)
    rx, rz = x * c - z * s, x * s + z * c
    return sx * rx + ox, sz * rz + oz


class ScreenshotTests(unittest.TestCase):
    def test_xyz_order(self):
        p = SHOTS / "2026-10-11[16-08]_-290.50, 3.80, -372.67_0.07696, -0.12473, 0.00970, 0.98915_11.98 (0).png"
        s = app.parse_screenshot(p)
        self.assertTrue(s["coords"])
        self.assertEqual((s["x"], s["y"], s["z"]), (-290.5, 3.8, -372.67))
        self.assertAlmostEqual(s["fov"], 11.98, places=2)

    def test_heading(self):
        p = SHOTS / "2026-10-11[16-08]_-290.50, 3.80, -372.67_0.07696, -0.12473, 0.00970, 0.98915_11.98 (0).png"
        s = app.parse_screenshot(p)
        heading = app.compute_heading(*s["quat"], 180)
        self.assertAlmostEqual(heading, 165.63, delta=0.05)

    def test_bare_timestamp(self):
        p = SHOTS / "2026-10-17[23-00] (0).png"
        s = app.parse_screenshot(p)
        self.assertFalse(s["coords"])
        self.assertEqual(s["time"], dt.datetime(2026, 10, 17, 23, 0))


class CalibrationTests(unittest.TestCase):
    def test_lighthouse_position_on_map(self):
        cfg = BY_ID["lighthouse"]
        px, py = project(cfg, -290.5, -372.67)
        self.assertTrue(0 <= px <= cfg["width"])
        self.assertTrue(0 <= py <= cfg["height"])

    def test_every_switch_projects_inside_its_map(self):
        bad = []
        for map_id, switches in SWITCHES.items():
            m = BY_ID[map_id]
            for s in switches:
                px, py = project(m, s["x"], s["z"])
                if not (-24 <= px <= m["width"] + 24 and -24 <= py <= m["height"] + 24):
                    bad.append((map_id, s["name"], round(px), round(py)))
        self.assertEqual(bad, [], f"off-map switch coordinates: {bad}")

    def test_every_switch_association_exists(self):
        bad = []
        for map_id, switches in SWITCHES.items():
            extracts = DATA["extracts"].get(map_id, [])
            for s in switches:
                if not s.get("nameCn"):
                    bad.append((map_id, s["id"], "missing nameCn"))
                for link in s.get("extracts", []):
                    hit = [e for e in extracts if e.get("type") == "extract"
                           and e.get("name") == link.get("name")
                           and (not link.get("floor") or e.get("floor") == link.get("floor"))]
                    if not hit:
                        bad.append((map_id, s["id"], link))
        self.assertEqual(bad, [], f"missing switch associations: {bad}")

    def test_every_extract_projects_inside_its_map(self):
        bad = []
        for m in DATA["maps"]:
            for e in DATA["extracts"].get(m["id"], []):
                px, py = project(m, e["x"], e["z"])
                if not (-24 <= px <= m["width"] + 24 and -24 <= py <= m["height"] + 24):
                    bad.append((m["id"], e["name"], round(px), round(py)))
        self.assertEqual(bad, [], f"off-map extract coordinates: {bad}")

    def test_every_extract_has_chinese_name(self):
        missing = []
        for m in DATA["maps"]:
            for e in DATA["extracts"].get(m["id"], []):
                if e["type"] == "extract" and not e.get("nameCn"):
                    missing.append((m["id"], e["name"]))
        self.assertEqual(missing, [], f"missing nameCn: {missing}")

    def test_lab_extract_floors(self):
        lab = BY_ID["the-lab"]
        floors = {e["nameCn"]: e["floor"] for e in DATA["extracts"]["the-lab"] if e["type"] == "extract"}
        # eftarkov 2026: 1层 -> Ground, 2层 -> Second, 地下1层 -> Technical.
        self.assertEqual(floors["停车场大门"], "Ground Level")
        self.assertEqual(floors["库房大门"], "Ground Level")
        self.assertEqual(floors["货运电梯"], "Second Level")
        self.assertEqual(floors["主电梯"], "Technical")
        self.assertEqual(floors["医疗电梯"], "Technical")
        self.assertEqual(floors["通风管道"], "Technical")
        self.assertEqual(floors["污水管道"], "Technical")
        # 2nd-level footprint is complete after calibration fix.
        self.assertEqual(len(lab["floors"][1]["extents"][0].get("bounds", [])), 0)

    def test_lab_svg_calibration(self):
        # eftarkov Lab SVG stage is 2460x2070; world calibration is preserved.
        self.assertEqual([round(v, 4) for v in BY_ID["the-lab"]["transform"]],
                         [9.9929, 4606.5497, -10.0076, 2876.0706])
        for e in DATA["extracts"]["the-lab"]:
            if e["type"] != "extract":
                continue
            px, py = project(BY_ID["the-lab"], e["x"], e["z"])
            self.assertTrue(0 <= px <= 2460 and 0 <= py <= 2070, (e["name"], px, py))

    def test_every_svg_floor_group_exists(self):
        import re
        for m in DATA["maps"]:
            if m["kind"] != "svg":
                continue
            text = (ROOT / m["image"]).read_text(encoding="utf-8")
            ids = set(re.findall(r'<g[^>]*\bid="([^"]+)"', text))
            self.assertIn(m["baseArt"], ids, m["id"])
            for f in m["floors"]:
                if f.get("art"):
                    self.assertIn(f["art"], ids, f"{m['id']}/{f['name']}")

    def test_artwork_files_exist(self):
        for m in DATA["maps"]:
            self.assertTrue((ROOT / m["image"]).exists(), m["image"])
            for f in m["floors"]:
                if f.get("image"):
                    self.assertTrue((ROOT / f["image"]).exists(), f["image"])

    def test_all_maps_have_unique_ids(self):
        ids = [m["id"] for m in DATA["maps"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(len(ids), 15)
        self.assertEqual(set(ids), app.EXPECTED_MAPS)

    def test_dataset_complete(self):
        report = app.dataset_report(DATA)
        self.assertTrue(report["complete"], report)
        self.assertEqual(report["missingMaps"], [])
        self.assertEqual(report["missingArtwork"], [])
        self.assertEqual(report["maps"], 15)


class FloorTests(unittest.TestCase):
    def assert_floor(self, map_id, x, y, z, expected):
        got = app.detect_floor(BY_ID[map_id], {"x": x, "y": y, "z": z}, EVIDENCE.get(map_id, []))
        self.assertEqual(got, expected)

    def test_customs_floors(self):
        self.assert_floor("customs", 200, 4.0, 150, "2nd Floor")
        self.assert_floor("customs", 200, -2.0, -153, "Underground")

    def test_factory_floors(self):
        self.assert_floor("factory", 0, 7, 0, "3rd Floor")

    def test_lab_technical(self):
        self.assert_floor("the-lab", -200, -2, -350, "Technical")


@unittest.skipUnless(Path(LOGS).exists(), "EFT logs are not available on this machine")
class LogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = app.LogIndex(LOGS, DATA["aliases"])

    def test_log_events_found(self):
        self.assertGreater(len(self.index.events), 50)

    def test_known_screenshot_maps(self):
        cases = [
            (dt.datetime(2026, 10, 11, 16, 8), "lighthouse"),
            (dt.datetime(2026, 10, 4, 17, 48), "woods"),
            (dt.datetime(2026, 10, 17, 23, 0), "the-lab"),
        ]
        for when, expected in cases:
            got, _ = self.index.map_at(when)
            self.assertEqual(got, expected, f"{when} -> {got}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
