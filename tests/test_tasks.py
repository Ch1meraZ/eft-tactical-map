# -*- coding: utf-8 -*-
"""Task catalogue, quest-log parsing, and online task sharing tests."""
import importlib.util
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import app  # noqa: E402

TASKS = json.loads((ROOT / "data" / "tasks.json").read_text(encoding="utf-8"))
MAPS = json.loads((ROOT / "data" / "maps.json").read_text(encoding="utf-8"))
BY_ID = {m["id"]: m for m in MAPS["maps"]}


def project(cfg, x, z):
    sx, ox, sz, oz = cfg["transform"]
    rad = math.radians(cfg["rotation"])
    c, s = math.cos(rad), math.sin(rad)
    rx, rz = x * c - z * s, x * s + z * c
    return sx * rx + ox, sz * rz + oz


class TaskCatalogTests(unittest.TestCase):
    def test_catalogue_is_versioned_and_localized(self):
        self.assertTrue(TASKS["meta"]["gameVersion"].startswith("1.3.5"))
        self.assertGreaterEqual(len(TASKS["tasks"]), 400)
        for task in TASKS["tasks"].values():
            self.assertTrue(task["name"])
            self.assertTrue(task["objectives"])
            for obj in task["objectives"]:
                self.assertTrue(obj["desc"])

    def test_required_quantities_are_present(self):
        counted = {"giveItem", "giveQuestItem", "findItem", "findQuestItem",
                   "plantItem", "plantQuestItem", "shoot", "mark", "extract",
                   "buildWeapon", "useItem", "sellItem", "globalVariable", "dialogue"}
        missing = []
        shoot_counts = []
        for task in TASKS["tasks"].values():
            for obj in task["objectives"]:
                if obj["type"] not in counted:
                    continue
                count = obj.get("count")
                if not isinstance(count, int) or count <= 0:
                    missing.append((task["name"], obj["type"], count))
                if obj["type"] == "shoot":
                    shoot_counts.append(count)
        self.assertEqual(missing[:8], [], f"missing required counts: {missing[:8]}")
        self.assertIn(5, shoot_counts)

    def test_task_places_project_inside_their_maps(self):
        bad = []
        for task in TASKS["tasks"].values():
            for obj in task["objectives"]:
                for place in obj["places"]:
                    cfg = BY_ID.get(place["mapId"])
                    if not cfg:
                        bad.append((task["name"], "unknown map", place["mapId"]))
                        continue
                    px, py = project(cfg, *place["center"])
                    if not (-80 <= px <= cfg["width"] + 80 and
                            -80 <= py <= cfg["height"] + 80):
                        bad.append((task["name"], place["mapId"], round(px), round(py)))
        self.assertEqual(bad, [], f"off-map task places: {bad[:8]}")

    def test_quest_notifications_identify_active_tasks(self):
        log = {
            "eventId": "x",
            "message": {
                "text": "quest started",
                "templateId": "626bdcc3a371ee3a7a3514c5 successMessageText",
            },
        }
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "log_2026.12.07_20-00-00_1.3.5.1.00000"
            folder.mkdir()
            (folder / "2026.12.07_20-00-00_1.3.5.1.00000 push-notifications_000.log").write_text(
                json.dumps(log, ensure_ascii=False), encoding="utf-8")
            index = app.LogIndex(tmp, {})
            self.assertEqual(index.active_quest_ids, ["626bdcc3a371ee3a7a3514c5"])


class OnlineTaskSharingTests(unittest.TestCase):
    def test_players_include_shared_tasks(self):
        path = ROOT / "server" / "online_server.py"
        spec = importlib.util.spec_from_file_location("online_server", path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        store = mod.SyncStore()
        a = store.sync({
            "raidId": "test", "clientId": "c1", "playerId": "p1",
            "nickname": "Alpha", "tasks": ["task-a", "task-b"],
        })
        self.assertEqual(a["players"][0]["tasks"], ["task-a", "task-b"])
        b = store.sync({
            "raidId": "test", "clientId": "c2", "playerId": "p2",
            "nickname": "Beta", "tasks": ["task-c"],
        })
        players = {p["playerId"]: p for p in b["players"]}
        self.assertEqual(set(players), {"p1", "p2"})
        self.assertEqual(players["p2"]["tasks"], ["task-c"])
        store.leave("test", "c2")
        c = store.sync({"raidId": "test", "clientId": "c1", "playerId": "p1"})
        self.assertEqual([p["playerId"] for p in c["players"]], ["p1"])


if __name__ == "__main__":
    unittest.main()
