#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the bundled Escape from Tarkov task catalogue.

Source: tarkov.dev task JSON (game data 1.3.5+), including localized Chinese
names/objective text. The task-completion state is not part of the game logs;
the app derives the player's active set from EFT quest notifications and
persists it in the browser. This file only ships the immutable catalogue.

Usage:
  python tools/build_tasks.py --tasks <tarkovdev-tasks.json> \
      --zh <tarkovdev-tasks_zh.json> [--out data/tasks.json]
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
GAME_VERSION = "1.3.5+"
SOURCE = "https://tarkov.dev / https://json.tarkov.dev/regular/tasks"

TYPE_LABELS = {
    "visit": "到达地点",
    "mark": "标记地点",
    "giveItem": "上交物品",
    "giveQuestItem": "上交任务物品",
    "findItem": "找到物品",
    "findQuestItem": "找到任务物品",
    "plantItem": "放置物品",
    "plantQuestItem": "放置任务物品",
    "shoot": "击杀/射击",
    "extract": "撤离",
    "buildWeapon": "组装武器",
    "useItem": "使用物品",
    "traderLevel": "商人等级",
    "taskStatus": "任务状态",
    "skill": "技能等级",
    "sellItem": "出售物品",
    "globalVariable": "全局条件",
    "experience": "经验值",
    "traderStanding": "商人声望",
    "dialogue": "对话",
}


def floor_for(cfg: dict, point: dict) -> str:
    floors = cfg.get("floors") or []
    if not floors:
        return "Ground Level"
    base = floors[0]["name"]
    y = float(point.get("y") or 0)
    x = float(point.get("x") or 0)
    z = float(point.get("z") or 0)
    for floor in floors[1:]:
        for ext in floor.get("extents") or []:
            lo, hi = ext.get("height") or [-1e9, 1e9]
            if not (lo <= y <= hi):
                continue
            bounds = ext.get("bounds")
            if not bounds:
                return floor["name"]
            for a, b in bounds:
                if min(a[0], b[0]) <= x <= max(a[0], b[0]) and \
                   min(a[1], b[1]) <= z <= max(a[1], b[1]):
                    return floor["name"]
    return base


def clean_text(value, fallback: str = "") -> str:
    text = str(value or "").strip()
    text = " ".join(text.split())
    return text or fallback


def point_obj(x, y, z):
    return {"x": float(x or 0), "y": float(y or 0), "z": float(z or 0)}


def build(task_file: Path, zh_file: Path, maps_file: Path, tdev_maps_file: Path) -> dict:
    raw = json.loads(task_file.read_text(encoding="utf-8"))
    zh = json.loads(zh_file.read_text(encoding="utf-8"))["data"]
    maps_data = json.loads(maps_file.read_text(encoding="utf-8"))
    maps = {m["id"]: m for m in maps_data["maps"]}
    tdev_maps = json.loads(tdev_maps_file.read_text(encoding="utf-8"))["data"]["maps"]
    # Tarkov.dev uses Mongo IDs for maps; this app uses normalized map IDs.
    aliases = {}
    for map_id, item in tdev_maps.items():
        normalized = item.get("normalizedName")
        if normalized in maps:
            aliases[map_id] = normalized
    tasks = raw["data"]["tasks"]
    out_tasks = {}

    for tid, task in tasks.items():
        name = clean_text(
            zh.get(f"{tid} name"),
            clean_text(task.get("name"), task.get("normalizedName") or tid),
        )
        if not name or name == tid:
            name = task.get("normalizedName") or tid
        objectives = []
        task_maps = set()
        for obj in task.get("objectives") or []:
            oid = obj.get("id") or ""
            desc = clean_text(zh.get(oid), "")
            if not desc:
                type_label = TYPE_LABELS.get(obj.get("type"), obj.get("type") or "目标")
                count = obj.get("count")
                desc = type_label + (f" ×{count}" if count else "")
            places = []
            for zone in obj.get("zones") or []:
                map_id = aliases.get(zone.get("map"))
                cfg = maps.get(map_id)
                if not cfg:
                    continue
                pos = point_obj(
                    (zone.get("position") or {}).get("x"),
                    (zone.get("position") or {}).get("y"),
                    (zone.get("position") or {}).get("z"),
                )
                outline = []
                for p in zone.get("outline") or []:
                    outline.append([round(float(p.get("x") or 0), 2),
                                    round(float(p.get("z") or 0), 2)])
                if len(outline) >= 3:
                    places.append({
                        "mapId": map_id,
                        "floor": floor_for(cfg, pos),
                        "shape": "area",
                        "points": outline,
                        "center": [round(pos["x"], 2), round(pos["z"], 2)],
                    })
                else:
                    places.append({
                        "mapId": map_id,
                        "floor": floor_for(cfg, pos),
                        "shape": "point",
                        "points": [[round(pos["x"], 2), round(pos["z"], 2)]],
                        "center": [round(pos["x"], 2), round(pos["z"], 2)],
                    })
                task_maps.add(map_id)
            for loc in obj.get("possibleLocations") or []:
                map_id = aliases.get(loc.get("map"))
                cfg = maps.get(map_id)
                if not cfg:
                    continue
                for p in loc.get("positions") or []:
                    pos = point_obj(p.get("x"), p.get("y"), p.get("z"))
                    places.append({
                        "mapId": map_id,
                        "floor": floor_for(cfg, pos),
                        "shape": "point",
                        "points": [[round(pos["x"], 2), round(pos["z"], 2)]],
                        "center": [round(pos["x"], 2), round(pos["z"], 2)],
                    })
                    task_maps.add(map_id)
            objectives.append({
                "id": oid,
                "type": obj.get("type") or "",
                "desc": desc,
                "count": obj.get("count"),
                "optional": bool(obj.get("optional")),
                "places": places,
            })
        if not objectives:
            continue
        task_map = aliases.get(task.get("map") or "")
        if task_map:
            task_maps.add(task_map)
        out_tasks[tid] = {
            "id": tid,
            "name": name,
            "slug": task.get("normalizedName") or "",
            "minLevel": task.get("minPlayerLevel") or 0,
            "mapId": task_map or "",
            "maps": sorted(task_maps),
            "objectives": objectives,
        }

    return {
        "meta": {
            "gameVersion": GAME_VERSION,
            "source": SOURCE,
            "generatedAt": dt.datetime.now().strftime("%Y-%m-%d"),
            "taskCount": len(out_tasks),
            "localized": "zh-CN",
        },
        "tasks": out_tasks,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tasks", type=Path, default=DATA_DIR / "_tarkovdev_tasks.json")
    parser.add_argument("--zh", type=Path, default=DATA_DIR / "_tarkovdev_tasks_zh.json")
    parser.add_argument("--maps", type=Path, default=DATA_DIR / "maps.json")
    parser.add_argument("--tdev-maps", type=Path, default=DATA_DIR / "_tarkovdev_maps.json")
    parser.add_argument("--out", type=Path, default=DATA_DIR / "tasks.json")
    args = parser.parse_args()
    payload = build(args.tasks, args.zh, args.maps, args.tdev_maps)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {args.out} ({args.out.stat().st_size} bytes, {len(payload['tasks'])} tasks)")


if __name__ == "__main__":
    main()
