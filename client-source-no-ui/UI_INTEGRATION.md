# UI 重写集成规范

本文件记录原客户端 UI 层承担的功能、数据契约和交互规则。历次逻辑要求汇总见 [LOGIC_REQUIREMENTS.md](LOGIC_REQUIREMENTS.md)；原桌面 EXE 的安装/卸载/启动/关闭流程见 [EXE_LIFECYCLE.md](EXE_LIFECYCLE.md)。原 HTML/CSS/JS、WinForms 外壳和安装器已从本源码包移除；重写 UI 时按本文对照实现，后端 API 与数据保持不变。

技术栈不限。原 UI 是原生 JS + Canvas/SVG，但所有功能都可以通过本文中的 REST API、`/data/*` 静态数据和在线同步协议实现。

---

## 1. 运行时拓扑

```text
新 UI（本地/网页/桌面外壳）
        │  HTTP JSON + /data/* 静态资源
        ▼
app.py 本地 API（127.0.0.1:8765）── SQLite state/tactical.db
        │  只读 EFT 截图目录与 Logs
        ▼
EFT 游戏文件

新 UI ──HTTP──> server/online_server.py（可选，在线模式）
```

- 本地 API 默认地址：`http://127.0.0.1:8765`；端口可从 `/api/bootstrap` 或启动输出确认。
- 在线模式服务器由用户在 UI 中配置；协议见 `ONLINE_PROTOCOL.md`。
- 地图 SVG/任务 JSON 通过本地 API 的 `/data/*` 获取，不直接访问 tarkov.dev。

## 2. 启动与数据加载

建议启动顺序：

1. `GET /api/bootstrap`：地图、撤离点、拉闸点、地名、历史截图、日志状态、任务元信息。
2. `GET /api/tasks`：完整任务目录与当前日志识别出的 `activeTaskIds`。数据约 420 KB，本地加载一次即可。
3. 选地图：优先 `bootstrap.log.mapId`（自动换图开启时），否则本地保存的上次地图，否则第一张地图。
4. 每 1.2 秒 `GET /api/state`：轮询新截图、日志地图和 `log.activeTaskIds`。
5. 本地模式下每 3 秒 `GET /api/positions?map_id=...` 拉取其他玩家的共享位置。

### 2.1 `/api/bootstrap` 关键字段

```json
{
  "maps": [{ "id": "customs", "name": "海关", "code": "CUS", "width": 1062, "height": 535,
             "image": "data/images/customs.svg", "kind": "svg",
             "transform": [0.99, 693.1, -0.98, 302.0], "rotation": 180,
             "floors": [{ "name": "Ground Level", "nameCn": "地面层", "base": true,
                          "extents": [{ "height": [-10000, 10000] }] }] }],
  "extracts": { "customs": [{ "type": "extract", "name": "Crossroads", "nameCn": "十字路口",
                              "faction": "pmc", "x": -336.3, "z": -86.4, "y": 2.2,
                              "floor": "Ground Level", "requirements": [] }] },
  "switches": { "customs": [{ "id": "...", "nameCn": "ZB-013 电源开关", "x": 352.2, "z": -40.8,
                              "floor": "Ground Level", "extracts": [{ "name": "ZB-1013", "floor": "Underground" }] }] },
  "labels": { "customs": [{ "text": "Dorms", "x": 200, "z": 200 }] },
  "log": { "mapId": "customs", "activeTaskIds": ["..."], "questEvents": 93 },
  "history": [{ "name": "...png", "x": 1, "y": 2, "z": 3, "quat": [0,0,0,1], "floor": "Ground Level" }]
}
```

地图有两种渲染形态：

- `kind: "svg"`：`image` 是单张 SVG，楼层由 SVG 内部 `<g id="...">` 分组（配合 `floors[].art` / `floors[].base`）；
- `kind: "layers"`：`image` 是基础 SVG，楼层各自有 `floors[].image`，按楼层显示。

`floors[]` 可能包含 `extents`：每个条目有 `height: [lo, hi]`，部分还有 `bounds`（世界坐标矩形对）。用于根据角色 Y 坐标自动判断楼层。

### 2.2 设置与首次向导

- `GET /api/setup` / `POST /api/setup`：读取/保存 `screenshots_dir`、`logs_dir`，完成首次设置。
- `GET /api/settings` / `POST /api/settings`：设置页（目录、自动删除截图等）。
- `POST /api/pick-folder`：本机地址可调用原生文件夹选择器；新 UI 可以继续用。
- `GET /api/discover-paths`：扫描常见 EFT/Steam 安装位置。
- `GET /api/check-path?path=...`：检查目录截图数/日志数。
- `GET /api/cleanup`、`POST /api/cleanup/screenshots`、`POST /api/cleanup/logs`：清理预览与执行。

原 UI 在首次启动（`setupCompleted=false`）显示两步向导；新 UI 可以选择保留相同步骤或合并。

## 3. 地图视图

### 3.1 世界坐标 ↔ 地图像素

地图数据里的坐标是 EFT 世界坐标 `(x, z)`（`y` 为高度）；地图数据提供世界坐标到地图图片的变换：

```
px = sx * (x * cos(rotation) - z * sin(rotation)) + ox
py = sz * (x * sin(rotation) + z * cos(rotation)) + oz
```

反变换：

```
rx = (px - ox) / sx
rz = (py - oz) / sz
x  = rx * cos(rotation) + rz * sin(rotation)
z  = -rx * sin(rotation) + rz * cos(rotation)
```

屏幕坐标：

```
screenX = px * zoom + panX
screenY = py * zoom + panY
```

原 UI 的 `zoom` 初始为 `fit` 计算值；`fitMap` 使用 34px 边距将整张地图适配到视口。支持滚轮以鼠标位置为中心缩放、拖动平移、双击放大、`F` 适应窗口。

### 3.2 图层

- SVG 地图只需要显示当前 `art` 分组和 `base` 参考层；具体分组命名由 `maps.json` 的 `floors[].art` / `baseArt` 给出。
- `layers` 地图需要按当前楼层显示对应 `floors[].image`，基础底图始终显示。
- 撤离点、拉闸点、玩家位置、任务点/区域在**所有楼层**都显示；非当前楼层的元素应标注所属楼层或半透明显示。原 UI 对撤离点使用 `off-floor` 样式并显示楼层简称。

### 3.3 地图列表与顶栏

- 左侧地图列表：代码、中文名、该地图撤离点数、当前日志地图小绿点；支持搜索。
- 顶栏：当前地图名、英文/地图 ID、当前楼层、自动/手动状态。
- 地图状态开关：
  - 自动换图（新截图/日志地图变化时自动切换地图）；
  - 自动分层（按当前截图 Y 坐标匹配楼层）；
  - 撤离点（显示/隐藏）；
  - 地名（显示/隐藏）；
  - 任务点（显示/隐藏所有任务地点）；
  - 共享位置（本地用户位置是否共享到 API）。
- 支持 `1` 画笔、`2` 橡皮、`3` 拖动、`4` 矩形、`5` 椭圆、`6` 图钉、`F` 适应窗口、`Ctrl+Z` 撤销、`Esc` 关闭弹窗。

## 4. 撤离点、转移点与拉闸点

- 撤离点字段：`type`（`extract`/`transit`）、`name`、`nameCn`、`faction`（`pmc`/`scav`/`shared`）、`x/y/z`、`floor`、`requirements[]`。
- 撤离点颜色语义：PMC 绿、SCAV 橙、共享蓝、其他紫。
- 拉闸点：`switches[mapId][]`，带 `extracts` 关联；点击拉闸点高亮关联撤离点并画关联线，点击撤离点反向高亮所有关联拉闸点。
- 撤离点/拉闸点点击应定位到该点（`focusWorld`），并显示关联信息条；再次清除高亮。
- 右侧撤离点面板按到玩家当前位置的距离排序；当前楼层优先，其他楼层半透明并标明楼层。

## 5. 截图与日志

### 5.1 截图

- 文件名支持：
  - 完整：`YYYY-MM-DD[HH-MM]_x, y, z_qx, qy, qz, qw_fov.png`
  - 仅时间戳：`YYYY-MM-DD[HH-MM]...png`
- `/api/state` 的 `latest` 是最近解析结果；`seq` 变化表示新截图。
- 截图坐标应用在当前选中的地图上，不自动切换地图；自动换图只由日志地图变化驱动。
- 自动分层：按 `latest.y` 和地图 `floors[].extents` 判断；`autoFloor=false` 时保持当前楼层。
- 自动删除截图默认关闭；只有坐标解析成功、位置已应用到当前地图后才调用 `/api/screenshots/ack`。
- 历史记录面板点击可用旧截图坐标重新定位。

### 5.2 日志

- 只读扫描 `Logs/log_*/... application_*.log`：
  - 地图：`TRACE-NetworkGameCreate ... Location: <map>`；
  - 场景：`scene preset path:maps/<map>_preset.bundle`。
- 只读扫描 `push-notifications_*.log` 中的任务通知：
  - 文本：`quest started` / `quest completed` / `quest failed`；
  - 任务 ID：通知 `templateId` 的首个 24 位十六进制 ID；
  - `activeTaskIds` = 已开始且尚未完成/失败的任务，且只保留 `data/tasks.json` 中存在的 ID。
- 日志地图变化时，若“自动换图”开启，切换地图并归位；日志识别只读，不写游戏文件。

## 6. 玩家位置与颜色

- 玩家名称/颜色/共享位置字段：`playerId`、`nickname`、`color`、`x/y/z/heading`、`map_id`、`floor`。
- 本地模式：`POST /api/positions` 发布位置；`GET /api/positions?map_id=...` 拉取其他玩家；`DELETE /api/positions?player_id=...` 清除自己共享位置。
- 位置 TTL 默认 75 秒。
- **玩家颜色与画笔颜色独立**：修改画笔颜色不得改变玩家图标/任务图钉/备忘颜色；修改玩家颜色需要更新位置、备忘、任务标记、任务窗口配色，并同步到在线服务器。
- 自己的位置使用大箭头/脉冲圆环；其他玩家使用方向小箭头，颜色使用各自的玩家颜色。
- 新安装默认开启共享位置。

## 7. 战术绘图

- 工具：画笔 `stroke`、矩形 `rect`、椭圆 `ellipse`、图钉 `pin`、橡皮擦。
- 绘制类型：`stroke` 为点数组；`rect`/`ellipse` 为两点；`pin` 为单点。图钉为大头钉样式。
- 图形字段：`id`、`type`、`author`、`color`、`width`、`opacity`（0.1–1.0）、`map_id`、`floor`、`points`、`createdAt`。
- 画笔颜色与透明度独立：画笔颜色只影响新绘图，不影响玩家颜色；透明度只影响图形。
- 撤销、清空本层自己的笔迹；橡皮擦删除命中的图形。
- 通过 `/api/drawings/batch` 批量保存新增/删除；`/api/drawings/clear` 清空；`/api/drawings?map_id=&floor=` 加载当前地图+楼层。
- 切换地图/楼层加载对应图形；断开远程玩家时移除其远程图形。

## 8. 任务系统

### 8.1 数据

`data/tasks.json`：

```json
{
  "meta": { "gameVersion": "1.3.5+", "taskCount": 506, "localized": "zh-CN" },
  "tasks": {
    "id": {
      "id": "id", "name": "任务名", "slug": "...", "minLevel": 1,
      "mapId": "customs", "maps": ["customs"],
      "objectives": [
        { "id": "...", "type": "shoot", "desc": "需求描述", "count": 5,
          "optional": false,
          "places": [{ "mapId": "customs", "floor": "Ground Level",
                       "shape": "point|area", "center": [x, z],
                       "points": [[x, z]] }] }
      ]
    }
  }
}
```

- `count` 是**所需总数量**，不是已完成数量。任务卡片、任务提示、任务快速列表都应显示 `需要 N`。
- `places` 按地图/楼层给出；`shape=area` 用 `outline` 多边形，`point` 用精确点；任务可能只存在于部分地图。

### 8.2 地图任务标点

- **图钉样式**：参考“塑料大头钉”造型（圆帽、钉颈、下沿圆盘、金属针尖、高光/阴影），使用矢量绘制，**不要嵌入参考图片**。
- 精确任务点使用图钉；区域任务显示半透明填充 + 虚线边框，并在区域中心放一个图钉。
- 颜色使用该任务所属玩家的颜色；自己的任务使用自己的玩家颜色。
- 仅在拖动模式下可点击任务图钉/区域；点击后显示任务名称、所属玩家、地图和大致需求（含 `需要 N`）。
- 顶栏“任务点”开关控制全部任务地点；任务栏内每个玩家的点状开关控制该玩家任务地点是否显示。
- 任务标记在所有楼层显示；非当前楼层半透明。

### 8.3 任务栏

- 新 UI 应保留一个“任务 / TASKS”栏位。
- 本地模式：自动显示自己的待完成任务（列表可滚动，栏位限高，不要无限拉长）。
- 在线模式：显示同战局玩家列表，自己置顶；每个玩家显示名称、玩家颜色、任务数、**点状开关**。
- 点状开关：
  - 点亮 = 该玩家任务地点显示在地图上（点使用该玩家颜色发光）；
  - 点暗 = 隐藏该玩家任务地点；
  - 需要可切换自己与每个队友，状态持久化。
- 点击玩家名称/行打开该玩家的任务窗口。

### 8.4 任务窗口

- 显示玩家名称、任务数，任务卡片列出名称、等级、地图、目标需求与 `需要 N`。
- **当前地图优先**：当前地图相关任务排在最前（分组标题“当前地图 · 地图名”）；其他地图任务排后（标题“其他地图”），并使用更灰的文字。
- 切换地图时立即重排并更新分组、灰字和窗口标题中的地图名。
- 点击窗口外部自动关闭；点击“固定”后固定在应用顶层，再点取消固定，点击外部不再关闭。
- 玩家断连时自动关闭窗口，**包括已固定状态**。
- 窗口最大高度建议约 54vh，内部滚动。

### 8.5 玩家任务地点选择

- 在线模式下为每个玩家提供独立显示开关（见 8.3 的点状开关）。
- 玩家断连/切换模式后清理其选择状态；本地模式只保留自己的开关。
- 任务地点显示状态随地图切换、玩家列表变化实时刷新。

## 9. 在线模式

- 服务器地址、战局代码（raidId）、玩家 ID、昵称、颜色保存在 UI 本地。
- 每 2.5 秒 `POST /api/online/sync`，包含：
  - `clientId/playerId/author/nickname/color/raidId/mapId/floor/cursor`
  - `ops`（待发送绘图操作）、`position`、`memos`、`tasks`（待完成任务 ID 数组）
  - `resync` 表示重连全量同步。
- 响应：
  - `cursor`、`ops`、`positions`、`memos`、`players[]`；
  - `players[]` 包含自己与同战局全部在线玩家，字段 `clientId/playerId/author/nickname/color/tasks/lastSeen`。
- 服务端按 `raidId` 隔离；忽略重复 `opId`；断线 75 秒或显式 leave 后清理该玩家的图形、位置、备忘、任务列表。
- 重连后客户端重新上传本机全部图形、图钉、位置、备忘、任务；服务端先发 `purge` 再接收。
- 玩家断连后应关闭其任务窗口、移除其任务地点选择。
- 在线模式下的任务窗口、玩家列表和任务点颜色使用玩家自己的颜色，不依赖服务端颜色以外的数据。

## 10. 右侧栏位布局

原 UI 的右侧栏位：

- 地图模式（本地/在线 + 服务器配置）；
- 战局（在线模式）；
- 同图玩家 / 玩家任务（在线模式）；
- 任务；
- 实时定位；
- 战局备忘；
- 本层撤离点；
- 截图记录。

重写 UI 时需要保留的能力：

- **拖动栏位标题**调整上下顺序；
- **只有栏位底部边缘可以拉动调整高度**，顶部边框不得响应拖动（避免反向调整错误）；
- 最小高度必须保留标题 + 至少一项内容；
- 顺序和高度持久化到本地；新安装使用合理默认顺序；
- 栏位内容超出高度时内部滚动；
- 在线专属栏位在本地模式隐藏。

## 11. 在线玩家列表 / 备忘 / 位置

- 同图玩家/任务栏显示所有同战局玩家（自己置顶）；本地模式可只显示自己或隐藏。
- 位置：地图上显示队友位置与方向箭头；点击“定位”可居中到玩家位置。
- 备忘：本地模式仅自己可见；在线模式按玩家分组，只有本人可删除自己的备忘；每人最多 50 条。
- 玩家断连后，服务端清理其位置/备忘/图形；UI 同步移除。

## 12. 弹窗、设置与退出

原 UI 还包含以下行为，重写时可沿用或合并：

- 首次设置向导：截图目录、日志目录、自动检测、浏览按钮；
- 设置弹窗：修改目录、自动删除截图；清理截图/日志（需确认）；
- 关闭桌面窗口/退出时的选择弹窗：删除或保留本地标点、图形、备忘和共享位置；
- 快捷键与说明弹窗；
- 颜色选择：玩家颜色与画笔颜色分别设置，修改画笔不得改玩家颜色；
- 图片资源：原 UI 图标、SVG 地图内容、任务图钉均为矢量绘制；新 UI 可使用自己的图标但应保持语义。

## 13. 原 UI 本地持久化键（供迁移参考）

原前端使用 `localStorage` 存放用户偏好。新 UI 可沿用这些键名，便于升级用户保留设置：

```text
eft.penColor, eft.playerColor, eft.myColor, eft.penOpacity, eft.penWidth
eft.autoMap, eft.autoFloor, eft.showExtracts, eft.showLabels, eft.showTeam
eft.showTasks, eft.taskMarkerPlayers
eft.mapMode, eft.onlineServer, eft.onlineRaid, eft.onlineClientId
eft.author, eft.playerId, eft.nickname, eft.lastMap, eft.lastFloorByMap
eft.panelOrder, eft.panelHeights
eft.memos
```

旧键 `eft.myColor` 在缺少 `eft.playerColor` 时作为玩家颜色回退。

## 14. 新 UI 验收清单

- [ ] 15 张地图全部可加载，SVG 缩放平滑；
- [ ] 楼层切换与自动分层；
- [ ] 撤离点/转移点/拉闸点与关联高亮；
- [ ] 玩家位置、方向、共享位置 TTL；
- [ ] 画笔/矩形/椭圆/图钉/撤销/橡皮擦清空；
- [ ] 玩家颜色与画笔颜色完全独立；
- [ ] 任务数据 506 个、日志任务识别、总数量显示；
- [ ] 任务图钉为参考大头钉风格（矢量，不嵌入图片）；
- [ ] 任务栏本地/在线玩家列表、自己置顶、点状开关；
- [ ] 任务窗口当前地图优先、其他地图灰字、随地图实时更新；
- [ ] 任务窗口外部关闭/固定/断连关闭；
- [ ] 右侧栏位拖动排序、仅底边拉高、最小高度；
- [ ] 在线同步、断线清理、重连 resync；
- [ ] 首次设置、设置、清理与退出行为；
- [ ] `/` 不再提供 UI；新 UI 由独立入口承载。
