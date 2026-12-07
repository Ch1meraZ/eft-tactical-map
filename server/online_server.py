#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""EFT Tactical Map online synchronization server.

Only the Python standard library is required. The server keeps synchronized
operations and positions in memory and exposes the protocol documented in
ONLINE_PROTOCOL.md.
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import socket
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "1.2"
DEFAULT_PORT = 9000
POSITION_TTL_SECONDS = 75
MAX_BODY_BYTES = 2 * 1024 * 1024
MAX_OPS_PER_RAID = 20000
MAX_RESPONSE_OPS = 1000
PLAYER_TIMEOUT_SECONDS = 75


class RaidState:
    def __init__(self, raid_id: str):
        self.raid_id = raid_id
        self.cursor = 0
        self.ops: list[dict] = []
        self.seen_ops: set[str] = set()
        self.positions: dict[str, dict] = {}
        self.clients: dict[str, dict] = {}
        self.memos: dict[str, dict] = {}


class SyncStore:
    def __init__(self):
        self.lock = threading.RLock()
        self.raids: dict[str, RaidState] = {}

    def raid(self, raid_id: str) -> RaidState:
        state = self.raids.get(raid_id)
        if state is None:
            state = RaidState(raid_id)
            self.raids[raid_id] = state
        return state

    def _clean_memos(self, raw) -> list[dict]:
        if not isinstance(raw, list):
            return []
        result = []
        for item in raw[:50]:
            if not isinstance(item, dict):
                continue
            text = str(item.get("text") or "").strip()
            if not text:
                continue
            result.append({
                "id": str(item.get("id") or "")[:80],
                "text": text[:300],
                "createdAt": int(item.get("createdAt") or time.time() * 1000),
                "updatedAt": int(item.get("updatedAt") or time.time() * 1000),
            })
        return result

    def _clean_tasks(self, raw) -> list[str] | None:
        """Task IDs are small opaque strings; reject anything else."""
        if not isinstance(raw, list):
            return None
        cleaned = []
        for item in raw[:120]:
            value = str(item or "").strip()
            if not value or len(value) > 80:
                continue
            if value not in cleaned:
                cleaned.append(value)
        return cleaned

    def _clear_client_ops(self, state: RaidState, client_id: str, author: str, reason: str):
        """Remove a client's drawing ops and announce a purge before a resync."""
        before = len(state.ops)
        if author:
            state.ops = [
                op for op in state.ops
                if op.get("author") != author and op.get("clientId") != client_id
            ]
        else:
            state.ops = [op for op in state.ops if op.get("clientId") != client_id]
        if len(state.ops) == before:
            return
        now = time.time()
        state.cursor += 1
        purge = {
            "opId": f"resync-{client_id}-{int(now * 1000)}",
            "clientId": client_id,
            "author": author,
            "type": "purge",
            "mapId": "",
            "floor": "",
            "reason": reason,
            "ts": int(now * 1000),
            "serverSeq": state.cursor,
            "raidId": state.raid_id,
        }
        state.ops.append(purge)
        state.seen_ops.add(purge["opId"])

    def _purge_stale(self, state: RaidState, now: float):
        stale = [
            client_id for client_id, info in state.clients.items()
            if now - float(info.get("last_seen") or 0) > PLAYER_TIMEOUT_SECONDS
        ]
        for client_id in stale:
            self._remove_client(state, client_id, "timeout")

    def _remove_client(self, state: RaidState, client_id: str, reason: str):
        info = state.clients.pop(client_id, None)
        state.memos.pop(client_id, None)
        if not info:
            return
        author = info.get("author") or ""
        player_id = info.get("player_id") or ""
        state.positions.pop(player_id, None)
        if author:
            state.ops = [
                op for op in state.ops
                if op.get("author") != author and op.get("clientId") != client_id
            ]
        else:
            state.ops = [op for op in state.ops if op.get("clientId") != client_id]
        now = time.time()
        state.cursor += 1
        purge = {
            "opId": f"purge-{client_id}-{int(now * 1000)}",
            "clientId": client_id,
            "author": author,
            "playerId": player_id,
            "type": "purge",
            "mapId": "",
            "floor": "",
            "reason": reason,
            "ts": int(now * 1000),
            "serverSeq": state.cursor,
            "raidId": state.raid_id,
        }
        state.ops.append(purge)
        state.seen_ops.add(purge["opId"])

    def leave(self, raid_id: str, client_id: str):
        with self.lock:
            state = self.raids.get(raid_id)
            if state:
                self._remove_client(state, client_id, "leave")

    def sync(self, body: dict) -> dict:
        raid_id = str(body.get("raidId") or "default")[:64]
        client_id = str(body.get("clientId") or body.get("playerId") or "")[:64]
        player_id = str(body.get("playerId") or "")[:64]
        author = str(body.get("author") or player_id or client_id)[:64]
        nickname = str(body.get("nickname") or "玩家")[:32]
        color = str(body.get("color") or "#ffb347")[:32]
        map_id = str(body.get("mapId") or "")[:64]
        floor = str(body.get("floor") or "")[:64]
        try:
            client_cursor = int(body.get("cursor") or 0)
        except (TypeError, ValueError):
            client_cursor = 0

        with self.lock:
            state = self.raid(raid_id)
            now = time.time()
            self._purge_stale(state, now)

            if client_id:
                existing = state.clients.get(client_id) or {}
                tasks = self._clean_tasks(body.get("tasks"))
                if tasks is None:
                    tasks = existing.get("tasks", [])
                state.clients[client_id] = {
                    "client_id": client_id,
                    "player_id": player_id,
                    "author": author,
                    "nickname": nickname,
                    "color": color,
                    "tasks": tasks,
                    "last_seen": now,
                }

            if client_id and bool(body.get("resync")):
                self._clear_client_ops(state, client_id, author, "resync")

            for raw in body.get("ops") or []:
                if not isinstance(raw, dict):
                    continue
                op = dict(raw)
                op_id = str(op.get("opId") or "")[:128]
                if not op_id or op_id in state.seen_ops:
                    continue
                op.setdefault("clientId", client_id)
                op.setdefault("author", author)
                state.cursor += 1
                op["serverSeq"] = state.cursor
                op["raidId"] = raid_id
                state.ops.append(op)
                state.seen_ops.add(op_id)
                if len(state.ops) > MAX_OPS_PER_RAID:
                    state.ops = state.ops[-MAX_OPS_PER_RAID:]
                    if len(state.seen_ops) > MAX_OPS_PER_RAID * 2:
                        state.seen_ops = {str(o.get("opId")) for o in state.ops}

            position = body.get("position")
            if isinstance(position, dict) and player_id:
                state.positions[player_id] = {
                    "map_id": str(position.get("map_id") or map_id)[:64],
                    "floor": str(position.get("floor") or floor)[:64],
                    "player_id": player_id,
                    "nickname": nickname,
                    "color": color,
                    "x": float(position.get("x") or 0),
                    "y": float(position.get("y") or 0),
                    "z": float(position.get("z") or 0),
                    "heading": float(position.get("heading") or 0),
                    "updated_at": now,
                }

            if client_id and "memos" in body:
                state.memos[client_id] = {
                    "client_id": client_id,
                    "player_id": player_id,
                    "author": author,
                    "nickname": nickname,
                    "color": color,
                    "items": self._clean_memos(body.get("memos")),
                    "updated_at": now,
                }

            expired = [pid for pid, p in state.positions.items()
                       if now - p.get("updated_at", 0) > POSITION_TTL_SECONDS]
            for pid in expired:
                state.positions.pop(pid, None)

            available = [op for op in state.ops
                         if int(op.get("serverSeq") or 0) > client_cursor]
            response_ops = available[:MAX_RESPONSE_OPS]
            if len(available) > MAX_RESPONSE_OPS:
                next_cursor = int(response_ops[-1]["serverSeq"])
            else:
                next_cursor = state.cursor

            positions = []
            for item in state.positions.values():
                if map_id and item.get("map_id") != map_id:
                    continue
                positions.append(dict(item))
            positions.sort(key=lambda p: p.get("updated_at", 0), reverse=True)

            memos = []
            for group in state.memos.values():
                if not group.get("items"):
                    continue
                memos.append({
                    "clientId": group.get("client_id"),
                    "playerId": group.get("player_id"),
                    "author": group.get("author"),
                    "nickname": group.get("nickname"),
                    "color": group.get("color"),
                    "items": [dict(item) for item in group.get("items", [])],
                    "updatedAt": int(group.get("updated_at", 0) * 1000),
                })
            memos.sort(key=lambda m: m.get("updatedAt", 0), reverse=True)
            players = []
            for info in state.clients.values():
                players.append({
                    "clientId": info.get("client_id"),
                    "playerId": info.get("player_id"),
                    "author": info.get("author"),
                    "nickname": info.get("nickname"),
                    "color": info.get("color"),
                    "tasks": list(info.get("tasks") or []),
                    "lastSeen": int(float(info.get("last_seen") or 0) * 1000),
                })
            players.sort(key=lambda p: p.get("lastSeen", 0), reverse=True)
            return {
                "ok": True,
                "raidId": raid_id,
                "cursor": next_cursor,
                "ops": response_ops,
                "positions": positions,
                "memos": memos,
                "players": players,
            }

    def health(self) -> dict:
        with self.lock:
            return {
                "ok": True,
                "name": "EFT Tactical Map Online Server",
                "version": VERSION,
                "serverTime": time.time(),
                "raids": len(self.raids),
                "ops": sum(len(r.ops) for r in self.raids.values()),
                "positions": sum(len(r.positions) for r in self.raids.values()),
                "clients": sum(len(r.clients) for r in self.raids.values()),
                "memos": sum(len(r.memos) for r in self.raids.values()),
            }

    def stats(self) -> dict:
        with self.lock:
            return {
                "ok": True,
                "raids": [
                    {
                        "raidId": r.raid_id,
                        "cursor": r.cursor,
                        "ops": len(r.ops),
                        "positions": len(r.positions),
                        "clients": len(r.clients),
                        "memos": len(r.memos),
                    }
                    for r in self.raids.values()
                ],
            }


STORE = SyncStore()


def lan_ipv4_addresses() -> list[str]:
    found: set[str] = set()
    primary = None
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(("8.8.8.8", 80))
            primary = probe.getsockname()[0]
            found.add(primary)
        finally:
            probe.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            found.add(info[4][0])
    except OSError:
        pass
    result = []
    for ip in found:
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            continue
        if addr.is_loopback or addr.is_link_local or addr.is_unspecified:
            continue
        if ip not in result:
            result.append(ip)
    result.sort(key=lambda x: (x != primary, tuple(int(part) for part in x.split("."))))
    return result


def pick_port(host: str, requested: int) -> int:
    for port in range(requested, requested + 25):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((host, port))
                return port
            except OSError:
                continue
    raise SystemExit(f"没有可用端口（{requested}-{requested + 24}）")


def _valid_ipv4(value: str):
    try:
        ip = ipaddress.ip_address(value.strip())
    except ValueError:
        return None
    if ip.version != 4 or ip.is_loopback or ip.is_link_local or ip.is_unspecified:
        return None
    return str(ip)


def detect_public_ip() -> str:
    """Find the cloud/public IPv4; Aliyun ECS metadata is tried first."""
    for metadata_path in ("eipv4", "public-ipv4"):
        try:
            request = urllib.request.Request(
                "http://100.100.100.200/latest/meta-data/" + metadata_path,
                headers={"User-Agent": "EFT-Tactical-Map-Server"})
            with urllib.request.urlopen(request, timeout=0.8) as response:
                value = response.read(128).decode("ascii", "ignore").strip()
            ip = _valid_ipv4(value)
            if ip:
                return ip
        except Exception:
            pass
    for service in ("https://api.ipify.org", "https://ifconfig.me/ip"):
        try:
            request = urllib.request.Request(
                service, headers={"User-Agent": "EFT-Tactical-Map-Server"})
            with urllib.request.urlopen(request, timeout=1.2) as response:
                value = response.read(128).decode("ascii", "ignore").strip()
            ip = _valid_ipv4(value)
            if ip:
                return ip
        except Exception:
            pass
    return ""


class Handler(BaseHTTPRequestHandler):
    server_version = "EFTOnlineServer/" + VERSION

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Max-Age", "86400")

    def _json(self, status: int, payload: dict):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html"):
            return self._json(200, STORE.health())
        if path == "/api/health":
            return self._json(200, STORE.health())
        if path == "/api/online/stats":
            return self._json(200, STORE.stats())
        return self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path not in ("/api/online/sync", "/api/online/leave"):
            return self._json(404, {"ok": False, "error": "not found"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            return self._json(400, {"ok": False, "error": "invalid body size"})
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return self._json(400, {"ok": False, "error": "invalid JSON"})
        if not isinstance(body, dict):
            return self._json(400, {"ok": False, "error": "JSON object required"})
        try:
            if path == "/api/online/leave":
                STORE.leave(
                    str(body.get("raidId") or "default")[:64],
                    str(body.get("clientId") or "")[:64],
                )
                return self._json(200, {"ok": True})
            return self._json(200, STORE.sync(body))
        except Exception as exc:
            return self._json(500, {"ok": False, "error": str(exc)})

    def log_message(self, fmt, *args):
        # Keep the console focused on the address and synchronization errors.
        if args and "200" not in str(args[1] if len(args) > 1 else ""):
            print("[http]", fmt % args)


def main():
    parser = argparse.ArgumentParser(description="EFT Tactical Map online server")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--public-ip", default="", help="手动指定公网 IP")
    args = parser.parse_args()

    port = pick_port(args.host, args.port)
    server = ThreadingHTTPServer((args.host, port), Handler)
    ips = lan_ipv4_addresses()
    public_ip = _valid_ipv4(args.public_ip) or detect_public_ip()

    print("=" * 68)
    print("  EFT // TACTICAL MAP   -   ONLINE SERVER")
    print("=" * 68)
    print(f"  版本       : {VERSION}")
    print(f"  监听       : {args.host}:{port}")
    print(f"  本机       : http://127.0.0.1:{port}")
    if public_ip:
        print(f"  公网地址   : http://{public_ip}:{port}")
    if ips:
        print("  局域网地址 :")
        for index, ip in enumerate(ips):
            mark = "（推荐）" if index == 0 else ""
            print(f"               http://{ip}:{port}{mark}")
        print()
        print("  局域网客户端填写上面任意一个局域网地址：")
        print("  公网/云服务器客户端填写“公网地址”。")
        print("  地图模式 -> 在线 -> 服务器地址 -> 连接")
    else:
        print("  未检测到局域网 IPv4，请运行 ipconfig 查找本机 IP")
    if not public_ip:
        print("  未自动检测到公网 IP；云服务器请使用控制台显示的公网/EIP 地址。")
    print()
    print("  同一战局代码的玩家会互相同步笔迹和位置。")
    print("  局域网访问需要防火墙放行 TCP 端口；云服务器还需安全组放行。")
    print("  公网部署没有账号鉴权，请使用 VPN/反向代理或仅开放可信 IP。")
    print("  关闭窗口或按 Ctrl+C 停止服务；数据保存在内存中。")
    print("=" * 68)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务已停止。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
