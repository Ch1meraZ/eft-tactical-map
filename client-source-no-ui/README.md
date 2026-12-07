# EFT Tactical Map — 无 UI 客户端源码

本目录是塔科夫战术地图客户端的**无界面源码包**，用于重写 UI。

它保留了本地 API 核心、日志/截图监视、SQLite 存储、地图与任务数据、在线服务端、构建工具和接口文档；**移除了所有界面代码与界面资源**。

> 源版本：**1.2.1**（客户端） / **1.2**（在线服务端）  
> 该目录不要求能够直接显示界面；本地 API 可以独立运行。

## 1. 已移除的 UI 内容

以下内容都没有复制到本目录：

- `web/`：HTML、CSS、前端 JS、SVG 页面图标等 UI 代码；
- `desktop/`：C# WinForms 外壳、WebView2 启动器、Inno Setup 安装器；
- `installer/`：批处理安装器；
- `dist/`、`runtime/`、`docs/`：发布包、内置 Python 运行时、UI 预览图；
- 根目录的启动/卸载批处理和预览截图。

因此本目录中**没有 HTML/CSS/前端 JS/C#/安装脚本**。地图 SVG 属于地图内容数据，保留在 `data/images/`。

## 2. 已保留的功能与接口

- 本地 HTTP REST API（`app.py`）：
  - 地图、撤离点、拉闸点、地名、任务目录；
  - 截图目录/日志目录设置、路径检测、目录选择 API；
  - 截图文件解析、历史记录、自动删除截图；
  - 日志只读监视、地图/楼层识别、任务通知识别；
  - 共享位置、SQLite 绘图存储、在线玩家位置、清理接口；
  - 任务目录 `/api/tasks` 与日志识别的当前任务 ID；
  - 调试模拟 `/api/debug/simulate`。
- 在线同步服务端（`server/online_server.py`）：
  - 绘图操作、位置、备忘、玩家任务 ID、玩家列表；
  - 断线清理 / purge / resync；
  - 协议见 `ONLINE_PROTOCOL.md`。
- 数据：
  - 15 张地图及 SVG 底图（`data/`）；
  - 撤离点、过点、拉闸点、地名、楼层校准；
  - 1.3.5+ 任务目录（506 个任务，含中文名称、目标需求、所需数量、地图/楼层/点位/区域）。
- 工具：
  - `tools/build_data.py`、`tools/build_tasks.py`。
- 测试：
  - `tests/`（部分测试依赖本机截图/日志目录，换机器可能跳过或失败）。

### 保留但属于“界面辅助”的 API

`POST /api/pick-folder` 会调用 Windows 原生文件夹选择器，是为原 UI 保留的辅助接口。重写 UI 时可以继续调用它来选目录，也可以完全忽略并用新的 UI 实现。它没有渲染任何网页界面。

`--parent-pid` 参数也保留，用于旧桌面外壳退出时让本地服务自动退出；新外壳可以继续用，也可以不使用。

## 3. 不包含的界面行为（需要新 UI 重写）

以下行为原实现位于已移除的 `web/`、`desktop/` 中，重写时需要按 `UI_INTEGRATION.md` 重新实现：

- 地图平移/缩放/适应窗口、SVG 图层切换、撤离点/拉闸点高亮关联线；
- 画笔、矩形、椭圆、图钉、橡皮擦、撤销；
- 任务图钉/任务区域、任务栏、任务窗口、玩家任务点开关；
- 在线玩家列表、共享位置、备忘；
- 右侧栏位拖动排序、底边高度调整、最小高度；
- 首次设置向导、设置弹窗、清理确认、退出清理选择；
- 桌面托盘、窗口外壳、WebView2 承载。

`UI_INTEGRATION.md` 记录了这些功能的行为、数据契约和交互规则，供重写 UI 时对照。

## 4. 运行本地 API

只需要 Python 3.10+ 标准库；不需要安装第三方库即可启动 API。

```powershell
cd client-source-no-ui
python app.py --host 127.0.0.1 --port 8765
```

启动后可访问：

```text
http://127.0.0.1:8765/api/bootstrap
http://127.0.0.1:8765/api/tasks
http://127.0.0.1:8765/api/maps
http://127.0.0.1:8765/api/state
http://127.0.0.1:8765/data/maps.json
http://127.0.0.1:8765/data/images/customs.svg
```

说明：

- `/` 与 `/static/*` 已移除，因此访问根路径会返回 404；这是预期行为。
- `/api/*` 是完整接口；`/data/*` 用于提供地图 SVG、任务数据和地名等静态数据。
- 默认截图/日志目录来自 `config.example.json`；实际运行时会读取同目录 `config.json`（不存在时使用内置默认值），也可以设置环境变量 `EFT_SCREENSHOTS_DIR` / `EFT_LOGS_DIR`。
- 首次启动会在本目录创建 `state/tactical.db`（SQLite）。
- 启动 API 不需要前端，也不会打开浏览器。

运行在线服务端：

```powershell
cd client-source-no-ui/server
python online_server.py --host 0.0.0.0 --port 9000
```

协议说明见 `ONLINE_PROTOCOL.md` 与 `server/README.md`。

> 原服务端 README 中提到的 `启动服务器.bat` 和内置 `runtime/` 属于发布包装，不在本源码包中；这里直接用 Python 运行 `online_server.py`。

## 5. 目录结构

```text
client-source-no-ui/
├─ app.py                  本地 API 核心（已移除网页/静态 UI 路由）
├─ config.example.json     配置示例
├─ VERSION                 客户端源版本 1.2.1
├─ API.md                  本地 REST API 文档
├─ ONLINE_PROTOCOL.md      在线同步协议
├─ UI_INTEGRATION.md       UI 重写所需的功能/交互规范
├─ LOGIC_REQUIREMENTS.md   历次逻辑需求汇总（不含 UI 风格）
├─ EXE_LIFECYCLE.md        EXE 安装/卸载/启动/关闭逻辑
├─ README.md               本文件
├─ data/                   地图、任务、撤离点、拉闸点、SVG 地图内容
├─ server/                 在线同步服务端与协议
├─ tools/                  地图/任务数据构建脚本
└─ tests/                  离线测试
```

## 6. 数据来源

- 地图底图：tarkov.dev / the-hideout 社区 SVG 地图（CC BY-NC-SA 4.0）；
- 撤离点、转移点、拉闸点、地名：按 eftarkov.com 核对；
- 任务目录：tarkov.dev 任务数据（游戏数据 1.3.5+），中文名称与目标需求离线保存于 `data/tasks.json`；
- 任务当前状态来自 EFT `push-notifications` 日志中的任务开始/完成/失败通知。

完整的逻辑需求、版本要求和已知边界见 [LOGIC_REQUIREMENTS.md](LOGIC_REQUIREMENTS.md)；桌面 EXE 的安装/卸载/启动/关闭流程见 [EXE_LIFECYCLE.md](EXE_LIFECYCLE.md)。

## 7. 版本

- 客户端源：**1.2.1**
- 在线服务端：**1.2**
