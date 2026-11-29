# EFT // TACTICAL MAP — REST API v1

本地服务默认地址：`http://127.0.0.1:8765`。所有接口返回 JSON，带 CORS 头，供未来网站、Discord Bot 或第二台设备接入。

> 当前 API 为本地/局域网设计，**没有账号与鉴权**。若要暴露到公网，请在 Nginx/Caddy 反向代理层增加登录、HTTPS 和速率限制。

---

## 概念与数据绑定

| 字段 | 说明 |
| --- | --- |
| `map_id` / `mapId` | 地图 ID，例如 `customs`, `woods`, `streets-of-tarkov` |
| `floor` | 楼层 name，必须使用该地图 `floors[].name` 的精确值，例如 `Ground Level`, `2nd Floor`, `Underground`, `Technical` |
| `player_id` | 玩家稳定 ID（网站登录后可用账号 ID）；一人只保留一个当前位置 |
| `author` | 笔迹作者 ID；默认前端使用本机随机 ID |
| 世界坐标 | `x` 东西、`y` 高度、`z` 南北；与截图文件名一致 |

地图与楼层列表来自 `GET /api/maps`（或 `GET /api/bootstrap` 的 `maps`）。位置的 `map_id + floor` 和笔迹的 `map_id + floor` 都是绑定键。

位置默认 75 秒过期；过期后 `GET /api/positions` 不再返回，服务端会顺带清理。

---

## 1. 启动数据

### `GET /api/bootstrap`

首屏一次性获取地图配置、撤离点、服务状态、日志地图和最近截图。

```json
{
  "ok": true,
  "version": { "markersSnapshot": "..." },
  "maps": [
    { "id": "customs", "name": "海关", "nameEn": "Customs", "code": "CUS",
      "width": 1062.48, "height": 535.17,
      "transform": [0.9929, 693.09, -0.9837, 302.01],
      "rotation": 180,
      "floors": [{ "name": "Ground Level", "nameCn": "地面层", "base": true, "art": "Ground_Level" }],
      "extractCount": 26,
      "image": "data/images/customs.svg" }
  ],
  "extracts": { "customs": [{ "type": "extract", "name": "Crossroads", "nameCn": "十字路口", "faction": "pmc",
                              "x": -336.33, "y": 2.19, "z": -86.39, "floor": "Ground Level" }] },
  "labels": { "customs": [{ "text": "Dorms", "x": 200, "z": 200 }] },
  "log": { "available": true, "mapId": "customs", "mapName": "海关", "at": "2026-11-29 21:00:00" },
  "watcher": { "seq": 3, "count": 699, "error": "" },
  "history": [ { "name": "...png", "mapId": "woods", "floor": "Ground Level", "x": 404.47, "y": -1.43, "z": -65.7 } ]
}
```

### `GET /api/state`

轻量轮询（前端每 1.2 秒）。`seq` 变化表示有新截图；`latest` 是解析后的最新截图。

```json
{ "ok": true, "seq": 3, "latest": { "mapId": "woods", "floor": "Ground Level", "x": 404.47, "y": -1.43, "z": -65.7, "rotation": 332.1 },
  "log": { "mapId": "woods" }, "watcher": { "count": 699 }, "serverTime": 1795958000.1 }
```

### `GET /api/maps`

返回 `{ ok, maps, extracts, labels, version }`。

### `GET /api/health`

```json
{ "ok": true, "service": "tarkov-tactical-map", "uptime": 12.3, "maps": 15 }
```

### `POST /api/rescan-logs`

重新扫描只读日志，立即返回最新日志地图。

---

## 2. 共享位置（多人）

### `GET /api/positions?map_id=customs&floor=2nd%20Floor`

返回未过期的位置。省略 `floor` 返回该地图所有楼层。

```json
{
  "ok": true,
  "positions": [
    { "id": "b5629f3750ba3311", "map_id": "customs", "floor": "2nd Floor",
      "player_id": "account-42", "nickname": "KESTREL", "color": "#55e0ff",
      "x": 260.0, "y": 4.0, "z": 110.0, "heading": 45.0,
      "created_at": 1795957426983, "updated_at": 1795957426983,
      "expires_at": 1795957501983, "source": "web" }
  ]
}
```

### `POST /api/positions`

上报/更新自己的位置。同一 `player_id` 的旧位置会被替换（一人只保留一个位置）。

```json
{
  "mapId": "customs",
  "floor": "2nd Floor",
  "playerId": "account-42",
  "nickname": "KESTREL",
  "color": "#55e0ff",
  "x": 260.0, "y": 4.0, "z": 110.0,
  "heading": 45.0,
  "ttl": 75
}
```

响应：`{ "ok": true, "id": "...", "expiresAt": 1795957501983 }`

`ttl` 可选，15–600 秒，默认 75 秒。`heading` 为地图屏幕坐标系角度（0° 向上，顺时针），网站也可以不传。

### `DELETE /api/positions/{id}`

按位置记录 ID 删除（“手动消除”）。

### `DELETE /api/positions?player_id=account-42`

清除该玩家所有位置。前端「清除我的共享位置」调用此接口。

---

## 3. 战术笔迹

笔迹坐标使用**地图图片像素坐标** `(px, py)`，不是屏幕坐标，因此换分辨率、缩放、换设备后都能正确对齐。每条笔迹形如：

```json
{ "id": "uuid", "author": "ink-xxx", "color": "#ffb347", "width": 3,
  "points": [[594.72, 280.49], [613.16, 287.87]], "createdAt": 1795957210671 }
```

### `GET /api/drawings?map_id=customs&floor=2nd%20Floor`

```json
{ "ok": true, "drawings": [ { "id": "...", "map_id": "customs", "floor": "2nd Floor",
  "author": "ink-xxx", "color": "#ffb347", "width": 3.0, "points": [[594.72, 280.49]] } ] }
```

### `POST /api/drawings/batch`

批量新增/更新笔迹并删除指定 ID：

```json
{
  "mapId": "customs",
  "floor": "2nd Floor",
  "author": "ink-xxx",
  "strokes": [ { "id": "uuid", "color": "#ffb347", "width": 3, "points": [[594.7, 280.5], [613.2, 287.9]] } ],
  "deletedIds": ["old-stroke-id"]
}
```

### `POST /api/drawings/clear`

清空某地图/某层的笔迹：

```json
{ "mapId": "customs", "floor": "2nd Floor", "author": "ink-xxx" }
```

传 `author` 只清自己的；省略 `author` 清空该层所有笔迹（管理用途）。

### `DELETE /api/drawings?id=...`

软删除一条笔迹。

---

## 4. 给未来网站的接入建议

1. 网站登录后为每个用户生成稳定 `player_id`。
2. 进入某张地图时：`GET /api/positions?map_id=...` 每 3–5 秒轮询；`GET /api/drawings?map_id=...&floor=...` 加载战术笔迹。
3. 用户定位/上传截图后：`POST /api/positions`，`ttl` 可设 60–120 秒；关闭定位或离开时 `DELETE /api/positions?player_id=...`。
4. 画笔保存：`POST /api/drawings/batch`；橡皮/撤销把被删 ID 放在 `deletedIds`。
5. 网页端可以把当前位置转换为图片像素：
   `rx = x*cos(rot) - z*sin(rot)`，`rz = x*sin(rot) + z*cos(rot)`，
   `px = transform[0]*rx + transform[1]`，`py = transform[2]*rz + transform[3]`；
   或直接使用本项目前端 `worldToPixel()`。
6. 公网部署：反向代理加 HTTPS 与登录；可在代理层校验 `X-Client-Id`/Cookie；如需多实例，把 SQLite 换成 PostgreSQL 并加房间/战局维度。

CORS 已允许 `GET, POST, DELETE, OPTIONS` 与 `Content-Type, X-Client-Id`。当前服务默认只监听 `127.0.0.1`，局域网使用：

```powershell
python app.py --host 0.0.0.0
```
