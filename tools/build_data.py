# -*- coding: utf-8 -*-
"""Build the offline map dataset used by the local Tarkov tactical map.

Sources
-------
* Base artwork: tarkov.dev / the-hideout open SVG map project (CC BY-NC-SA 4.0),
  plus tarkov.dev raster floor tiles for The Lab / Icebreaker / The Labyrinth.
* Map calibration, floor extents and extract world coordinates:
  the community-maintained TarkovRaidCompass reference API snapshot
  (refreshed 2026-11-29; derived from the in-game map data / tarkov.dev).

The script is build-time only.  The app itself has no third-party dependency.
Run:  python tools/build_data.py
"""

from __future__ import annotations

import concurrent.futures
import io
import json
import math
import os
import re
import sys
import time
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
IMAGES = DATA / "images"
RAW = DATA / "raw"
for p in (DATA, IMAGES, RAW):
    p.mkdir(parents=True, exist_ok=True)

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
ASSET_HEADERS = {"User-Agent": UA, "Referer": "https://tarkov.dev/"}
API_HEADERS = {"User-Agent": UA, "Accept": "application/json"}


def fetch(url: str, headers=None, timeout=60) -> bytes:
    req = urllib.request.Request(url, headers=headers or API_HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def fetch_json(url: str):
    return json.loads(fetch(url).decode("utf-8"))


# ---------------------------------------------------------------------------
# Curated map list.  Only current, playable locations.
# ---------------------------------------------------------------------------
MAP_CN = {
    "customs": "海关",
    "factory": "工厂",
    "night-factory": "夜工厂",
    "woods": "森林",
    "shoreline": "海岸线",
    "interchange": "立交桥",
    "reserve": "储备站",
    "lighthouse": "灯塔",
    "streets-of-tarkov": "街区",
    "ground-zero": "中心区",
    "ground-zero-21": "中心区 21+",
    "the-lab": "实验室",
    "the-labyrinth": "迷宫",
    "terminal": "终端",
    "icebreaker": "破冰船",
}

MAP_ORDER = [
    "customs", "factory", "night-factory", "woods", "shoreline",
    "interchange", "reserve", "lighthouse", "streets-of-tarkov",
    "ground-zero", "ground-zero-21", "the-lab", "the-labyrinth",
    "terminal", "icebreaker",
]

MAP_CODE = {
    "customs": "CUS", "factory": "FAC", "night-factory": "NTF", "woods": "WOD",
    "shoreline": "SHO", "interchange": "INT", "reserve": "RES", "lighthouse": "LGT",
    "streets-of-tarkov": "STR", "ground-zero": "GRZ", "ground-zero-21": "G21",
    "the-lab": "LAB", "the-labyrinth": "LBY", "terminal": "TRM", "icebreaker": "ICE",
}

GAME_ID_ALIASES = {
    "customs": "customs",
    "rezerv_base": "reserve",
    "reserve": "reserve",
    "city": "streets-of-tarkov",
    "streets": "streets-of-tarkov",
    "streets_of_tarkov": "streets-of-tarkov",
    "factory": "factory",
    "night_factory": "night-factory",
    "nightfactory": "night-factory",
    "groundzero": "ground-zero",
    "ground_zero": "ground-zero",
    "ground_zero_21": "ground-zero-21",
    "groundzero21": "ground-zero-21",
    "lab": "the-lab",
    "the_lab": "the-lab",
    "thelab": "the-lab",
    "labyrinth": "the-labyrinth",
    "ice_breaker": "icebreaker",
    "bigmap": "customs",
    "factory4_day": "factory",
    "factory4_night": "night-factory",
    "factory_day": "factory",
    "factory_night": "night-factory",
    "factory_event": "factory",
    "interchange": "interchange",
    "laboratory": "the-lab",
    "laboratory_event": "the-lab",
    "labyrinth": "the-labyrinth",
    "lighthouse": "lighthouse",
    "rezervbase": "reserve",
    "sandbox": "ground-zero",
    "sandbox_high": "ground-zero-21",
    "shoreline": "shoreline",
    "tarkovstreets": "streets-of-tarkov",
    "terminal": "terminal",
    "woods": "woods",
    "icebreaker": "icebreaker",
}

FLOOR_CN = {
    "Ground Level": "地面层",
    "Ground Floor": "地面层",
    "Infirmary": "医务室",
    "2nd Floor": "二层",
    "3rd Floor": "三层",
    "4th Floor": "四层",
    "5th Floor": "五层",
    "Underground": "地下",
    "Garage": "车库",
    "Bunkers": "地堡",
    "Tunnels": "隧道",
    "Second Level": "二层",
    "Technical": "技术层",
    "Helipad": "直升机坪",
    "Gym/Canteen": "健身房 / 食堂",
    "Accommodation (lower)": "生活区（下）",
    "Accommodation (mid)": "生活区（中）",
    "Accommodation (upper)": "生活区（上）",
    "Officers' Deck": "军官甲板",
    "Stairs (blocked)": "封闭楼梯",
    "Bridge": "舰桥",
    "Bridge Roof": "舰桥顶层",
    "Control Room": "控制室",
    "Engine Room": "引擎室",
    "Engine Room (upper)": "引擎室（上）",
    "Fuel Pumps (lower)": "燃油泵（下）",
    "Fuel Pumps": "燃油泵",
    "Storage/Security": "仓储 / 安保",
}

# tarkov.dev floor layer mapping (base SVG groups are matched by name).
LAYER_NAME_MAP = {
    "streets-of-tarkov": {"2nd Floor": "Second_Floor", "3rd Floor": "Third_Floor",
                          "4th Floor": "Fourth_Floor", "5th Floor": "Fifth_Floor",
                          "Underground": "Underground_Level"},
    "ground-zero": {"2nd Floor": "Second_Floor", "3rd Floor": "Third_Floor",
                    "Garage": "Underground_Level"},
    "ground-zero-21": {"2nd Floor": "Second_Floor", "3rd Floor": "Third_Floor",
                       "Garage": "Underground_Level"},
    "customs": {"2nd Floor": "Second_Floor", "3rd Floor": "Third_Floor",
                "Underground": "Underground_Level"},
    "factory": {"2nd Floor": "Second_Floor", "3rd Floor": "Third_Floor",
                "Tunnels": "Basement"},
    "night-factory": {"2nd Floor": "Second_Floor", "3rd Floor": "Third_Floor",
                      "Tunnels": "Basement"},
    "interchange": {"2nd Floor": "First_Floor", "3rd Floor": "Second_Floor"},
    "reserve": {"Bunkers": "Bunkers"},
    "shoreline": {"2nd Floor": "Second_Floor", "3rd Floor": "Third_Floor",
                  "Underground": "Underground_Level"},
}

BASE_LAYER = {
    "streets-of-tarkov": "Ground_Level",
    "ground-zero": "Ground_Level",
    "ground-zero-21": "Ground_Level",
    "customs": "Ground_Level",
    "factory": "Ground_Floor",
    "night-factory": "Ground_Floor",
    "interchange": "Ground_Level",
    "reserve": "Ground_Level",
    "shoreline": "Ground_Level",
    "lighthouse": "Ground_Level",
    "terminal": "Ground_Level",
    "woods": "Ground_Level",
}

# Maps whose artwork is delivered as raster tiles.
TILE_MAPS = {"the-lab", "the-labyrinth", "icebreaker"}

EXTRACT_FACTION_CN = {"pmc": "PMC", "scav": "SCAV", "shared": "共享"}


def download_tiles(map_id: str, tile_path: str, size, zoom: int, grid: int,
                    out_name: str) -> dict:
    """Download a grid x grid set of 256px tiles and resize to the calibrated image."""
    target_w, target_h = int(round(size[0])), int(round(size[1]))
    canvas = Image.new("RGBA", (grid * 256, grid * 256), (0, 0, 0, 0))
    jobs = [(x, y) for y in range(grid) for x in range(grid)]

    def get_tile(xy):
        x, y = xy
        url = tile_path.replace("{z}", str(zoom)).replace("{x}", str(x)).replace("{y}", str(y))
        try:
            b = fetch(url, ASSET_HEADERS, timeout=45)
            im = Image.open(io.BytesIO(b)).convert("RGBA")
            if im.size != (256, 256):
                im = im.resize((256, 256), Image.LANCZOS)
            return x, y, im
        except Exception as exc:  # blank / out of bounds tile
            return x, y, None

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        for x, y, im in ex.map(get_tile, jobs):
            if im is not None:
                canvas.paste(im, (x * 256, y * 256))

    canvas = canvas.resize((target_w, target_h), Image.LANCZOS)
    out = IMAGES / out_name
    canvas.save(out, optimize=True)
    bbox = canvas.getbbox()
    return {"file": f"data/images/{out_name}", "width": target_w, "height": target_h,
            "content": list(bbox) if bbox else [0, 0, target_w, target_h]}


def project_world(cfg, x, z):
    sx, ox, sz, oz = cfg["transform"]
    rad = math.radians(cfg.get("rotation") or 0)
    c, s = math.cos(rad), math.sin(rad)
    rx, rz = x * c - z * s, x * s + z * c
    return sx * rx + ox, sz * rz + oz


def inside_map(cfg, x, z, margin=24) -> bool:
    px, py = project_world(cfg, x, z)
    return -margin <= px <= cfg["width"] + margin and -margin <= py <= cfg["height"] + margin


def point_in_floor(point, floor) -> bool:
    if not floor:
        return False
    y = point.get("worldY")
    for ext in floor.get("extents") or []:
        lo, hi = ext.get("height", [-1e9, 1e9])
        if y is None or y < lo or y > hi:
            continue
        bounds = ext.get("bounds")
        if not bounds:
            return True
        for a, b in bounds:
            if (min(a[0], b[0]) <= point["worldX"] <= max(a[0], b[0]) and
                    min(a[1], b[1]) <= point["worldZ"] <= max(a[1], b[1])):
                return True
    return False


def main():
    t0 = time.time()
    print("[1/6] fetching reference APIs ...")
    trc_maps = fetch_json("https://tarkovraidcompass.com/api/maps")
    trc_markers = fetch_json("https://tarkovraidcompass.com/api/markers")
    status = fetch_json("https://tarkovraidcompass.com/api/map-reference-status")
    (RAW / "trc_maps.json").write_text(json.dumps(trc_maps, ensure_ascii=False), encoding="utf-8")
    (RAW / "trc_markers.json").write_text(json.dumps(trc_markers, ensure_ascii=False), encoding="utf-8")
    (RAW / "trc_status.json").write_text(json.dumps(status, ensure_ascii=False), encoding="utf-8")

    # tarkov.dev map JSON is needed only for SVG group names / base layers.
    print("[2/6] fetching tarkov.dev map layer metadata ...")
    tdev = fetch_json("https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json")
    (RAW / "tarkov_dev_maps.json").write_text(json.dumps(tdev, ensure_ascii=False), encoding="utf-8")
    td_by_name = {m["normalizedName"]: m for m in tdev}

    trc_by_id = {m["id"]: m for m in trc_maps}
    zh_names_path = DATA / "extract_names_zh.json"
    zh_names = json.loads(zh_names_path.read_text(encoding="utf-8")) if zh_names_path.exists() else {}
    final_maps = []
    all_extracts = {}
    evidence = {}
    labels = {}

    print("[3/6] downloading vector artwork ...")
    for map_id in MAP_ORDER:
        m = trc_by_id.get(map_id)
        if not m:
            print("  !! missing map", map_id)
            continue

        item = {
            "id": map_id,
            "nameEn": m["name"],
            "name": MAP_CN.get(map_id, m["name"]),
            "code": MAP_CODE.get(map_id, map_id[:3].upper()),
            "gameIds": [k for k, v in GAME_ID_ALIASES.items() if v == map_id],
            "width": m["imageWidth"],
            "height": m["imageHeight"],
            "transform": m["transform"],
            "rotation": m["coordinateRotation"],
            "bounds": m.get("bounds"),
            "floors": [],
            "labels": [],
            "baseArt": None,
            "kind": "svg" if map_id not in TILE_MAPS else "tiles",
            "notes": "",
        }
        base_name = "Ground Level" if map_id not in ("the-lab", "icebreaker") else (
            "Infirmary" if map_id == "icebreaker" else "Ground Level")
        item["floors"].append({
            "name": base_name,
            "nameCn": {"the-lab": "基础层", "the-labyrinth": "主层"}.get(
                map_id, FLOOR_CN.get(base_name, base_name)),
            "base": True,
            "art": BASE_LAYER.get(map_id),
            "image": None,
            "extents": [{"height": [-10000, 10000]}],
        })

        tdev_map = td_by_name.get(map_id)
        tdev_layers = {}
        if tdev_map:
            base_layer_data = next((x for x in tdev_map.get("maps", []) if x.get("projection") == "interactive"), None)
            if base_layer_data:
                item["baseArt"] = base_layer_data.get("svgLayer") or BASE_LAYER.get(map_id)
                for layer in base_layer_data.get("layers") or []:
                    if layer.get("svgLayer"):
                        tdev_layers[layer.get("name")] = layer.get("svgLayer")
                # The Lab's tile artwork is calibrated against the Leaflet CRS,
                # not the stretched 1400x1400 TRC preview transform.  Use the
                # authoritative tarkov.dev CRS at tile zoom 3, which keeps every
                # extract on the actual floor geometry.
                if map_id == "the-lab" and base_layer_data.get("transform"):
                    f = 2 ** int((m.get("tiles") or {}).get("zoom", 3))
                    t = base_layer_data["transform"]
                    item["transform"] = [t[0] * f, t[1] * f, -t[2] * f, t[3] * f]
        item["baseArt"] = item["baseArt"] or BASE_LAYER.get(map_id)

        # Add upper floors with extents from the current reference data.
        for f in m.get("floors") or []:
            if f.get("name") == base_name:
                continue
            art = LAYER_NAME_MAP.get(map_id, {}).get(f["name"], tdev_layers.get(f["name"]))
            item["floors"].append({
                "name": f["name"],
                "nameCn": FLOOR_CN.get(f["name"], f["name"]),
                "base": False,
                "art": art,
                "image": None,
                "extents": f.get("extents") or [],
            })

        # labels
        for lab in m.get("labels") or []:
            if "worldX" in lab and "worldZ" in lab:
                item["labels"].append({
                    "text": lab.get("text", ""),
                    "x": lab["worldX"],
                    "z": lab["worldZ"],
                    "size": lab.get("size", 90),
                    "rotation": lab.get("rotation", 0),
                })
        labels[map_id] = item["labels"]

        # The-lab: reference footprint only covered the west wing of the second
        # level, which put Y21 (Parking Gate) and B24 (Hangar Gate) on the wrong
        # floor.  The Lab has no overlapping outdoor buildings, so its floors can
        # safely use complete height bands.
        if map_id == "the-lab":
            for f in item["floors"]:
                if f["name"] == "Second Level":
                    f["extents"] = [{"height": [3, 10000]}]
                elif f["name"] == "Technical":
                    f["extents"] = [{"height": [-10000, -0.9]}]

        # ---- artwork ----
        lighthouse_override_path = DATA / "lighthouse_2026.json"
        if map_id == "lighthouse" and lighthouse_override_path.exists():
            print("  lighthouse       2026 override artwork retained")
        elif map_id not in TILE_MAPS:
            url = m.get("imageUrl")
            if url:
                svg = fetch(url, ASSET_HEADERS, timeout=90)
                out = IMAGES / f"{map_id}.svg"
                out.write_bytes(svg)
                item["image"] = f"data/images/{map_id}.svg"
                item["mime"] = "image/svg+xml"
                print(f"  {map_id:18s} svg {len(svg)/1024:.0f} KiB")
        else:
            tile = m.get("tiles") or {}
            if tile.get("tilePath"):
                base_img = download_tiles(
                    map_id, tile["tilePath"], (m["imageWidth"], m["imageHeight"]),
                    int(tile.get("zoom", 2)), int(tile.get("gridSize", 4)),
                    f"{map_id}_base.png")
                item["image"] = base_img["file"]
                item["mime"] = "image/png"
                item["floors"][0]["image"] = base_img["file"]
                item["content"] = base_img["content"]
            for floor in item["floors"]:
                src = next((x for x in (m.get("floors") or []) if x.get("name") == floor["name"]), None)
                if src and src.get("tiles", {}).get("tilePath"):
                    t = src["tiles"]
                    img = download_tiles(
                        map_id, t["tilePath"], (m["imageWidth"], m["imageHeight"]),
                        int(t.get("zoom", 2)), int(t.get("gridSize", 4)),
                        f"{map_id}_{re.sub(r'[^a-z0-9]+', '_', floor['name'].lower())}.png")
                    floor["image"] = img["file"]
            print(f"  {map_id:18s} raster tiles -> {item['image']}")

        item["extractCount"] = 0
        final_maps.append(item)

    # ------------------------------------------------------------------
    # Extract / transit markers
    # ------------------------------------------------------------------
    print("[4/6] normalising extracts and floor evidence ...")
    for map_id in MAP_ORDER:
        item = next((x for x in final_maps if x["id"] == map_id), None)
        if not item:
            continue
        rows = trc_markers.get(map_id, [])
        buckets = {}
        for r in rows:
            if r.get("type") not in ("extract", "transit"):
                continue
            if not all(isinstance(r.get(k), (int, float)) for k in ("worldX", "worldY", "worldZ")):
                continue
            key = (r["type"], r["name"], r.get("faction", ""))
            buckets.setdefault(key, []).append(r)

        extracts = []
        for (typ, name, faction), group in buckets.items():
            # collapse exact duplicate faction markers within 8 metres
            clusters = []
            for r in group:
                for c in clusters:
                    if math.dist((r["worldX"], r["worldZ"]), (c[0]["worldX"], c[0]["worldZ"])) <= 8:
                        c.append(r)
                        break
                else:
                    clusters.append([r])
            for c in clusters:
                x = sum(v["worldX"] for v in c) / len(c)
                y = sum(v["worldY"] for v in c) / len(c)
                z = sum(v["worldZ"] for v in c) / len(c)
                if not inside_map(item, x, z):
                    print(f"  ! {map_id}: dropped off-map extract {name!r} ({x:.0f},{z:.0f})")
                    continue
                point = {"worldX": x, "worldY": y, "worldZ": z}
                floor_name = "Ground Level"
                for f in item["floors"][1:]:
                    if point_in_floor(point, f):
                        floor_name = f["name"]
                        break
                ex = {
                    "type": typ,
                    "name": name,
                    "nameCn": (
                        zh_names.get(name) or
                        re.sub(r"^(?:Transit|Transition) to ", "前往", name)
                        if typ == "transit" else zh_names.get(name, name)
                    ),
                    "faction": faction or "shared",
                    "factionCn": "过点" if typ == "transit" else EXTRACT_FACTION_CN.get(faction, faction or "共享"),
                    "x": round(x, 2),
                    "y": round(y, 2),
                    "z": round(z, 2),
                    "floor": floor_name,
                }
                req = group[0].get("extractRequirements")
                if req:
                    ex["requirements"] = [
                        {"name": q.get("itemName", ""), "count": q.get("count", 1)}
                        for q in req if q.get("itemName")
                    ]
                extracts.append(ex)

        # stable, useful order: PMC, shared, scav, transit
        rank = {"pmc": 0, "shared": 1, "scav": 2}
        extracts.sort(key=lambda e: (e["type"] != "extract", rank.get(e["faction"], 3), e["name"]))
        all_extracts[map_id] = extracts
        item["extractCount"] = len([e for e in extracts if e["type"] == "extract"])

        ev = []
        for r in rows:
            if all(isinstance(r.get(k), (int, float)) for k in ("worldX", "worldY", "worldZ")):
                ev.append([round(r["worldX"], 1), round(r["worldZ"], 1), round(r["worldY"], 1)])
        evidence[map_id] = ev

    # ------------------------------------------------------------------
    # Write final data
    # ------------------------------------------------------------------
    print("[5/6] writing dataset ...")
    version = {
        "mapsSource": "TarkovRaidCompass map reference snapshot + tarkov.dev SVG maps",
        "mapsSnapshot": status.get("maps", {}).get("updatedAt"),
        "markersSnapshot": status.get("markers", {}).get("updatedAt"),
        "baseMapCredit": "tarkov.dev SVG maps by Shebuka / the-hideout contributors, CC BY-NC-SA 4.0",
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }
    payload = {
        "version": version,
        "aliases": GAME_ID_ALIASES,
        "mapOrder": MAP_ORDER,
        "maps": final_maps,
        "extracts": all_extracts,
        "labels": labels,
    }

    # The 2026 Lighthouse rework artwork (5 floors, calibrated from eftarkov.com)
    # is maintained as an override instead of being downloaded from tarkov.dev.
    lighthouse_override = DATA / "lighthouse_2026.json"
    if lighthouse_override.exists():
        override = json.loads(lighthouse_override.read_text(encoding="utf-8"))
        for i, item in enumerate(payload["maps"]):
            if item.get("id") == "lighthouse":
                payload["maps"][i] = override["map"]
                break
        payload["extracts"]["lighthouse"] = override["extracts"]
        payload["labels"]["lighthouse"] = override["labels"]
        payload["version"]["baseMapCredit"] = (
            "tarkov.dev SVG maps by Shebuka / the-hideout contributors; "
            "Lighthouse 2026 artwork from eftarkov.com"
        )
        print("  lighthouse 2026 override applied")

    eftarkov_override = DATA / "eftarkov_overrides.json"
    if eftarkov_override.exists():
        override = json.loads(eftarkov_override.read_text(encoding="utf-8"))
        for map_id, extracts in (override.get("extracts") or {}).items():
            payload["extracts"][map_id] = extracts
        for map_id, labels in (override.get("labels") or {}).items():
            payload["labels"][map_id] = labels
        for map_id, map_override in (override.get("maps") or {}).items():
            for i, item in enumerate(payload["maps"]):
                if item.get("id") == map_id:
                    payload["maps"][i] = map_override
                    break
        for item in payload["maps"]:
            map_id = item.get("id")
            if map_id in payload["labels"]:
                item["labels"] = payload["labels"][map_id]
            if map_id in payload["extracts"]:
                item["extractCount"] = len(
                    [e for e in payload["extracts"][map_id] if e.get("type") == "extract"]
                )
        credit = (override.get("version") or {}).get("baseMapCredit")
        if credit:
            payload["version"]["baseMapCredit"] = credit
        print("  eftarkov extracts/labels override applied")

    (DATA / "maps.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA / "floor_evidence.json").write_text(json.dumps(evidence, separators=(",", ":")), encoding="utf-8")
    print(f"  maps={len(final_maps)} extracts={sum(len(v) for v in all_extracts.values())} "
          f"evidence={sum(len(v) for v in evidence.values())}")

    missing = [x["id"] for x in final_maps if not x.get("image")]
    print("[6/6] done in %.1fs; missing artwork: %s" % (time.time() - t0, missing or "none"))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
