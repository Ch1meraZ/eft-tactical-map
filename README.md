# EFT Tactical Map

Windows 10 / 11 x64 · **客户端 1.3.3** · **Server 1.2**

逃离塔科夫地图与截图定位、任务追踪及多人协作工具。采用深色液态玻璃界面；只读取指定的游戏日志与截图文件名，不读写游戏内存、不注入进程、不修改游戏数据。仅用于正常游戏和非商业用途，请遵守游戏规则。

## 下载

| 类别 | 版本 | 下载 |
|---|---|---|
| 最新正式版 | 1.3.3 | [安装版与便携版](https://github.com/Ch1meraZ/eft-tactical-map/releases/tag/v1.3.3) |
| 最新 Beta | 1.3.2-beta6 | [安装版与便携版](https://github.com/Ch1meraZ/eft-tactical-map/releases/tag/v1.3.2-beta6) |
| 服务端 | 1.2 | [独立服务端 ZIP](https://github.com/Ch1meraZ/eft-tactical-map/releases/tag/server-v1.2) |

[全部发布文件](https://github.com/Ch1meraZ/eft-tactical-map/releases) · [版本历史](GPT-RELEASES.md) · [公开下载站](https://eft-tactical-map-downloads.totalbadge32.chatgpt.site/)

1.3.3 发布文件与 1.3.2-beta6 内容相同，仅外部发布文件名不同，内部版本号保持不变。

## 最新版界面

![1.3.3 海关地图](docs/latest-customs.png)

![1.3.3 实验室地图](docs/latest-lab.png)

截图基于 1.3.3 原始便携包的实际界面，以本地示例数据展示。

## 功能概览

- 多张地图及楼层切换，自动换图、自动分层与截图定位。
- 撤离点、转移点、开关与条件说明；当前地图及通用任务高亮。
- 自定义玩家和画笔颜色、透明度，标点、绘图、橡皮擦、战局备忘。
- 本地及在线模式，支持多人任务、位置与标记协作。
- 支持独立地图浮窗、缩放、跟随、置顶及窗口形状设置。

## 安装与启动

- **安装版**：运行 Setup EXE，选择安装位置及快捷方式。升级前关闭旧客户端，备份 profile。
- **便携版**：完整解压至可写目录，双击 `EFT Tactical Map.exe`，不要从 ZIP 内直接启动。所需 Python 运行库随包提供。
- 原生窗口需要 .NET Framework 4.6.2+ 与 WebView2 Runtime。原生窗口无法启动时可使用包中的 `Start-Edge.bat`。
- 用户配置、日志和截图目录按软件界面设置。文件清理会删除符合条件的文件，请确认范围。

## Server 1.2

服务端版本独立于客户端。下载服务端 ZIP 后完整解压，按照包内说明运行启动脚本；客户端切换在线模式并填写服务端地址、战局 ID。服务端同步玩家名称及颜色、位置、绘图标记、任务 ID、战局备忘等；单玩家任务 ID 上限 120，重启会清除内存中的战局数据。不要直接将无访问控制的服务暴露到公网。

源码与协议：[gpt-server/](gpt-server/)。

## 源码与版本历史

- [gpt-client/](gpt-client/)：最新 GPT 重制版可读源文件及地图素材，由对应原始便携发布包恢复，完整可执行包在 Releases。
- [gpt-server/](gpt-server/)：独立服务端恢复源码。
- 2026-11-29 至 2026-12-07 的原有提交、Git 标签、Release 及旧版源码原样保留；根目录的旧版实现是原始历史，不是新版启动入口。
- GPT 后续版本按时间顺序追加在 [GPT 版本历史](GPT-RELEASES.md)。已知问题版本只保存记录，不公开下载包。
- 旧版本通过原有标签访问，当前 README 只展示最新版界面。

## 许可

地图 SVG 使用 [the-hideout/tarkov-dev-svg-maps](https://github.com/the-hideout/tarkov-dev-svg-maps) 的 CC BY-NC-SA 4.0 素材，保留原作者署名及 [许可](gpt-client/assets/SVG-LICENSE.md)、[使用说明](gpt-client/assets/SVG-README.md)。不得商业使用，不得用于作弊、游戏内雷达或 ESP、修改作弊客户端、自动化脚本等违反原素材使用条件的用途。其他组件遵守各自许可；本项目非 Battlestate Games 官方产品。
