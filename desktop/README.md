# EFT 战术地图桌面版（方案 B）

这是现有网页的 Windows 桌面外壳：

```text
EFT-Tactical-Map.exe          C# WinForms
├─ WebView2 原生窗口
├─ 启动/关闭 runtime\python.exe app.py
├─ 系统托盘
└─ 单实例 Mutex
```

原有 `启动.bat` / `打开网页.bat` 版本保持不变，仍可继续使用。

## 成品

- `dist/EFT-Tactical-Map-Desktop-Setup-1.2.1.exe`
- `dist/EFT-Tactical-Map-Desktop-Portable-1.2.1.zip`

## 运行要求

- Windows 10/11 x64；
- Microsoft Edge WebView2 Runtime（Windows 11 通常自带，安装器会检测并提示）；
- .NET Framework 4.8（Windows 10/11 一般自带）。

## 数据位置

- 后端配置和 SQLite：程序目录（安装版为 `%LOCALAPPDATA%\Programs\EFT-Tactical-Map`）；
- 桌面外壳日志和 WebView2 缓存：`%LOCALAPPDATA%\EFT-Tactical-Map`；
- 如果 `%LOCALAPPDATA%` 不可写，自动回退到程序目录 `userdata\`。

## 行为

- 首次打开显示两步向导：截图目录、日志目录；
- 地图显示撤离拉闸点，点击拉闸点/撤离点会高亮关联目标并画出金色关联线；
- 战术绘图支持自由画笔、矩形、椭圆和图钉标点；
- 任务系统按日志识别待完成任务并显示任务点/区域；右侧任务栏本地显示自己的任务，在线显示同战局玩家并支持查看/固定任务窗口、当前地图任务优先/其他地图灰字显示、选择显示其任务地点；右侧栏位可拖动排序和调整高度；
- 右侧战局备忘区：本地模式只有自己可见，在线模式按玩家独立展示同战局备忘，只有本人能删除自己的条目；
- 统一使用深黑液态玻璃界面，旧版原版 UI 与切换按钮已移除；画笔/缩放区域更通透，画笔图标居中，`+`/`−` 连通、百分比分离；
- 点击玩家颜色圆点只打开「玩家颜色」色块弹窗，手动点击色块才打开全色盘；玩家颜色与画笔颜色独立，改画笔不会改玩家颜色；
- 全部地图使用 SVG 矢量底图，缩放无位图锯齿；实验室使用 eftarkov 三层 SVG，迷宫/破冰船也已矢量图层化；
- 所有地图的撤离点、转移点和地图中文标注已按 eftarkov.com 核对；灯塔为 2026 重做版 5 层底图；
- 新安装默认开启共享位置；截图定位不改变当前地图缩放；
- 玩家/队友位置以及所有楼层的画笔、图形、图钉会同时显示；自己位置使用所选颜色，其他玩家位置带方向小箭头；
- 在线玩家关闭页面/切回本地/切换战局会立即清理服务端数据，异常断线 75 秒后自动清理；
- 重连时自动把本机全部图形、图钉、位置和备忘重新上传；
- 关闭桌面窗口或从托盘退出时弹窗选择：退出并删除本地标点/图形/备忘/位置，或退出并保留；取消则最小化到托盘；
- 切换楼层时只显示当前层和底层参照，其它楼层隐藏；
- 路径输入框旁有文件夹图标按钮，使用 Windows 原生选择文件夹窗口；
- 双击 EXE 启动原生窗口，不需要浏览器；
- 关闭窗口默认隐藏到托盘，托盘菜单可退出；
- 主程序退出时通过父进程看门狗结束 Python 后端；
- 服务端口优先 8765，被占用时自动选择空闲端口；
- 局域网共享时仍可在 `config.json` 设置 `host=0.0.0.0`，其他设备用浏览器访问；
- 不会自动打开外部浏览器。

## 安装器临时目录问题

如果安装时提示：

```text
安装程序无法创建目录 "D:\...\Temp\is-XXXX.tmp"
错误 5: 拒绝访问
```

这是 Windows 的 `%TEMP%`/`%TMP%` 目录权限或安全软件拦截导致，安装器在解压自身时就会失败。

新版安装器已经内置启动器：

- 双击 `EFT-Tactical-Map-Desktop-Setup-1.2.1.exe` 即可；
- 启动器会优先使用 `%LOCALAPPDATA%\EFT-Tactical-Map\SetupTemp`；
- 若该目录不可写，会自动回退到安装包旁边的 `SetupTemp`；
- 安装结束后自动清理。

如果仍被安全软件拦截，请直接使用 `EFT-Tactical-Map-Desktop-Portable-1.2.1.zip`。



## 卸载选项

安装版卸载时会询问两次：

1. 是否清除应用缓存（WebView2 缓存、桌面日志、临时 userdata）；
2. 是否删除用户数据（笔迹/共享位置 SQLite、`config.json`）。

默认都选「否」，会保留缓存和地图数据。  
静默卸载可用参数：

```bat
unins000.exe /VERYSILENT /CLEARCACHE=1 /CLEARDATA=1
```

只清缓存：

```bat
unins000.exe /VERYSILENT /CLEARCACHE=1
```

## 重新构建

需要：

- Windows .NET Framework 4.8 编译器（系统自带 `csc.exe`）；
- `desktop/vendor/webview2`（已包含 WebView2 SDK）；
- Inno Setup 7（可选，仅用于生成安装包）。

```powershell
powershell -ExecutionPolicy Bypass -File desktop\build.ps1
```

## 说明

- 当前 EXE 未做代码签名，Windows SmartScreen 可能提示“未知发布者”；
- 正式对外发布前建议使用代码签名证书；
- Inno Setup 安装器默认按当前用户安装，不请求管理员权限；
- 安装器会检测 WebView2 Runtime，缺失时提示下载。
