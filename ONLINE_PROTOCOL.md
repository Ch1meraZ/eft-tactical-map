# 在线模式客户端协议

客户端和服务端都使用以下 HTTP 协议。仓库中的 `server/online_server.py` 已实现该协议；`EFT-Tactical-Map-Server.zip` 是可直接运行的 Windows 服务端包。

客户端入口见 [README.md](README.md)，本地/离线 API 见 [API.md](API.md)。

## 基础

- 用户在客户端填写服务器根地址，例如：
  ```text
  http://192.168.1.20:8765
  ```
- 客户端自动补 `http://` 并去掉末尾 `/`。
- 服务端需要允许 CORS：
  - `Access-Control-Allow-Origin: *`，或允许客户端来源；
  - `Access-Control-Allow-Headers: Content-Type`；
  - `Access-Control-Allow-Methods: GET,POST,OPTIONS`。
- 在线模式只替代“共享数据”的来源，本地截图、日志、地图、SQLite 仍由本机服务提供。

## 连接检测

```http
GET /api/health
```

返回至少：

```json
{ "ok": true }
```

客户端启动时检测一次；运行中通过同步请求持续检测。

## 同步

```http
POST /api/online/sync
Content-Type: application/json
```

请求：

```json
{
  "clientId": "web-xxxxxxxx",
  "playerId": "op-xxxxxxxx",
  "author": "ink-xxxxxxxx",
  "nickname": "玩家",
  "color": "#ffb347",
  "raidId": "team-raid-001",
  "mapId": "customs",
  "floor": "2nd Floor",
  "cursor": 42,
  "resync": false,
  "ops": [
    {
      "opId": "web-xxx-...",
      "clientId": "web-xxx",
      "author": "ink-xxx",
      "type": "stroke",
      "mapId": "customs",
      "floor": "2nd Floor",
      "stroke": {
        "id": "uuid",
        "type": "stroke",
        "color": "#ffb347",
        "width": 3,
        "opacity": 1.0,
        "points": [[x, y]],
        "createdAt": 1796000000000
      },
      "ts": 1796000000000
    }
  ],
  "position": {
    "map_id": "customs",
    "floor": "2nd Floor",
    "x": 260.0,
    "y": 2.0,
    "z": 110.0,
    "heading": 45.0
  },
  "memos": [
    { "id": "memo-uuid", "text": "需要检查 3 号宿舍", "createdAt": 1796000000000 }
  ],
  "tasks": ["626bdcc3a371ee3a7a3514c5"]
}
```

响应：

```json
{
  "ok": true,
  "cursor": 57,
  "raidId": "team-raid-001",
  "ops": [
    {
      "opId": "server-op-1",
      "clientId": "other-client",
      "author": "other-author",
      "type": "stroke",
      "mapId": "customs",
      "floor": "2nd Floor",
      "stroke": {
        "id": "stroke-uuid",
        "author": "other-author",
        "color": "#55e0ff",
        "width": 4,
        "points": [[x, y]]
      },
      "ts": 1796000000000
    }
  ],
  "positions": [
    {
      "map_id": "customs",
      "floor": "2nd Floor",
      "player_id": "other-player",
      "nickname": "队友",
      "color": "#55e0ff",
      "x": 230.0,
      "y": 2.0,
      "z": 100.0,
      "heading": 20.0
    }
  ],
  "memos": [
    {
      "clientId": "other-client",
      "playerId": "other-player",
      "author": "other-author",
      "nickname": "队友",
      "color": "#55e0ff",
      "items": [
        { "id": "memo-uuid", "text": "需要检查 3 号宿舍", "createdAt": 1796000000000 }
      ],
      "updatedAt": 1796000000000
    }
  ],
  "players": [
    {
      "clientId": "other-client",
      "playerId": "other-player",
      "author": "other-author",
      "nickname": "队友",
      "color": "#55e0ff",
      "tasks": ["626bdcc3a371ee3a7a3514c5"],
      "lastSeen": 1796000000000
    }
  ]
}
```

约定：

- `cursor` 是**战局内**单调递增的操作游标；
- 服务端只返回该 `raidId` 中 `cursor` 之后的操作；
- 服务端按 `raidId` 隔离操作和位置；
- 客户端每 2.5 秒同步一次；
- 失败后每 3 秒重试，并在界面显示红色连接异常条，恢复后自动消失；
- 服务端应忽略重复 `opId`；
- `memos` 是当前客户端自己的备忘列表；服务端按客户端覆盖保存，只在响应中返回同战局所有玩家的备忘；
- `tasks` 是当前客户端识别出的待完成任务 ID 列表（最多 120 个）；服务端按客户端保存，并在 `players[]` 中返回给同战局客户端；任务详情由每个客户端从本地任务目录读取；
- `players[]` 返回当前战局全部在线客户端，包括自己；每个玩家带有 `tasks`、颜色和昵称，客户端据此生成玩家任务列表并在玩家断连时关闭其任务窗口；
- 玩家断开后其 `tasks` 随客户端一起从 `players[]` 消失；
- `resync: true` 表示这是重连后的全量同步：服务端先清除该玩家旧的操作并生成 `purge`，再接收 `ops` 中的当前本地数据；客户端重连后会自动发送本机全部图形、图钉、位置和备忘；
- 玩家断开后（显式离开立即，异常掉线最长 75 秒），服务端应删除该玩家的笔迹、图钉、位置、备忘和任务分享，并向其他客户端广播 `purge` 操作。

## 显式离开

```http
POST /api/online/leave
Content-Type: text/plain
```

```json
{ "raidId": "team-raid-001", "clientId": "web-xxxxxxxx" }
```

客户端关闭页面、切回本地模式、切换战局或更换服务器地址时发送。服务端立即删除该客户端在对应战局的数据，并生成 `purge` 操作。

## 掉线清理

服务端为每个 `clientId` 记录 `last_seen`。超过 75 秒没有同步，视为掉线：

1. 删除该客户端的全部图形、图钉和笔迹操作；
2. 删除位置；
3. 删除该玩家备忘；
4. 追加一条 `purge` 操作，让其他客户端同步删除。

`purge` 操作示例：

```json
{
  "opId": "purge-web-xxx-...",
  "clientId": "web-xxx",
  "author": "ink-xxx",
  "playerId": "op-xxx",
  "type": "purge",
  "reason": "timeout",
  "serverSeq": 58,
  "ts": 1796000000000
}
```

其他客户端收到后按 `author`/`playerId`/`clientId` 删除对应图形、图钉、位置和备忘。

## 操作类型

### 画笔 / 图形 / 图钉

```json
{
  "type": "stroke",
  "mapId": "customs",
  "floor": "2nd Floor",
  "stroke": {
    "id": "uuid",
    "type": "stroke",
    "color": "#ffb347",
    "width": 3,
    "opacity": 1.0,
    "points": [[x, y]]
  }
}
```

`stroke.type` 支持：

- `stroke`：自由画笔，points 为多点路径；
- `rect`：矩形，points 为两个对角点；
- `ellipse`：椭圆，points 为外接矩形的两个对角点；
- `pin`：图钉标点，points 为一个点。

`stroke.opacity` 为 0.1–1.0 的透明度。服务端只负责原样存储和转发 `stroke` 对象，不需要理解图形类型。

位置响应按地图返回该战局内所有楼层的位置；客户端会同时在所有楼层显示。

### 橡皮 / 撤销删除

```json
{
  "type": "erase",
  "mapId": "customs",
  "floor": "2nd Floor",
  "deletedIds": ["uuid1", "uuid2"]
}
```

### 清空自己的笔迹

```json
{
  "type": "clear",
  "mapId": "customs",
  "floor": "2nd Floor",
  "author": "ink-xxx"
}
```

## 位置

同步请求的 `position` 可以为 `null`。服务端应：

- 以 `playerId` 为键更新该玩家位置；
- 按 `raidId + mapId + floor` 隔离；
- 设置 TTL（建议 75 秒）；
- 在 `positions` 中返回同一战局、地图、楼层的其他玩家位置。

## 连接状态客户端行为

- 启动且模式为在线、已有地址：检测一次 `/api/health`；
- 失败：弹窗一次，提供：
  - 切回本地；
  - 保持地址重试；
  - 输入新地址。
- 保持地址：显示红色异常条并每 3 秒重试；
- 连接恢复：异常条消失，继续同步；
- 切换战局：清空游标、远端笔迹缓存、玩家列表，重新从新战局同步。

## 尚未实现

服务端实现位于 `server/online_server.py`，支持内存状态、战局隔离、玩家掉线清理、位置/备忘/笔迹同步。服务端重启后内存数据清空。
