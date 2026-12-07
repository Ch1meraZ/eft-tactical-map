# -*- coding: utf-8 -*-
"""Tarkov Tactical Map — a local, non-intrusive raid map companion.

Features
--------
* Watches EFT screenshots and reads the position/attitude encoded by the game in
  the file name (Y, Z, X, quaternion, FOV).
* Resolves the current location from EFT log lines (read-only) and switches the
  map and floor automatically. Overlay never writes to the game in any way.
* Offline vector/raster map layers with extracts, tactical ink annotations,
  optional shared live positions and a REST API ready for a future website.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import math
import mimetypes
import os
import platform
import re
import shutil
import stat
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.parse
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"
DATA_DIR = BASE_DIR / "data"
STATE_DIR = BASE_DIR / "state"
STATE_DIR.mkdir(exist_ok=True)
DB_PATH = STATE_DIR / "tactical.db"
CONFIG_PATH = BASE_DIR / "config.json"

DEFAULT_CONFIG = {
    "screenshots_dir": r"D:\Documents\Escape from Tarkov\Screenshots",
    "logs_dir": r"F:\EFTgame\Escape from Tarkov\Logs",
    "host": "127.0.0.1",
    "port": 8765,
    "screenshot_poll_seconds": 0.8,
    "position_ttl_seconds": 75,
    "max_history": 40,
    "auto_delete_screenshots": False,
    "setup_completed": True,
}

EXPECTED_MAPS = {
    "customs", "factory", "night-factory", "woods", "shoreline",
    "interchange", "reserve", "lighthouse", "streets-of-tarkov",
    "ground-zero", "ground-zero-21", "the-lab", "the-labyrinth",
    "terminal", "icebreaker",
}

FULL_SHOT_RE = re.compile(
    r"^(?P<date>\d{4}-\d{2}-\d{2})\[(?P<h>\d{2})-(?P<m>\d{2})\]_"
    r"(?P<acx>-?\d+(?:\.\d+)?), (?P<acy>-?\d+(?:\.\d+)?), (?P<acz>-?\d+(?:\.\d+)?)_"
    r"(?P<qx>-?\d+(?:\.\d+)?), (?P<qy>-?\d+(?:\.\d+)?), "
    r"(?P<qz>-?\d+(?:\.\d+)?), (?P<qw>-?\d+(?:\.\d+)?)_"
    r"(?P<fov>\d+(?:\.\d+)?)"
)
BARE_SHOT_RE = re.compile(r"^(?P<date>\d{4}-\d{2}-\d{2})\[(?P<h>\d{2})-(?P<m>\d{2})\]")
LOG_CREATE_RE = re.compile(
    r"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+)\|.*?"
    r"TRACE-NetworkGameCreate profileStatus:.*?Location: ([A-Za-z0-9_]+)"
)
LOG_SCENE_RE = re.compile(
    r"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+)\|.*?"
    r"scene preset path:maps/([A-Za-z0-9_]+?)_preset\.bundle"
)
LOG_QUEST_RE = re.compile(
    r'"text"\s*:\s*"quest (started|completed|failed)"',
    re.IGNORECASE,
)
LOG_QUEST_TEMPLATE_RE = re.compile(
    r'"templateId"\s*:\s*"([0-9a-f]{24})',
    re.IGNORECASE,
)
LOG_QUEST_DT_RE = re.compile(r'"dt"\s*:\s*(\d{9,13})')

ALIASES_DEFAULT = {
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


def load_config() -> dict:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_PATH.exists():
        try:
            cfg.update(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))
        except Exception as exc:
            print(f"[config] ignored invalid config.json: {exc}")
    cfg["screenshots_dir"] = os.environ.get("EFT_SCREENSHOTS_DIR", cfg["screenshots_dir"])
    cfg["logs_dir"] = os.environ.get("EFT_LOGS_DIR", cfg["logs_dir"])
    return cfg


def dataset_report(data: dict) -> dict:
    ids = [m.get("id") for m in data.get("maps", [])]
    missing_maps = sorted(EXPECTED_MAPS - set(ids))
    missing_art = []
    for m in data.get("maps", []):
        image = m.get("image")
        if not image or not (BASE_DIR / image).exists():
            missing_art.append(m.get("id"))
            continue
        for f in m.get("floors", []):
            if f.get("image") and not (BASE_DIR / f["image"]).exists():
                missing_art.append(f"{m.get('id')}/{f.get('name')}")
    extract_count = sum(
        len([e for e in rows if e.get("type") == "extract"])
        for rows in (data.get("extracts") or {}).values()
    )
    transit_count = sum(
        len([e for e in rows if e.get("type") == "transit"])
        for rows in (data.get("extracts") or {}).values()
    )
    return {
        "expectedMaps": len(EXPECTED_MAPS),
        "maps": len(ids),
        "missingMaps": missing_maps,
        "missingArtwork": missing_art,
        "extracts": extract_count,
        "transits": transit_count,
        "complete": not missing_maps and not missing_art and len(ids) >= len(EXPECTED_MAPS),
    }


def load_dataset() -> dict:
    path = DATA_DIR / "maps.json"
    if not path.exists():
        raise SystemExit(
            "缺少地图数据 data/maps.json。请先运行: python tools/build_data.py"
        )
    data = json.loads(path.read_text(encoding="utf-8"))
    switches_path = DATA_DIR / "switches.json"
    data["switches"] = (
        json.loads(switches_path.read_text(encoding="utf-8")).get("maps", {})
        if switches_path.exists() else {}
    )
    data.setdefault("aliases", ALIASES_DEFAULT)
    evidence_path = DATA_DIR / "floor_evidence.json"
    data["_evidence"] = (
        json.loads(evidence_path.read_text(encoding="utf-8"))
        if evidence_path.exists() else {}
    )
    data["_by_id"] = {m["id"]: m for m in data["maps"]}
    tasks_path = DATA_DIR / "tasks.json"
    if tasks_path.exists():
        data["tasks"] = json.loads(tasks_path.read_text(encoding="utf-8"))
    else:
        data["tasks"] = {"meta": {"gameVersion": "", "taskCount": 0}, "tasks": {}}
    health = dataset_report(data)
    data["_health"] = health
    if not health["complete"]:
        raise SystemExit(
            "地图数据不完整，已停止启动，避免出现缺图：\n"
            f"  缺少地图: {health['missingMaps'] or '无'}\n"
            f"  缺少底图: {health['missingArtwork'] or '无'}\n"
            "请在本目录运行: python tools/build_data.py"
        )
    return data


# ---------------------------------------------------------------------------
# Coordinate / screenshot helpers
# ---------------------------------------------------------------------------
def compute_heading(qx, qy, qz, qw, rotation):
    """Unity screenshot quaternion -> CSS rotation (0° = up, clockwise)."""
    dir_x = 2.0 * (qx * qz + qw * qy)
    dir_z = 1.0 - 2.0 * (qx * qx + qy * qy)
    rad = math.radians(rotation or 0)
    cos_a, sin_a = math.cos(rad), math.sin(rad)
    rx = dir_x * cos_a - dir_z * sin_a
    rz = dir_x * sin_a + dir_z * cos_a
    return (math.degrees(math.atan2(rx, rz)) + 360.0) % 360.0


def parse_screenshot(path: Path) -> dict:
    name = path.name
    m = FULL_SHOT_RE.match(name) or BARE_SHOT_RE.match(name)
    try:
        mtime = path.stat().st_mtime
    except OSError:
        mtime = time.time()
    if not m:
        return {"name": name, "path": str(path), "mtime": mtime,
                "time": dt.datetime.fromtimestamp(mtime), "coords": False}
    t = dt.datetime.strptime(f"{m.group('date')} {m.group('h')}:{m.group('m')}",
                             "%Y-%m-%d %H:%M")
    out = {
        "name": name,
        "path": str(path),
        "mtime": mtime,
        "time": t,
        "timeText": t.strftime("%Y-%m-%d %H:%M"),
        "coords": bool(m.groupdict().get("acx")),
        "mapId": None,
        "floor": None,
    }
    if out["coords"]:
        # EFT screenshot names carry world X, Y, Z in that order.  This was
        # verified against the map artwork: e.g. Lighthouse -290.50, 3.80,
        # -372.67 lands on the lighthouse complex only as X=-290.5 (Y=3.8).
        out["x"] = float(m.group("acx"))
        out["y"] = float(m.group("acy"))
        out["z"] = float(m.group("acz"))
        out["quat"] = [float(m.group(k)) for k in ("qx", "qy", "qz", "qw")]
        out["fov"] = float(m.group("fov"))
        out["rotation"] = 0.0
    return out


def matches_extent(point: dict, extent: dict) -> bool:
    lo, hi = extent.get("height", [-1e9, 1e9])
    y = point.get("y")
    if y is None or y < lo or y > hi:
        return False
    bounds = extent.get("bounds")
    if not bounds:
        return True
    for a, b in bounds:
        if (min(a[0], b[0]) <= point["x"] <= max(a[0], b[0]) and
                min(a[1], b[1]) <= point["z"] <= max(a[1], b[1])):
            return True
    return False


def detect_floor(map_cfg: dict, point: dict, evidence: list) -> str:
    """Match TarkovRaidCompass' calibrated floor bands, with a nearby-marker guard."""
    floors = map_cfg.get("floors") or []
    base = floors[0]["name"] if floors else "Ground Level"
    if not point or point.get("y") is None:
        return base
    for floor in floors[1:]:
        if any(matches_extent(point, ext) for ext in floor.get("extents") or []):
            # Reject map-wide height bands when no real map object exists near that altitude.
            if evidence:
                nearby = False
                for ex, ez, ey in evidence:
                    if abs(ey - point["y"]) <= 5.0:
                        dx, dz = ex - point["x"], ez - point["z"]
                        if dx * dx + dz * dz <= 75.0 * 75.0:
                            nearby = True
                            break
                if not nearby:
                    return base
            return floor["name"]
    return base


class LogIndex:
    """Read-only index of EFT application logs: location + scene preset events."""

    def __init__(self, root: str, aliases: dict):
        self.root = Path(root)
        self.aliases = aliases
        self.events: list[dict] = []
        self.quest_events: list[dict] = []
        self.active_quest_ids: list[str] = []
        self.last_scan = 0.0
        self.error = ""
        self.file_cache: dict[str, tuple] = {}
        self.quest_cache: dict[str, tuple] = {}
        self.scan(force=True)

    def _iter_application_logs(self):
        if not self.root.exists():
            return
        for folder in self.root.iterdir():
            if not folder.is_dir() or not folder.name.startswith("log_"):
                continue
            for f in folder.glob("*application*.log"):
                if f.is_file():
                    yield f

    def _iter_notification_logs(self):
        if not self.root.exists():
            return
        for folder in self.root.iterdir():
            if not folder.is_dir() or not folder.name.startswith("log_"):
                continue
            for f in folder.glob("*push-notifications*.log"):
                if f.is_file():
                    yield f

    def _scan_quest_logs(self):
        seen_paths = set()
        for f in self._iter_notification_logs():
            seen_paths.add(str(f))
            try:
                st = f.stat()
            except OSError:
                continue
            stamp = (st.st_mtime_ns, st.st_size)
            cached = self.quest_cache.get(str(f))
            if cached and cached[0] == stamp:
                continue
            try:
                text = f.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            parsed = []
            for m in LOG_QUEST_RE.finditer(text):
                # templateId follows the message text in the notification JSON
                tail = text[m.end():m.end() + 5000]
                tm = LOG_QUEST_TEMPLATE_RE.search(tail)
                if not tm:
                    continue
                action = m.group(1).lower()
                if action not in ("started", "completed", "failed"):
                    continue
                dtm = LOG_QUEST_DT_RE.search(tail)
                when = None
                if dtm:
                    try:
                        sec = int(dtm.group(1))
                        if sec > 10_000_000_000:
                            sec //= 1000
                        when = dt.datetime.fromtimestamp(sec)
                    except (ValueError, OSError):
                        when = None
                if when is None:
                    when = dt.datetime.fromtimestamp(st.st_mtime)
                parsed.append({
                    "time": when,
                    "taskId": tm.group(1).lower(),
                    "action": action,
                    "file": str(f),
                })
            self.quest_cache[str(f)] = (stamp, parsed)
        for old in set(self.quest_cache) - seen_paths:
            self.quest_cache.pop(old, None)
        events = [ev for _, parsed in self.quest_cache.values() for ev in parsed]
        events.sort(key=lambda e: e["time"])
        seen, uniq = set(), []
        for e in events:
            key = (e["taskId"], e["action"], e["time"].strftime("%Y-%m-%d %H:%M:%S"))
            if key in seen:
                continue
            seen.add(key)
            uniq.append(e)
        self.quest_events = uniq
        active: list[str] = []
        active_set = set()
        for e in uniq:
            tid = e["taskId"]
            if e["action"] == "started":
                if tid not in active_set:
                    active_set.add(tid)
                    active.append(tid)
            else:
                active_set.discard(tid)
                active = [x for x in active if x != tid]
        self.active_quest_ids = active

    def scan(self, force=False):
        now = time.time()
        if not force and now - self.last_scan < 4.0:
            return
        self.last_scan = now
        seen_paths = set()
        try:
            for f in self._iter_application_logs():
                seen_paths.add(str(f))
                try:
                    st = f.stat()
                except OSError:
                    continue
                stamp = (st.st_mtime_ns, st.st_size)
                cached = self.file_cache.get(str(f))
                if cached and cached[0] == stamp:
                    continue
                try:
                    text = f.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    continue
                parsed = []
                for m in LOG_CREATE_RE.finditer(text):
                    parsed.append(self._event(m.group(1), m.group(2), "location", str(f)))
                for m in LOG_SCENE_RE.finditer(text):
                    parsed.append(self._event(m.group(1), m.group(2), "scene", str(f)))
                self.file_cache[str(f)] = (stamp, parsed)
            for old in set(self.file_cache) - seen_paths:
                self.file_cache.pop(old, None)
        except OSError as exc:
            self.error = str(exc)
        try:
            self._scan_quest_logs()
        except OSError as exc:
            self.error = self.error or str(exc)
        events = [ev for _, parsed in self.file_cache.values() for ev in parsed]
        events.sort(key=lambda e: e["time"])
        # de-duplicate exact duplicate lines from rotated log files
        seen, uniq = set(), []
        for e in events:
            key = (e["time"], e["kind"], e["raw"])
            if key in seen:
                continue
            seen.add(key)
            uniq.append(e)
        self.events = uniq
        self.error = "" if self.root.exists() else f"日志目录不存在: {self.root}"

    def _event(self, ts: str, raw: str, kind: str, file: str) -> dict:
        try:
            t = dt.datetime.strptime(ts, "%Y-%m-%d %H:%M:%S.%f")
        except ValueError:
            t = dt.datetime.strptime(ts, "%Y-%m-%d %H:%M:%S")
        return {
            "time": t,
            "raw": raw,
            "kind": kind,
            "file": file,
            "mapId": self.aliases.get(raw.lower()),
        }

    def latest(self):
        return self.events[-1] if self.events else None

    def map_at(self, when: dt.datetime):
        """Pick the location active around a screenshot timestamp."""
        if not self.events:
            return None, None
        target = when + dt.timedelta(seconds=59)
        prev = None
        nxt = None
        for e in self.events:
            if e["time"] <= target:
                prev = e
            elif nxt is None:
                nxt = e
                break
        chosen = None
        if prev and (target - prev["time"]).total_seconds() <= 6 * 3600:
            chosen = prev
        if nxt and (nxt["time"] - target).total_seconds() <= 180:
            chosen = nxt
        if not chosen:
            return None, None
        return chosen.get("mapId"), chosen


class LogWatcher(threading.Thread):
    """Independent read-only log scanner; does not depend on screenshots."""

    def __init__(self, app: "App"):
        super().__init__(daemon=True, name="log-watcher")
        self.app = app
        self.stop_event = threading.Event()

    def stop(self):
        self.stop_event.set()

    def run(self):
        # LogIndex.scan() has its own 4-second throttle; tick cheaply.
        while not self.stop_event.wait(1.0):
            try:
                self.app.logs.scan()
            except Exception as exc:
                print(f"[log] scan error: {exc}")


class ScreenshotWatcher(threading.Thread):
    def __init__(self, app: "App"):
        super().__init__(daemon=True, name="screenshot-watcher")
        self.app = app
        self.cfg = app.cfg
        self.dir = Path(self.cfg["screenshots_dir"])
        self.known: set[str] = set()
        self.seq = 0
        self.last_error = ""
        self.last_poll = 0.0
        self.history: list[dict] = []
        self.last_event: dict | None = None
        self.count = 0
        self.stop_event = threading.Event()

    def stop(self):
        self.stop_event.set()

    def _list_files(self):
        try:
            if not self.dir.exists():
                self.last_error = f"截图目录不存在: {self.dir}"
                return []
            files = [p for p in self.dir.iterdir()
                     if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")]
            files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            self.last_error = ""
            return files
        except OSError as exc:
            self.last_error = str(exc)
            return []

    def _analyse(self, path: Path) -> dict:
        shot = parse_screenshot(path)
        # Screenshots are deliberately NOT bound to the log timeline: local
        # raids and practice mode do not write EFT logs.  The browser displays
        # the position on whichever map is currently selected; map switching is
        # driven only by the initial page load and by later log-map changes.
        shot["mapId"] = None
        shot["mapName"] = None
        shot["floor"] = None
        shot["rotation"] = 0.0
        return shot

    def bootstrap(self):
        files = self._list_files()
        self.known = {p.name for p in files}
        self.count = len(files)
        self.history = [self._analyse(p) for p in files[: self.cfg["max_history"]]]
        if self.history:
            self.last_event = self.history[0]

    def run(self):
        self.bootstrap()
        interval = max(0.35, float(self.cfg["screenshot_poll_seconds"]))
        while not self.stop_event.wait(interval):
            self.last_poll = time.time()
            files = self._list_files()
            current = {p.name for p in files}
            new = [p for p in files if p.name not in self.known]
            removed = self.known - current
            if removed:
                self.known -= removed
            if not new:
                self.count = len(files)
                continue
            # Oldest first, so several rapid screenshots end on the newest one.
            new.sort(key=lambda p: p.stat().st_mtime)
            for path in new:
                self.known.add(path.name)
                event = self._analyse(path)
                self.seq += 1
                event["seq"] = self.seq
                event["receivedAt"] = time.time()
                self.last_event = event
                self.history.insert(0, event)
                self.history = self.history[: self.cfg["max_history"]]
                self.app.on_new_screenshot(event)
            self.count = len(files)


class App:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.data = load_dataset()
        self.lock = threading.RLock()
        self.logs = LogIndex(cfg["logs_dir"], self.data.get("aliases", ALIASES_DEFAULT))
        self.log_watcher = LogWatcher(self)
        self.log_watcher.start()
        self.watcher = ScreenshotWatcher(self)
        self.started = time.time()
        self.client_id = uuid.uuid4().hex
        self.init_db()

    # ------------------------------------------------------------------ db
    def db(self):
        con = sqlite3.connect(DB_PATH, timeout=10)
        con.row_factory = sqlite3.Row
        return con

    def init_db(self):
        with self.db() as con:
            con.executescript(
                """
                CREATE TABLE IF NOT EXISTS drawings (
                    id TEXT PRIMARY KEY, map_id TEXT NOT NULL, floor TEXT NOT NULL,
                    author TEXT NOT NULL, color TEXT NOT NULL, width REAL NOT NULL,
                    type TEXT NOT NULL DEFAULT 'stroke',
                    opacity REAL NOT NULL DEFAULT 1.0,
                    points TEXT NOT NULL, created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS idx_draw_map ON drawings(map_id, floor, deleted);
                CREATE TABLE IF NOT EXISTS positions (
                    id TEXT PRIMARY KEY, map_id TEXT NOT NULL, floor TEXT NOT NULL,
                    player_id TEXT NOT NULL, nickname TEXT NOT NULL, color TEXT NOT NULL,
                    x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
                    heading REAL NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
                    source TEXT NOT NULL DEFAULT 'local'
                );
                CREATE INDEX IF NOT EXISTS idx_pos_map ON positions(map_id, floor);
                CREATE INDEX IF NOT EXISTS idx_pos_player ON positions(player_id);
                """
            )
            columns = {row[1] for row in con.execute("PRAGMA table_info(drawings)")}
            if "type" not in columns:
                con.execute("ALTER TABLE drawings ADD COLUMN type TEXT NOT NULL DEFAULT 'stroke'")
            if "opacity" not in columns:
                con.execute("ALTER TABLE drawings ADD COLUMN opacity REAL NOT NULL DEFAULT 1.0")

    # -------------------------------------------------------------- helpers
    def map_name(self, map_id):
        if not map_id:
            return None
        m = self.data["_by_id"].get(map_id)
        return m["name"] if m else map_id

    def valid_floor(self, map_id: str, floor: str | None) -> str:
        m = self.data["_by_id"].get(map_id)
        if not m:
            raise ValueError("unknown mapId")
        base = m["floors"][0]["name"] if m.get("floors") else "Ground Level"
        if not floor:
            return base
        names = {f["name"] for f in m.get("floors", [])}
        if floor not in names:
            raise ValueError(f"unknown floor for {map_id}: {floor}")
        return floor

    # ------------------------------------------------------------- settings
    def _normalize_dir(self, value: str, label: str) -> str:
        value = os.path.expandvars(os.path.expanduser(str(value or "").strip().strip('"')))
        if not value:
            raise ValueError(f"{label}不能为空")
        path = os.path.abspath(value)
        if not os.path.isdir(path):
            raise ValueError(f"{label}不存在或不是文件夹：{path}")
        return os.path.normpath(path)

    def _save_config(self):
        payload = {
            "screenshots_dir": self.cfg["screenshots_dir"],
            "logs_dir": self.cfg["logs_dir"],
            "host": self.cfg.get("host", "127.0.0.1"),
            "port": self.cfg.get("port", 8765),
            "screenshot_poll_seconds": self.cfg.get("screenshot_poll_seconds", 0.8),
            "position_ttl_seconds": self.cfg.get("position_ttl_seconds", 75),
            "max_history": self.cfg.get("max_history", 40),
            "auto_delete_screenshots": bool(self.cfg.get("auto_delete_screenshots", False)),
            "setup_completed": bool(self.cfg.get("setup_completed", True)),
        }
        tmp = CONFIG_PATH.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, CONFIG_PATH)

    def _log_scan_info(self):
        dirs, files = self._log_targets()
        latest = None
        for p in dirs + files:
            try:
                mt = p.stat().st_mtime
                if latest is None or mt > latest:
                    latest = mt
            except OSError:
                pass
        return {
            "folders": len(dirs),
            "files": len(files),
            "latestAt": (dt.datetime.fromtimestamp(latest).strftime("%Y-%m-%d %H:%M")
                         if latest else None),
            "lastScan": self.logs.last_scan,
        }

    def discover_paths(self):
        return discover_paths(self.cfg)

    def check_path(self, value: str) -> dict:
        value = os.path.expandvars(os.path.expanduser(str(value or "").strip().strip('"')))
        path = Path(os.path.abspath(value)) if value else None
        if not path or not path.is_dir():
            return {"ok": True, "exists": False, "isDir": False,
                    "path": value, "screenshots": 0, "logFolders": 0}
        shots = 0
        try:
            shots = len([p for p in path.iterdir()
                         if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")])
        except OSError:
            pass
        logs = 0
        try:
            logs = len([p for p in path.iterdir()
                        if p.is_dir() and p.name.startswith("log_")])
        except OSError:
            pass
        return {"ok": True, "exists": True, "isDir": True,
                "path": str(path), "screenshots": shots, "logFolders": logs}

    def settings_payload(self) -> dict:
        with self.lock:
            w = self.watcher
            shots = Path(self.cfg["screenshots_dir"])
            logs = Path(self.cfg["logs_dir"])
            try:
                shot_count = len([p for p in shots.iterdir()
                                  if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")])
            except OSError:
                shot_count = 0
            return {
                "ok": True,
                "paths": {
                    "screenshots": self.cfg["screenshots_dir"],
                    "logs": self.cfg["logs_dir"],
                },
                "exists": {
                    "screenshots": shots.is_dir(),
                    "logs": logs.is_dir(),
                },
                "screenshotCount": shot_count,
                "logEvents": len(self.logs.events),
                "logError": self.logs.error,
                "logScan": self._log_scan_info(),
                "autoDeleteScreenshots": bool(self.cfg.get("auto_delete_screenshots", False)),
                "setupCompleted": bool(self.cfg.get("setup_completed", True)),
                "cleanup": self._cleanup_summary(),
                "watcher": {
                    "seq": w.seq,
                    "count": w.count,
                    "error": w.last_error,
                },
                "configPath": str(CONFIG_PATH),
            }

    def setup_payload(self) -> dict:
        defaults = {
            "screenshots": default_screenshot_dir(),
            "logs": default_logs_dir(self.cfg),
        }
        return {
            "ok": True,
            "completed": bool(self.cfg.get("setup_completed", True)),
            "defaults": defaults,
            "current": {
                "screenshots": self.cfg.get("screenshots_dir", ""),
                "logs": self.cfg.get("logs_dir", ""),
            },
        }

    def complete_setup(self, body: dict) -> dict:
        body = dict(body)
        body["setup_completed"] = True
        payload = self.update_settings(body)
        payload["setupCompleted"] = True
        return payload

    def update_settings(self, body: dict) -> dict:
        shots = self._normalize_dir(
            body.get("screenshots_dir") or body.get("screenshotsDir") or "",
            "截图目录")
        logs = self._normalize_dir(
            body.get("logs_dir") or body.get("logsDir") or "",
            "日志目录")
        auto_delete = bool(body.get("auto_delete_screenshots",
                          body.get("autoDeleteScreenshots",
                                   self.cfg.get("auto_delete_screenshots", False))))
        old_shots = os.path.normpath(self.cfg["screenshots_dir"])
        old_logs = os.path.normpath(self.cfg["logs_dir"])
        shots_changed = shots != old_shots
        logs_changed = logs != old_logs
        setup_completed = bool(body.get("setup_completed",
                                        self.cfg.get("setup_completed", True)))
        new_logs = LogIndex(logs, self.data.get("aliases", ALIASES_DEFAULT)) if logs_changed else None
        with self.lock:
            old_watcher = self.watcher
            old_seq = old_watcher.seq
            self.cfg["auto_delete_screenshots"] = auto_delete
            self.cfg["setup_completed"] = setup_completed
            if shots_changed:
                old_watcher.stop()
                old_watcher.join(timeout=2.5)
            self.cfg["screenshots_dir"] = shots
            self.cfg["logs_dir"] = logs
            self._save_config()
            if logs_changed and new_logs is not None:
                self.logs = new_logs
            if shots_changed:
                self.watcher = ScreenshotWatcher(self)
                self.watcher.seq = old_seq
                self.watcher.start()
            payload = self.settings_payload()
        payload["restarted"] = shots_changed or logs_changed
        return payload

    # -------------------------------------------------------------- cleanup
    def _screenshot_files(self):
        root = Path(self.cfg["screenshots_dir"])
        try:
            return [p for p in root.iterdir()
                    if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")]
        except OSError:
            return []

    def _log_targets(self):
        root = Path(self.cfg["logs_dir"])
        dirs, files = [], []
        try:
            for p in root.iterdir():
                if p.is_dir() and p.name.startswith("log_"):
                    dirs.append(p)
                elif p.is_file() and p.suffix.lower() == ".log":
                    files.append(p)
        except OSError:
            pass
        return dirs, files

    def _cleanup_summary(self):
        shots = self._screenshot_files()
        dirs, files = self._log_targets()
        shot_size = 0
        for p in shots:
            try: shot_size += p.stat().st_size
            except OSError: pass
        log_size = 0
        for p in dirs:
            for f in p.rglob("*"):
                try:
                    if f.is_file(): log_size += f.stat().st_size
                except OSError: pass
        for p in files:
            try: log_size += p.stat().st_size
            except OSError: pass
        return {
            "screenshots": {"count": len(shots), "bytes": shot_size},
            "logs": {"count": len(dirs) + len(files), "sessions": len(dirs), "bytes": log_size},
        }

    def cleanup_summary(self):
        return {"ok": True, "paths": {
            "screenshots": self.cfg["screenshots_dir"], "logs": self.cfg["logs_dir"]},
            "autoDeleteScreenshots": bool(self.cfg.get("auto_delete_screenshots", False)),
            "cleanup": self._cleanup_summary()}

    def _remove_file(self, path: Path):
        last = None
        for attempt in range(4):
            try:
                path.unlink()
                return
            except FileNotFoundError:
                return
            except OSError as exc:
                last = exc
                try:
                    os.chmod(path, stat.S_IWRITE | stat.S_IREAD)
                except OSError:
                    pass
                if attempt < 3:
                    time.sleep(0.2)
        raise last

    def _remove_tree(self, path: Path):
        last = None
        for attempt in range(3):
            try:
                shutil.rmtree(path)
                return
            except FileNotFoundError:
                return
            except OSError as exc:
                last = exc
                for root, dirs, files in os.walk(path):
                    for name in files:
                        try:
                            os.chmod(os.path.join(root, name), stat.S_IWRITE | stat.S_IREAD)
                        except OSError:
                            pass
                if attempt < 2:
                    time.sleep(0.25)
        raise last

    def delete_screenshots(self, confirm: bool):
        if not confirm:
            raise ValueError("confirmation required")
        files = self._screenshot_files()
        deleted, failed = 0, []
        for p in files:
            try:
                self._remove_file(p)
                deleted += 1
            except OSError as exc:
                failed.append({"name": p.name, "error": str(exc)})
        with self.lock:
            w = self.watcher
            w.known = set()
            w.history = []
            w.last_event = None
            w.count = 0
        return {"ok": True, "deleted": deleted, "failed": failed}

    def delete_logs(self, confirm: bool):
        if not confirm:
            raise ValueError("confirmation required")
        dirs, files = self._log_targets()
        deleted, failed = 0, []
        for p in dirs:
            try:
                self._remove_tree(p)
                deleted += 1
            except OSError as exc:
                failed.append({"name": p.name, "error": str(exc)})
        for p in files:
            try:
                self._remove_file(p)
                deleted += 1
            except OSError as exc:
                failed.append({"name": p.name, "error": str(exc)})
        with self.lock:
            self.logs = LogIndex(self.cfg["logs_dir"], self.data.get("aliases", ALIASES_DEFAULT))
        return {"ok": True, "deleted": deleted, "failed": failed}

    def ack_screenshot(self, name: str):
        if not self.cfg.get("auto_delete_screenshots", False):
            return {"ok": True, "deleted": False, "reason": "disabled"}
        with self.lock:
            events = ([self.watcher.last_event] if self.watcher.last_event else []) + list(self.watcher.history)
            event = next((e for e in events if e.get("name") == name), None)
            if not event or not event.get("coords") or not event.get("path"):
                return {"ok": True, "deleted": False, "reason": "not_recognised"}
            path = Path(event["path"])
            root = Path(self.cfg["screenshots_dir"]).resolve()
            try:
                resolved = path.resolve()
                if resolved.parent != root or resolved.suffix.lower() not in (".png", ".jpg", ".jpeg"):
                    return {"ok": True, "deleted": False, "reason": "outside_screenshots"}
                self._remove_file(resolved)
                event["deleted"] = True
                return {"ok": True, "deleted": True}
            except OSError as exc:
                return {"ok": True, "deleted": False, "reason": str(exc)}

    def on_new_screenshot(self, event: dict):
        # Reserved for future notifications (e.g. webhooks).
        print(f"[shot] {event.get('timeText')} map={event.get('mapId')} "
              f"floor={event.get('floor')} pos={event.get('x')},{event.get('y')},{event.get('z')}")

    def known_active_tasks(self) -> list[str]:
        catalog = self.data.get("tasks", {}).get("tasks", {})
        return [tid for tid in self.logs.active_quest_ids if tid in catalog]

    def log_state(self):
        latest = self.logs.latest()
        quest_info = {
            "activeTaskIds": self.known_active_tasks(),
            "questEvents": len(self.logs.quest_events),
        }
        if not latest:
            return {"available": False, "error": self.logs.error,
                    "mapId": None, "mapName": None, "at": None,
                    "staleSeconds": None, **quest_info}
        age = (dt.datetime.now() - latest["time"]).total_seconds()
        return {
            "available": True,
            "error": self.logs.error,
            "mapId": latest.get("mapId"),
            "mapName": self.map_name(latest.get("mapId")),
            "at": latest["time"].strftime("%Y-%m-%d %H:%M:%S"),
            "kind": latest["kind"],
            "raw": latest["raw"],
            "staleSeconds": round(age, 1),
            **quest_info,
        }

    def bootstrap_payload(self):
        w = self.watcher
        with self.lock:
            history = [self.public_shot(s) for s in w.history]
            latest = self.public_shot(w.last_event) if w.last_event else None
            seq = w.seq
        return {
            "ok": True,
            "clientId": self.client_id,
            "serverTime": time.time(),
            "autoDeleteScreenshots": bool(self.cfg.get("auto_delete_screenshots", False)),
            "setupCompleted": bool(self.cfg.get("setup_completed", True)),
            "version": self.data.get("version", {}),
            "dataset": self.data.get("_health"),
            "maps": self.data["maps"],
            "extracts": self.data["extracts"],
            "switches": self.data.get("switches", {}),
            "labels": self.data.get("labels", {}),
            "aliases": self.data.get("aliases", {}),
            "paths": {
                "screenshots": str(self.cfg["screenshots_dir"]),
                "logs": str(self.cfg["logs_dir"]),
            },
            "log": self.log_state(),
            "watcher": {
                "seq": seq,
                "count": w.count,
                "error": w.last_error,
                "lastPoll": w.last_poll,
            },
            "history": history,
            "latest": latest,
            "taskMeta": self.data.get("tasks", {}).get("meta", {}),
            "positionTtl": self.cfg["position_ttl_seconds"],
            "api": {
                "version": 1,
                "docs": "API.md",
                "endpoints": [
                    "GET /api/maps", "GET /api/tasks", "GET /api/positions", "POST /api/positions",
                    "DELETE /api/positions/{id}", "GET /api/drawings",
                    "POST /api/drawings/batch", "GET /api/state",
                ],
            },
        }

    def public_shot(self, shot: dict):
        if not shot:
            return None
        keys = ("name", "timeText", "mtime", "coords", "x", "y", "z", "fov",
                "floor", "mapId", "mapName", "seq", "rotation", "quat", "logKind")
        out = {k: shot.get(k) for k in keys}
        if out.get("floor") is None and out.get("mapId"):
            cfg = self.data["_by_id"].get(out["mapId"])
            if cfg:
                out["floor"] = cfg["floors"][0]["name"]
        return out

    def simulate(self, body: dict) -> dict:
        map_id = body.get("mapId") or body.get("map_id")
        cfg = self.data["_by_id"].get(map_id)
        if not cfg:
            raise ValueError("unknown mapId")
        point = {
            "x": float(body["x"]), "y": float(body["y"]), "z": float(body["z"]),
            "rotation": float(body.get("rotation") or 0),
        }
        floor = body.get("floor") or detect_floor(
            cfg, point, self.data["_evidence"].get(map_id, []))
        event = {
            "name": "manual-test.png", "timeText": time.strftime("%Y-%m-%d %H:%M"),
            "coords": True, "x": point["x"], "y": point["y"], "z": point["z"],
            "floor": floor, "mapId": map_id, "mapName": cfg["name"],
            "rotation": point["rotation"], "seq": self.watcher.seq + 1,
            "logKind": "simulate", "simulated": True,
        }
        self.watcher.seq += 1
        self.watcher.last_event = event
        self.watcher.history.insert(0, event)
        self.watcher.history = self.watcher.history[: self.cfg["max_history"]]
        self.on_new_screenshot(event)
        return self.public_shot(event)

    # ------------------------------------------------------------- drawings
    def get_drawings(self, map_id: str, floor: str):
        with self.db() as con:
            rows = con.execute(
                "SELECT id,map_id,floor,author,color,width,type,opacity,points,created_at,updated_at "
                "FROM drawings WHERE map_id=? AND floor=? AND deleted=0 "
                "ORDER BY created_at ASC", (map_id, floor)).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["type"] = d.get("type") or "stroke"
            d["opacity"] = float(d.get("opacity") if d.get("opacity") is not None else 1.0)
            try:
                d["points"] = json.loads(d["points"])
            except Exception:
                d["points"] = []
            out.append(d)
        return out

    def get_all_drawings(self):
        with self.db() as con:
            rows = con.execute(
                "SELECT id,map_id,floor,author,color,width,type,opacity,points,created_at,updated_at "
                "FROM drawings WHERE deleted=0 ORDER BY map_id,floor,created_at ASC"
            ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["type"] = d.get("type") or "stroke"
            d["opacity"] = float(d.get("opacity") if d.get("opacity") is not None else 1.0)
            try:
                d["points"] = json.loads(d["points"])
            except Exception:
                d["points"] = []
            out.append(d)
        return out

    def save_drawings(self, body: dict):
        map_id = body.get("mapId") or body.get("map_id")
        floor = self.valid_floor(map_id, body.get("floor"))
        author = str(body.get("author") or "local")[:64]
        if not map_id or map_id not in self.data["_by_id"]:
            raise ValueError("unknown mapId")
        strokes = body.get("strokes") or []
        deleted = body.get("deletedIds") or []
        now = int(time.time() * 1000)
        allowed_types = {"stroke", "rect", "ellipse", "pin"}
        with self.db() as con:
            for sid in deleted:
                con.execute("UPDATE drawings SET deleted=1, updated_at=? WHERE id=? AND author=?",
                            (now, str(sid), author))
            for s in strokes[-500:]:
                sid = str(s.get("id") or uuid.uuid4())
                kind = str(s.get("type") or "stroke")
                if kind not in allowed_types:
                    kind = "stroke"
                min_points = 1 if kind == "pin" else 2
                points = s.get("points") or []
                if len(points) < min_points or len(points) > 20000:
                    continue
                clean = []
                for p in points:
                    if isinstance(p, (list, tuple)) and len(p) >= 2:
                        clean.append([round(float(p[0]), 2), round(float(p[1]), 2)])
                if len(clean) < min_points:
                    continue
                if kind != "pin":
                    clean = clean[:2] if kind in ("rect", "ellipse") else clean
                color = str(s.get("color") or "#ffb347")[:32]
                width = max(1.0, min(40.0, float(s.get("width") or 3)))
                opacity = max(0.1, min(1.0, float(s.get("opacity") if s.get("opacity") is not None else 1.0)))
                con.execute(
                    "INSERT INTO drawings(id,map_id,floor,author,color,width,type,opacity,points,created_at,updated_at,deleted) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?,?,0) "
                    "ON CONFLICT(id) DO UPDATE SET color=excluded.color,width=excluded.width,"
                    "type=excluded.type,opacity=excluded.opacity,points=excluded.points,"
                    "updated_at=excluded.updated_at,deleted=0",
                    (sid, map_id, floor, author, color, width, kind, opacity, json.dumps(clean),
                     int(s.get("createdAt") or now), now))
        return {"ok": True, "count": len(strokes), "deleted": len(deleted)}

    def clear_client_data(self):
        with self.db() as con:
            drawings = con.execute("DELETE FROM drawings").rowcount
            positions = con.execute("DELETE FROM positions").rowcount
        return {"ok": True, "drawings": drawings, "positions": positions}

    def clear_drawings(self, map_id: str, floor: str, author: str | None):
        if not map_id:
            raise ValueError("mapId required")
        floor = self.valid_floor(map_id, floor)
        with self.db() as con:
            if author:
                n = con.execute(
                    "UPDATE drawings SET deleted=1,updated_at=? "
                    "WHERE map_id=? AND floor=? AND author=? AND deleted=0",
                    (int(time.time() * 1000), map_id, floor, author)).rowcount
            else:
                n = con.execute(
                    "UPDATE drawings SET deleted=1,updated_at=? "
                    "WHERE map_id=? AND floor=? AND deleted=0",
                    (int(time.time() * 1000), map_id, floor)).rowcount
        return {"ok": True, "deleted": n}

    # ------------------------------------------------------------ positions
    def get_positions(self, map_id: str, floor: str | None = None):
        now = int(time.time() * 1000)
        with self.db() as con:
            con.execute("DELETE FROM positions WHERE expires_at < ?", (now,))
            if floor:
                rows = con.execute(
                    "SELECT * FROM positions WHERE map_id=? AND floor=? AND expires_at>=? "
                    "ORDER BY updated_at DESC", (map_id, floor, now)).fetchall()
            else:
                rows = con.execute(
                    "SELECT * FROM positions WHERE map_id=? AND expires_at>=? "
                    "ORDER BY updated_at DESC", (map_id, now)).fetchall()
        return [dict(r) for r in rows]

    def set_position(self, body: dict):
        map_id = body.get("mapId") or body.get("map_id")
        if map_id not in self.data["_by_id"]:
            raise ValueError("unknown mapId")
        floor = self.valid_floor(map_id, body.get("floor"))
        player_id = str(body.get("playerId") or body.get("player_id") or "")[:80]
        if not player_id:
            raise ValueError("playerId required")
        now = int(time.time() * 1000)
        ttl = int(body.get("ttl") or self.cfg["position_ttl_seconds"])
        ttl = max(15, min(600, ttl))
        nickname = str(body.get("nickname") or "玩家")[:32]
        color = str(body.get("color") or "#ffb347")[:32]
        heading = float(body.get("heading") or 0)
        x, y, z = float(body["x"]), float(body["y"]), float(body["z"])
        pid = body.get("id") or hashlib.sha1(
            (player_id + map_id).encode("utf-8")).hexdigest()[:16]
        with self.db() as con:
            con.execute("DELETE FROM positions WHERE player_id=?", (player_id,))
            con.execute(
                "INSERT INTO positions(id,map_id,floor,player_id,nickname,color,x,y,z,heading,"
                "created_at,updated_at,expires_at,source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (pid, map_id, floor, player_id, nickname, color, x, y, z, heading,
                 now, now, now + ttl * 1000, str(body.get("source") or "local")))
        return {"ok": True, "id": pid, "expiresAt": now + ttl * 1000}

    def clear_positions(self, player_id: str | None):
        with self.db() as con:
            if player_id:
                n = con.execute("DELETE FROM positions WHERE player_id=?", (player_id,)).rowcount
            else:
                n = con.execute("DELETE FROM positions").rowcount
        return {"ok": True, "deleted": n}


# ---------------------------------------------------------------------------
# HTTP server
# ---------------------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    server_version = "TarkovTacticalMap/1.0"
    app: App  # injected on the server class

    def log_message(self, fmt, *args):
        if os.environ.get("EFT_MAP_VERBOSE"):
            super().log_message(fmt, *args)

    def _send_json(self, payload, status=200):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(data)

    def _send_file(self, path: Path, cache=False):
        if not path.exists() or not path.is_file():
            self._send_json({"ok": False, "error": "not found"}, 404)
            return
        ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        if path.suffix.lower() == ".svg":
            ctype = "image/svg+xml"
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "public, max-age=3600" if cache else "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(data)

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Client-Id")

    def _body(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length > 8 * 1024 * 1024:
                raise ValueError("body too large")
            raw = self.rfile.read(length) if length else b"{}"
            return json.loads(raw.decode("utf-8") or "{}")
        except Exception as exc:
            raise ValueError(f"invalid JSON body: {exc}")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        try:
            self._route_get()
        except BrokenPipeError:
            pass
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, 500)

    def do_POST(self):
        try:
            self._route_post()
        except ValueError as exc:
            self._send_json({"ok": False, "error": str(exc)}, 400)
        except BrokenPipeError:
            pass
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, 500)

    def do_DELETE(self):
        try:
            self._route_delete()
        except ValueError as exc:
            self._send_json({"ok": False, "error": str(exc)}, 400)
        except BrokenPipeError:
            pass
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, 500)

    def _url(self):
        return urllib.parse.urlsplit(self.path)

    def _route_get(self):
        app = self.app
        url = self._url()
        path = url.path
        q = urllib.parse.parse_qs(url.query)
        if path in ("/", "/index.html"):
            return self._send_file(WEB_DIR / "index.html")
        if path.startswith("/static/"):
            rel = path[len("/static/"):]
            target = (WEB_DIR / rel).resolve()
            if not str(target).startswith(str(WEB_DIR.resolve())):
                return self._send_json({"ok": False, "error": "forbidden"}, 403)
            return self._send_file(target, cache=False)
        if path.startswith("/data/"):
            rel = path[len("/data/"):]
            target = (DATA_DIR / rel).resolve()
            if not str(target).startswith(str(DATA_DIR.resolve())):
                return self._send_json({"ok": False, "error": "forbidden"}, 403)
            return self._send_file(target, cache=True)
        if path == "/api/bootstrap":
            return self._send_json(app.bootstrap_payload())
        if path == "/api/state":
            with app.lock:
                w = app.watcher
                latest = app.public_shot(w.last_event) if w.last_event else None
                seq = w.seq
                history = [app.public_shot(s) for s in w.history[:12]]
            return self._send_json({
                "ok": True, "seq": seq, "latest": latest, "history": history,
                "log": app.log_state(),
                "watcher": {"seq": seq, "count": w.count, "error": w.last_error},
                "serverTime": time.time(),
            })
        if path == "/api/tasks":
            catalog = app.data.get("tasks", {"meta": {}, "tasks": {}})
            return self._send_json({
                "ok": True,
                "meta": catalog.get("meta", {}),
                "tasks": catalog.get("tasks", {}),
                "activeTaskIds": app.known_active_tasks(),
                "questEvents": len(app.logs.quest_events),
            })
        if path == "/api/maps":
            return self._send_json({"ok": True, "maps": app.data["maps"],
                                    "extracts": app.data["extracts"],
                                    "switches": app.data.get("switches", {}),
                                    "labels": app.data.get("labels", {}),
                                    "version": app.data.get("version", {})})
        if path == "/api/settings":
            return self._send_json(app.settings_payload())
        if path == "/api/setup":
            return self._send_json(app.setup_payload())
        if path == "/api/cleanup":
            return self._send_json(app.cleanup_summary())
        if path == "/api/discover-paths":
            return self._send_json(app.discover_paths())
        if path == "/api/check-path":
            return self._send_json(app.check_path((q.get("path") or [""])[0]))
        if path == "/api/positions":
            map_id = (q.get("map_id") or q.get("mapId") or [""])[0]
            if not map_id:
                raise ValueError("map_id required")
            floor = (q.get("floor") or [None])[0]
            return self._send_json({"ok": True, "positions": app.get_positions(map_id, floor)})
        if path == "/api/drawings":
            map_id = (q.get("map_id") or q.get("mapId") or [""])[0]
            floor = (q.get("floor") or ["Ground Level"])[0]
            if not map_id:
                raise ValueError("map_id required")
            return self._send_json({"ok": True, "drawings": app.get_drawings(map_id, floor)})
        if path == "/api/drawings/all":
            return self._send_json({"ok": True, "drawings": app.get_all_drawings()})
        if path in ("/api/health", "/api/version"):
            return self._send_json({
                "ok": True, "service": "tarkov-tactical-map",
                "version": app.data.get("version", {}),
                "uptime": round(time.time() - app.started, 1),
                "maps": len(app.data["maps"]),
                "dataset": app.data.get("_health"),
            })
        if path == "/api/recent":
            with app.lock:
                return self._send_json({"ok": True, "history": [
                    app.public_shot(s) for s in app.watcher.history]})
        self._send_json({"ok": False, "error": "not found"}, 404)

    def _route_post(self):
        app = self.app
        path = self._url().path
        body = self._body()
        if path == "/api/positions":
            return self._send_json(app.set_position(body))
        if path == "/api/settings":
            return self._send_json(app.update_settings(body))
        if path == "/api/setup":
            return self._send_json(app.complete_setup(body))
        if path == "/api/pick-folder":
            remote = self.client_address[0] if self.client_address else ""
            if remote not in ("127.0.0.1", "::1", "localhost"):
                return self._send_json(
                    {"ok": False, "error": "远程访问不能浏览主机文件夹"}, 403)
            folder = pick_folder_dialog(
                str(body.get("initial") or ""),
                str(body.get("title") or "选择文件夹"))
            return self._send_json({"ok": True, "path": folder, "cancelled": not bool(folder)})
        if path == "/api/cleanup/screenshots":
            if body.get("confirm") is not True:
                raise ValueError("confirm=true required")
            return self._send_json(app.delete_screenshots(True))
        if path == "/api/cleanup/logs":
            if body.get("confirm") is not True:
                raise ValueError("confirm=true required")
            return self._send_json(app.delete_logs(True))
        if path == "/api/screenshots/ack":
            return self._send_json(app.ack_screenshot(str(body.get("name") or "")))
        if path == "/api/positions/clear":
            return self._send_json(app.clear_positions(str(body.get("playerId") or "") or None))
        if path == "/api/drawings":
            return self._send_json(app.save_drawings(body))
        if path == "/api/drawings/batch":
            return self._send_json(app.save_drawings(body))
        if path == "/api/drawings/clear":
            return self._send_json(app.clear_drawings(
                body.get("mapId") or body.get("map_id"),
                body.get("floor") or "Ground Level",
                body.get("author")))
        if path == "/api/client-data/clear":
            return self._send_json(app.clear_client_data())
        if path == "/api/rescan-logs":
            app.logs.scan(force=True)
            return self._send_json({"ok": True, "events": len(app.logs.events),
                                    "log": app.log_state()})
        if path == "/api/debug/simulate":
            return self._send_json({"ok": True, "event": app.simulate(body)})
        self._send_json({"ok": False, "error": "not found"}, 404)

    def _route_delete(self):
        app = self.app
        url = self._url()
        q = urllib.parse.parse_qs(url.query)
        if url.path.startswith("/api/positions/"):
            pid = url.path.rsplit("/", 1)[-1]
            with app.db() as con:
                n = con.execute("DELETE FROM positions WHERE id=?", (pid,)).rowcount
            return self._send_json({"ok": True, "deleted": n})
        if url.path == "/api/positions":
            player = (q.get("player_id") or q.get("playerId") or [None])[0]
            if not player:
                raise ValueError("player_id required")
            return self._send_json(app.clear_positions(player))
        if url.path == "/api/drawings":
            if q.get("id"):
                with app.db() as con:
                    n = con.execute("UPDATE drawings SET deleted=1,updated_at=? WHERE id=?",
                                    (int(time.time() * 1000), q["id"][0])).rowcount
                return self._send_json({"ok": True, "deleted": n})
            return self._send_json(app.clear_drawings(
                (q.get("map_id") or q.get("mapId") or [""])[0],
                (q.get("floor") or ["Ground Level"])[0],
                (q.get("author") or [None])[0]))
        self._send_json({"ok": False, "error": "not found"}, 404)


class MapServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def _steam_library_roots():
    """Best-effort Steam library discovery (no full-disk scan)."""
    roots = []
    for env in ("ProgramFiles(x86)", "ProgramFiles"):
        base = os.environ.get(env)
        if base:
            roots.append(Path(base) / "Steam")
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as key:
            steam = winreg.QueryValueEx(key, "SteamPath")[0]
            roots.append(Path(steam))
    except Exception:
        pass
    libraries = []
    for root in roots:
        vdf = root / "steamapps" / "libraryfolders.vdf"
        try:
            text = vdf.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for m in re.finditer(r'"path"\s+"([^"]+)"', text):
            p = Path(m.group(1).replace("\\\\", "\\"))
            if p not in libraries:
                libraries.append(p)
    return libraries


def discover_paths(cfg: dict):
    """Find likely EFT log/screenshot folders without walking whole drives."""
    home = Path.home()
    log_roots = []
    shot_candidates = [
        home / "Documents" / "Escape from Tarkov" / "Screenshots",
        home / "OneDrive" / "Documents" / "Escape from Tarkov" / "Screenshots",
        Path(cfg.get("screenshots_dir", "")),
    ]
    # Common Battlestate install locations.
    for base in (
        Path(os.environ.get("ProgramFiles", "")) / "Battlestate Games" / "EFT",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Battlestate Games" / "EFT",
        Path("C:/Battlestate Games/EFT"),
        Path("D:/Battlestate Games/EFT"),
        Path("D:/EFTgame/Escape from Tarkov"),
        Path("C:/EFTgame/Escape from Tarkov"),
        Path(cfg.get("logs_dir", "")).parent,
    ):
        log_roots.append(base)
    for library in _steam_library_roots():
        log_roots.append(library / "steamapps" / "common" / "Escape from Tarkov")
    log_roots.append(Path(cfg.get("logs_dir", "")))
    log_results = []
    seen = set()
    for root in log_roots:
        for logs in (root, root / "Logs", root / "build" / "Logs"):
            try:
                key = str(logs.resolve()).lower()
            except OSError:
                continue
            if key in seen or not logs.is_dir():
                continue
            seen.add(key)
            folders = [p for p in logs.iterdir() if p.is_dir() and p.name.startswith("log_")]
            if not folders:
                continue
            latest = max((p.stat().st_mtime for p in folders), default=0)
            log_results.append({
                "path": str(logs), "folders": len(folders),
                "latestAt": dt.datetime.fromtimestamp(latest).strftime("%Y-%m-%d %H:%M") if latest else None,
                "latestMtime": latest,
            })
    log_results.sort(key=lambda x: x["latestMtime"], reverse=True)
    shot_results = []
    seen.clear()
    for p in shot_candidates:
        try:
            key = str(p.resolve()).lower()
        except OSError:
            continue
        if key in seen or not p.is_dir():
            continue
        seen.add(key)
        images = [f for f in p.iterdir() if f.is_file() and f.suffix.lower() in (".png", ".jpg", ".jpeg")]
        if images:
            latest = max(f.stat().st_mtime for f in images)
            shot_results.append({"path": str(p), "count": len(images),
                                 "latestAt": dt.datetime.fromtimestamp(latest).strftime("%Y-%m-%d %H:%M")})
    shot_results.sort(key=lambda x: x["latestAt"] or "", reverse=True)
    return {
        "ok": True,
        "logs": log_results,
        "screenshots": shot_results,
        "best": {
            "logs": log_results[0]["path"] if log_results else None,
            "screenshots": shot_results[0]["path"] if shot_results else None,
        },
    }


def _documents_dir() -> Path:
    """Return the Windows Documents known-folder, including redirected folders."""
    candidates = []
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as key:
            value = str(winreg.QueryValueEx(key, "Personal")[0])
            candidates.append(Path(os.path.expandvars(value)))
    except Exception:
        pass
    candidates.extend([
        Path.home() / "Documents",
        Path.home() / "OneDrive" / "Documents",
    ])
    for path in candidates:
        if path.is_dir():
            return path
    return Path.home() / "Documents"


def default_screenshot_dir() -> str:
    docs = _documents_dir()
    primary = docs / "Escape from Tarkov" / "Screenshots"
    onedrive = Path.home() / "OneDrive" / "Documents" / "Escape from Tarkov" / "Screenshots"
    for path in (primary, onedrive):
        if path.is_dir():
            return str(path)
    return str(primary)


def default_logs_dir(cfg: dict) -> str:
    try:
        result = discover_paths(cfg)
        best = result.get("best", {}).get("logs")
        if best:
            return best
    except Exception:
        pass
    return ""


def pick_folder_dialog(initial: str, title: str) -> str:
    """Open a native Windows folder dialog from the local server process."""
    if os.name != "nt":
        raise ValueError("文件夹选择器仅支持 Windows")
    safe_initial = str(initial or "").replace("'", "''")
    safe_title = str(title or "选择文件夹").replace("'", "''")
    script = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "$d=New-Object System.Windows.Forms.FolderBrowserDialog;"
        "$d.Description='" + safe_title + "';"
        "$d.ShowNewFolderButton=$true;"
        "if('" + safe_initial + "' -and (Test-Path -LiteralPath '" + safe_initial + "')){"
        "$d.SelectedPath='" + safe_initial + "'};"
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8;"
        "if($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){"
        "[Console]::WriteLine($d.SelectedPath)}"
    )
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.run(
        ["powershell.exe", "-NoProfile", "-STA", "-Command", script],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=300, creationflags=flags)
    if proc.returncode != 0:
        raise ValueError((proc.stderr or "文件夹选择器启动失败").strip())
    return (proc.stdout or "").strip()


def choose_port(host: str, port: int):
    for p in range(port, port + 25):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind((host, p))
                return p
            except OSError:
                continue
    raise SystemExit(f"没有可用端口（{port}-{port + 24}）")


def _watch_parent(pid: int):
    """Exit if the desktop shell process disappears (prevents orphan servers)."""
    try:
        if os.name == "nt":
            import ctypes
            handle = ctypes.windll.kernel32.OpenProcess(0x00100000, False, pid)
            if not handle:
                return
            ctypes.windll.kernel32.WaitForSingleObject(handle, 0xFFFFFFFF)
        else:
            while True:
                os.kill(pid, 0)
                time.sleep(1.0)
    except Exception:
        return
    os._exit(0)


def main():
    parser = argparse.ArgumentParser(description="Tarkov Tactical Map local server")
    parser.add_argument("--host", default=None)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--parent-pid", type=int, default=0)
    parser.add_argument("--diagnose", action="store_true", help="打印环境与地图完整性后退出")
    parser.add_argument("--config", default=str(CONFIG_PATH))
    args = parser.parse_args()

    cfg = load_config()
    if args.host:
        cfg["host"] = args.host
    if args.port:
        cfg["port"] = args.port
    if args.diagnose:
        raise SystemExit(diagnose(cfg))
    if not Path(cfg["screenshots_dir"]).exists():
        print(f"[warn] 截图目录不存在: {cfg['screenshots_dir']}")
    if not Path(cfg["logs_dir"]).exists():
        print(f"[warn] 日志目录不存在: {cfg['logs_dir']}")

    app = App(cfg)
    handler = type("BoundHandler", (Handler,), {"app": app})
    port = choose_port(cfg["host"], int(cfg["port"]))
    server = MapServer((cfg["host"], port), handler)
    app.watcher.start()

    url = f"http://{cfg['host']}:{port}"
    browse_url = f"http://{'127.0.0.1' if cfg['host'] in ('0.0.0.0', '::') else cfg['host']}:{port}"
    print("=" * 66)
    print("  EFT // TACTICAL MAP   -   本地战术地图")
    print("=" * 66)
    print(f"  地图工作区 : {BASE_DIR}")
    print(f"  截图监视   : {cfg['screenshots_dir']}")
    print(f"  日志读取   : {cfg['logs_dir']} (只读)")
    dh = app.data.get("_health", {})
    print(f"  地图数据   : {dh.get('maps')}/{dh.get('expectedMaps')} 张 · "
          f"撤离点 {dh.get('extracts', 0)} · 过点 {dh.get('transits', 0)}")
    print(f"  服务地址   : {url}")
    if browse_url != url:
        print(f"  本机访问   : {browse_url}  (局域网请用本机 IP)")
    print("  退出       : Ctrl+C")
    print("=" * 66)

    try:
        (BASE_DIR / "ui_url.txt").write_text(browse_url + "\n", encoding="utf-8")
    except OSError:
        pass
    print("  打开网页   : 双击「打开网页.bat」，或手动访问上面的本机地址")
    if args.parent_pid:
        threading.Thread(target=_watch_parent, args=(args.parent_pid,), daemon=True,
                         name="parent-watchdog").start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已退出。")
    finally:
        server.server_close()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
