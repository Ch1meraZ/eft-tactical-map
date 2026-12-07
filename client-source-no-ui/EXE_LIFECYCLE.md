# EXE 安装 / 卸载 / 启动 / 关闭逻辑（文本说明）

本文描述桌面版 `EFT-Tactical-Map-Desktop-Setup-1.2.1.exe`、`EFT-Tactical-Map.exe`、卸载器 `unins000.exe` 的完整生命周期逻辑。内容来自 `desktop/src/`、`desktop/installer/setup.iss` 和 `desktop/build.ps1`。

> 适用版本：客户端 1.2.1。桌面版只在 Windows 10/11 x64 上运行。
> 文末附原批处理安装版（非 EXE）的简版流程，便于区分。

---

## 1. 涉及的程序与文件

| 对象 | 文件名/位置 | 作用 |
| --- | --- | --- |
| 安装器入口 | `EFT-Tactical-Map-Desktop-Setup-1.2.1.exe` | 外层 SetupLauncher，内嵌 Inno Setup 载荷 |
| 实际安装器载荷 | 临时解出的 `EFT-Tactical-Map-Desktop-Setup-Payload.exe` | Inno Setup 安装/卸载注册 |
| 主程序 | `{app}\EFT-Tactical-Map.exe` | 桌面窗口 + WebView2 + 托盘 + 后端管理 |
| 后端 | `{app}\app.py` + `{app}\runtime\python.exe` | 本地 HTTP API、日志/截图监视、SQLite |
| 卸载器 | `{app}\unins000.exe` | Inno Setup 卸载程序 |
| 安装目录 | 默认 `%LOCALAPPDATA%\Programs\EFT-Tactical-Map` | 程序、数据、配置、状态 |
| 外壳数据 | 默认 `%LOCALAPPDATA%\EFT-Tactical-Map` | WebView2 缓存、外壳日志、安装临时目录 |
| 配置 | `{app}\config.json` | 截图/日志路径、端口、位置 TTL 等 |
| 用户数据库 | `{app}\state\tactical.db` | 画笔/图形、共享位置等 |
| 外壳日志 | `%LOCALAPPDATA%\EFT-Tactical-Map\logs\desktop.log` | 外壳启动、后端输出、错误 |
| 外壳错误日志 | `%TEMP%\eft-tactical-map-desktop-error.log` | 未处理异常/崩溃 |
| WebView2 数据 | `%LOCALAPPDATA%\EFT-Tactical-Map\WebView2` | 页面 localStorage（含 `eft.memos` 等）与缓存 |

---

## 2. 安装逻辑（Setup EXE）

### 2.1 第一层：SetupLauncher 外层

双击 `EFT-Tactical-Map-Desktop-Setup-1.2.1.exe` 时，先运行外层启动器（C# WinForms，`SetupLauncher.cs`），它本身不执行安装注册，只负责在受限 `%TEMP%` 环境下把内嵌的 Inno 载荷解出来并启动：

1. 计算临时目录：
   - 首选 `%LOCALAPPDATA%\EFT-Tactical-Map\SetupTemp`；
   - 若不可创建/不可写，回退到安装包所在目录下的 `SetupTemp`。
2. 从自身资源 `SetupPayload` 读取内嵌安装器，写出：
   - `SetupTemp\EFT-Tactical-Map-Desktop-Setup-Payload.exe`。
3. 启动该载荷：
   - `UseShellExecute=false`；
   - 工作目录为 `SetupTemp`；
   - 把外层收到的所有命令行参数原样转发；
   - 把子进程的 `TEMP`、`TMP` 都指向 `SetupTemp`（绕过系统 TEMP 权限/安全软件拦截）。
4. 等待载荷退出，取得退出码：
   - 退出码为 0：正常结束；
   - 非 0：弹出“安装器退出，代码 X”，并提示改用便携包；
   - 启动失败：弹出“无法启动安装器”，返回 1。
5. `finally` 清理：
   - 删除临时载荷 exe；
   - 如果 `SetupTemp` 目录已为空，则删除目录；不强制删除非空目录。

外层只是转发参数和退出码，真正的安装页面、文件复制、注册表/卸载项、快捷方式都由 Inno Setup 完成。

### 2.2 第二层：Inno Setup 安装

Inno 配置（`setup.iss`）：

- `AppId={{7E2F5C2B-6D8A-4D0B-91AF-2F1C8A7D4B31}}`；
- 显示名：`EFT 战术地图`；
- 版本：`1.2.1`；
- 默认目录：`{localappdata}\Programs\EFT-Tactical-Map`；
- 默认开始菜单组：`EFT 战术地图`（`DisableProgramGroupPage=yes`，不显示程序组选择页）；
- `PrivilegesRequired=lowest`：默认按当前用户安装，不要求管理员；
- `PrivilegesRequiredOverridesAllowed=dialog`：允许向导中请求提权（用户可改选为所有用户）；
- `ArchitecturesAllowed=x64compatible`；`ArchitecturesInstallIn64BitMode=x64compatible`；
- 中文（简体）安装界面；
- `CloseApplications=yes`、`RestartApplications=no`：安装前会尝试关闭占用程序，安装后不自动重启旧程序；
- `AppMutex=EFT_Tactical_Map_Desktop`：与主程序单实例互斥名协同，检测正在运行的实例。

安装向导流程：

1. 欢迎/许可/目录等 Inno 标准页面；不单独询问截图/日志路径，这两项由首次启动的网页向导设置。
2. `InitializeSetup` 检查 WebView2 Runtime：
   - 依次查询：
     - `HKLM32\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}\pv`
     - `HKLM64\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}\pv`
     - `HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}\pv`
   - 未检测到：弹确认框，提示先安装 WebView2（附微软下载链接），用户可选“是”继续安装或“否”取消。
3. 复制文件：
   - `desktop\build\app\*` 复制到 `{app}`，排除 `config.json`；
   - 单独复制 `config.json` 到 `{app}`，`onlyifdoesntexist` + `uninsneveruninstall`：
     - 仅当目标不存在时写入模板；
     - 卸载时默认不按“普通安装文件”删除（保留用户配置）；
     - 模板来自 `desktop/config.install.json`：空截图/日志目录、`host=127.0.0.1`、`port=8765`、`setup_completed=false`。
   - 更新/覆盖安装时不会覆盖已有 `config.json`。
4. 可选任务：
   - `desktopicon`：创建桌面快捷方式（`checkedonce`，默认勾选）。
5. 创建快捷方式：
   - 开始菜单：`EFT 战术地图` → `{app}\EFT-Tactical-Map.exe`；
   - 桌面（若勾选）：`EFT 战术地图` → 主程序。
   - 桌面 EXE 安装器**不创建**“卸载 EFT 战术地图”快捷方式；卸载通过 Windows“设置 → 应用”或 `unins000.exe`。
6. 安装结束页可勾选“启动 EFT 战术地图”：
   - `[Run]` 项为 `nowait postinstall skipifsilent unchecked`：默认不勾选；静默安装不自动启动；勾选则启动主 EXE（不是浏览器）。
7. 注册卸载信息：
   - 写入 `unins000.exe` 到 `{app}`；
   - 在 Windows“应用和功能/设置”注册卸载入口，显示图标为主 EXE；`UninstallDisplayIcon`。
8. 安装日志：
   - `SetupLogging=yes`，Inno 生成安装日志（在临时目录的 Inno 日志位置，例如 `%TEMP%\Setup Log ...`）。

### 2.3 静默安装

外层启动器会原样转发参数，因此 Inno 的标准静默参数可用，例如：

```bat
EFT-Tactical-Map-Desktop-Setup-1.2.1.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART
```

自定义安装目录：

```bat
EFT-Tactical-Map-Desktop-Setup-1.2.1.exe /VERYSILENT /DIR="D:\Tools\EFT-Tactical-Map"
```

若 WebView2 缺失，安装阶段仍会走 `InitializeSetup` 的检测逻辑；首次启动仍需 WebView2 才能显示窗口。安装结束的“启动”项在静默模式下跳过。

### 2.4 安装器退出码

- 外层 SetupLauncher 返回 Inno 载荷的退出码；
- 0 = 成功（用户取消安装也可能返回 0 或 Inno 对应取消码，具体由 Inno 决定）；
- 非 0 = 失败，外层弹错误并保留错误说明；
- 外层自身异常 = 1。

---

## 3. 启动逻辑（主 EXE）

### 3.1 单实例

`Program.Main`：

1. 注册未处理异常日志（`AppDomain.UnhandledException`、`Application.ThreadException`），写入 `%TEMP%\eft-tactical-map-desktop-error.log`。
2. 创建命名互斥量：`Local\EFT_Tactical_Map_Desktop`。
3. 如果互斥量已存在（已有实例）：
   - 弹信息框：“EFT 战术地图已经在运行。请查看任务栏或系统托盘。”；
   - 直接退出，不激活已有窗口、不启动第二个后端。
4. 正常启动 WinForms `MainForm`。

### 3.2 外壳数据目录和日志

`MainForm` 构造时确定：

1. 优先读取环境变量 `EFT_TACTICAL_MAP_DATA`；
2. 否则 `%LOCALAPPDATA%\EFT-Tactical-Map`；
3. 如果该路径无法创建/写入：
   - 回退到程序目录下 `userdata`（便携/受限环境）；
4. 外壳创建：
   - `{localData}`；
   - `{localData}\logs`，写入 `desktop.log`；
5. WebView2 用户数据目录：`{localData}\WebView2`；首次创建。

注意：后端 `config.json` 和 `state\tactical.db` 始终在**程序目录**，不在 `{localData}`；只有外壳日志/WebView2 缓存/可选回退 userdata 在 `{localData}`。

### 3.3 窗口与托盘初始化

- 窗口标题初始 `EFT // TACTICAL MAP`；
- 大小 1600×960，最小 1100×700，居中；
- 先显示“正在启动本地服务，请稍候…”状态标签，WebView2 初始隐藏；
- 创建系统托盘：
  - 菜单：`打开窗口`、`在浏览器打开`、分隔线、`退出`；
  - 双击托盘图标恢复窗口；
  - 托盘图标来自主 EXE 图标。

### 3.4 WebView2 初始化

1. `CoreWebView2Environment.GetAvailableBrowserVersionString()` 检测 WebView2 Runtime；
   - 未检测到：抛错 → 弹“无法初始化 WebView2”，给下载地址，返回失败；
   - 状态标签显示“WebView2 初始化失败，请查看日志”，不启动后端。
2. 创建 WebView2 环境，用户数据目录 `{localData}\WebView2`；
3. 向页面注入 Host Object：`folderPicker`（原生文件夹选择器，供页面目录选择使用）；
4. 关闭：
   - DevTools；
   - 默认右键菜单；
   - 状态栏；
5. 监听页面标题变化，把窗口标题同步为页面 `document.title`。

### 3.5 选择端口

1. 先尝试绑定 `127.0.0.1:8765`；
2. 若失败（被占用），用 `127.0.0.1:0` 让系统分配一个空闲端口；
3. 后端固定只启动一次，URL 为 `http://127.0.0.1:<port>/`。

### 3.6 启动本地后端

启动参数：

```text
{app}\runtime\python.exe -u app.py --port <port> --parent-pid <当前主 EXE 进程 ID>
```

- 工作目录：`{app}`；
- `CreateNoWindow=true`，不显示控制台；
- 重定向 stdout/stderr，逐行写入 `{localData}\logs\desktop.log`（带 `backend:` 前缀）；
- 主 EXE 监听后端进程退出事件；
- 后端收到 `--parent-pid` 后启动父进程看门狗：主 EXE 进程消失 → 后端自动退出，避免孤儿 Python 进程。

### 3.7 等待后端就绪

1. 创建 `HttpClient`：
   - `UseProxy=false`，禁用系统代理；
   - 请求超时 1.5 秒；
2. 最多轮询 120 次，每 250 ms 一次，即最长约 30 秒：
   - 请求 `GET http://127.0.0.1:<port>/api/health`；
   - HTTP 成功 → 后端就绪；
   - 如果后端进程已退出 → 立即失败；
3. 就绪后：
   - 隐藏状态标签；
   - 显示 WebView2；
   - 导航到 `http://127.0.0.1:<port>/`；
   - 记录日志 `webview loaded ...`。
4. 失败时：
   - 弹“本地服务启动超时”，提示查看 `desktop.log`；
   - 停止/杀死后端；
   - 状态标签显示错误。

### 3.8 启动失败场景汇总

| 场景 | 行为 |
| --- | --- |
| WebView2 未安装/初始化失败 | 弹错误框和下载地址；不启动后端；窗口保留错误状态 |
| `runtime\python.exe` 或 `app.py` 缺失 | 弹“缺少运行文件”；不启动后端 |
| 启动 Python 抛异常 | 弹“无法启动本地服务”；不启动 |
| `/api/health` 超时 30 秒 | 弹超时提示；杀死后端 |
| 后端在等待期间退出 | 健康轮询返回失败；弹超时/退出提示 |
| WebView 导航异常 | 弹“无法加载网页” |
| 运行中后端异常退出 | 见“关闭/异常退出” |

主程序**不会自动打开外部浏览器**；只有托盘菜单的“在浏览器打开”会在默认浏览器打开当前 URL。

### 3.9 启动后正常运行

- 页面在 WebView2 中运行，页面通过 `/api/*` 与本地后端通信；
- 第一次启动（`setup_completed=false`）由页面显示首次设置向导，引导选择截图/日志目录；
- 安装器默认不询问截图/日志目录，由首次向导设置；
- 主 EXE 不写 Windows 启动项、不注册服务、不创建计划任务；开机自启需用户自行创建快捷方式。

---

## 4. 关闭、退出与后台运行逻辑

### 4.1 用户点击窗口右上角“关闭”（X）

由 `MainForm.OnFormClosing` 处理，`e.CloseReason == UserClosing` 且尚未处于退出流程：

1. 取消本次直接关闭（`e.Cancel = true`）；
2. 弹出退出选择框：
   - 标题：`退出 EFT 战术地图`；
   - 文本：
     - **是**：退出并删除本地标点、图形、备忘、共享位置；
     - **否**：退出并保留这些本地数据，下次启动继续使用；
     - **取消**：不退出，最小化到系统托盘；
   - 默认按钮：**否**。
3. 如果用户选 **取消**：
   - `Hide()` 隐藏窗口，进程、后端、WebView2、在线连接继续运行；
   - 第一次隐藏时显示托盘气泡提示“程序仍在运行，可从系统托盘重新打开”；
   - 不调用在线 leave，不清理数据。
4. 如果用户选 **是** 或 **否**：
   - 调用 `NotifyWebLeave()`：在页面执行
     ```js
     try { if (window.EFTMap && EFTMap.leaveOnline) EFTMap.leaveOnline(); } catch (e) {}
     ```
     让在线模式发送离开请求；等待最多约 1.2 秒；
   - 如果选 **是**：调用 `ClearLocalData()`：
     - 在页面执行 `localStorage.removeItem('eft.memos')`（等待最多 1.2 秒）；
     - `POST /api/client-data/clear`（等待最多 1.8 秒），后端删除 SQLite 中的全部 drawings 和 positions；
     - 注意：不清除 `state\tactical.db` 文件本身、不删除 `config.json`、不删除 WebView2 缓存、不清除任务/面板/玩家颜色等其它 localStorage 键；
   - `_exiting = true`；
   - `StopBackend()`：杀死后端 Python，最多等 3 秒，释放进程、HTTP 客户端；
   - `BeginInvoke` 再调用 `Close()`；
   - 重新进入 `OnFormClosing` 时因 `_exiting=true`，不再弹窗，再次 `StopBackend()`；
   - `OnFormClosed`：再次停止后端；隐藏并释放托盘图标。
5. 最终退出码通常为 0。

### 4.2 托盘菜单“退出”

`ExitApplication()`：

1. 调用同一 `PromptExitAndMaybeClear()`：
   - 取消：不退出（不隐藏？此处直接返回，窗口保持当前状态）；
   - 是：在线 leave → 清本地数据（备忘 + 后端 drawings/positions）→ 停后端 → 关闭 → `Application.Exit()`；
   - 否：在线 leave → 保留数据 → 停后端 → 关闭 → `Application.Exit()`。
2. 托盘菜单退出和窗口 X 的选择语义一致，只是取消时不会隐藏窗口。

### 4.3 窗口隐藏到托盘后

- 程序仍在运行，后端仍服务；
- 托盘双击或“打开窗口”恢复并置前；
- 托盘“在浏览器打开”会用默认浏览器打开当前 URL；
- 只有托盘“退出”或再次关闭 X 并选择是/否才会真正退出。

### 4.4 系统关机、任务管理器结束、非用户关闭

- 当 `CloseReason` 不是 `UserClosing`（如 Windows 关机、任务管理器关闭、系统注销等），`OnFormClosing` 不弹退出选择框：
  - 设置 `_exiting = true`；
  - 调用 `StopBackend()` 杀死后端；
  - 不调用在线 leave，不清理本地数据。

### 4.5 后端运行时异常退出

后端进程 `Exited` 事件（非主动退出）触发：

1. 在 UI 线程显示状态“本地服务已退出”；
2. 弹错误框“本地服务已退出”，提示查看 `desktop.log`；
3. 把 `_exiting=true`，停止后端、关闭窗口；
4. 托盘随窗口关闭释放。

### 4.6 进程关系与孤儿保护

- 主 EXE 启动 Python 后持有进程对象；
- `StopBackend()`：`Kill()` + 最多等 3 秒 + Dispose；
- 若主 EXE 被强杀/崩溃，后端通过 `--parent-pid` 的看门狗发现父进程句柄消失，随后自行退出；
- 若后端先死，主 EXE 的 `Exited` 处理会弹窗并退出；
- 正常关闭时后端被杀掉，不在后台残留。

### 4.7 退出/关闭时**不会**做的事

- 不删除 WebView2 缓存与 localStorage 其他数据（除非用户选“是”且只清 memos）；
- 不删除 `config.json`；
- 不删除 `state\tactical.db` 文件本身（“是”会清空其中 drawings/positions，但不删文件）；
- 不删除任务数据、日志、外壳日志；
- 不自动卸载程序。

---

## 5. 卸载逻辑（`unins000.exe`）

### 5.1 调用方式

- Windows 设置 → 应用 → 已安装的应用 → `EFT 战术地图` → 卸载；
- 或直接运行 `{app}\unins000.exe`；
- 桌面 EXE 安装器**不创建**卸载快捷方式；如需可从安装目录调用。
- 建议先退出主程序（托盘退出或关闭 X 选是/否）；安装器配置了应用互斥/关闭应用，但卸载时用户主动退出最稳妥。
- 卸载器本身由 Inno Setup 生成；卸载过程中会移除安装器自己的文件和卸载器本身，并在完成后移除“应用和功能”注册。

### 5.2 卸载前询问（`InitializeUninstall`）

非静默卸载时，先询问两个独立问题，默认按钮均为 **否**：

1. **是否同时清除应用缓存？**
   - 文本：会删除 WebView2 缓存、桌面外壳日志和临时 userdata；
   - 对应变量 `ClearCache`；
   - 默认 `false`。
2. **是否同时删除用户数据？**
   - 文本：会删除地图笔迹、共享位置数据库和 `config.json`；
   - 说明选择“否”则保留这些数据，方便以后重新安装；
   - 对应变量 `ClearUserData`；
   - 默认 `false`。

静默卸载（`UninstallSilent=true`）不弹窗，读取命令行参数：

```text
/CLEARCACHE=1 | 0
/CLEARDATA=1  | 0
```

未提供时默认均为 0（否）。

### 5.3 卸载执行（`CurUninstallStepChanged`，`usPostUninstall`）

在 Inno 完成常规卸载步骤后，按选择执行：

- `ClearCache = true`：
  - `DelTree(%LOCALAPPDATA%\EFT-Tactical-Map)`：删除整个外壳数据目录（WebView2 缓存/配置、`logs`、`SetupTemp`、可能的 userdata）；
  - `DelTree({app}\userdata)`：删除程序目录下回退用户数据；
- `ClearUserData = true`：
  - `DelTree({app}\state)`：删除 SQLite 数据目录（`tactical.db` 等）；
  - `DeleteFile({app}\config.json)`：删除用户配置。

其他：

- `[UninstallDelete]` 删除 `{app}\config.example.json`；
- Inno 常规卸载删除它安装的文件、快捷方式（开始菜单和已创建的桌面快捷方式）、`unins000.exe`；
- `config.json` 因 `uninsneveruninstall`，在 `ClearUserData=false` 时保留；
- 如果保留了 `config.json` 或 `state`，`{app}` 目录不会为空，因此通常会保留该目录及残留文件；
- 主程序/后端被终止方式由卸载器/用户决定；若程序仍在运行，先退出可避免文件占用。

### 5.4 数据清理矩阵

| 项目 | 位置 | `CLEARCACHE=0` | `CLEARCACHE=1` |
| --- | --- | --- | --- |
| WebView2 缓存 + localStorage（含 `eft.memos`、设置、面板布局） | `%LOCALAPPDATA%\EFT-Tactical-Map\WebView2` | 保留 | 删除 |
| 外壳日志 `desktop.log` | `%LOCALAPPDATA%\EFT-Tactical-Map\logs` | 保留 | 删除 |
| 临时安装目录 `SetupTemp` | `%LOCALAPPDATA%\EFT-Tactical-Map\SetupTemp` | 保留（通常已空/已清） | 删除 |
| 回退 userdata | `{app}\userdata` | 保留 | 删除 |
| 未处理异常日志 | `%TEMP%\eft-tactical-map-desktop-error.log` | 保留 | 保留（卸载器不清理） |

| 项目 | 位置 | `CLEARDATA=0` | `CLEARDATA=1` |
| --- | --- | --- | --- |
| 笔迹/图钉/共享位置 SQLite | `{app}\state\tactical.db` | 保留 | 删除整个 `state` |
| 用户配置 | `{app}\config.json` | 保留 | 删除 |
| 示例配置 | `{app}\config.example.json` | Inno 常规项删除 | 删除 |
| 程序文件 | `{app}` | 卸载 | 卸载 |
| 开始菜单/桌面快捷方式 | 系统 | 卸载 | 卸载 |

注意：

- 只勾 `CLEARDATA` 不勾 `CLEARCACHE`：SQLite 和 config 删除，但 WebView2 里的 `eft.memos`、玩家/画笔颜色、面板布局等仍保留在 `%LOCALAPPDATA%\EFT-Tactical-Map\WebView2`。
- 只勾 `CLEARCACHE` 不勾 `CLEARDATA`：WebView2/日志删除，但 `config.json` 和 `state` 保留。
- 两项都勾：应用文件、用户数据、缓存/日志全部清理（除 `%TEMP%` 错误日志）。
- 两项都不勾：程序卸载，`config.json`/`state`/外壳缓存/日志保留，重新安装可继续使用。
- `%TEMP%\eft-tactical-map-desktop-error.log` 不在卸载清理范围内。

### 5.5 静默卸载示例

```bat
rem 全部清理
unins000.exe /VERYSILENT /CLEARCACHE=1 /CLEARDATA=1

rem 只清缓存
unins000.exe /VERYSILENT /CLEARCACHE=1

rem 只删用户数据
unins000.exe /VERYSILENT /CLEARDATA=1

rem 保留数据和缓存
unins000.exe /VERYSILENT
```

可另加 Inno 通用参数，如 `/SUPPRESSMSGBOXES /NORESTART`。

---

## 6. 便携版（Portable）说明

`EFT-Tactical-Map-Desktop-Portable-1.2.1.zip` 解压后直接运行 `EFT-Tactical-Map.exe`：

- 没有安装器、没有卸载器、不写“应用和功能”；
- 启动、单实例、WebView2、后端、托盘、关闭/退出逻辑与安装版相同；
- 配置和 SQLite 在便携目录；外壳日志/WebView2 默认仍使用 `%LOCALAPPDATA%\EFT-Tactical-Map`，除非设置环境变量 `EFT_TACTICAL_MAP_DATA`（或该目录不可写时回退到程序目录 `userdata`）；
- 删除便携目录即可移除程序；若要清理外壳缓存，需手动删除 `%LOCALAPPDATA%\EFT-Tactical-Map` 或设置 `EFT_TACTICAL_MAP_DATA` 到便携目录。

---

## 7. 附：原批处理版（非 EXE）

如果使用的是 `EFT-Tactical-Map-Installer-1.2.1.zip` / `EFT-Tactical-Map-Portable-1.2.1.zip`，逻辑不同：

### 7.1 安装（`安装.bat` → `installer\install.ps1`）

- 可选择安装目录（默认 `%LOCALAPPDATA%\Programs\EFT-Tactical-Map`）；
- 必须选择截图目录和日志目录；
- 若目标已有 `app.py`，弹“是否覆盖安装”；
- 复制 `payload`/`payload.zip`；写入 `config.json`（截图/日志路径、host、port 等）；
- 创建：
  - 桌面快捷方式 `EFT 战术地图.lnk` → `启动.bat`；
  - 开始菜单 `EFT 战术地图` 文件夹：`EFT 战术地图.lnk`、`打开 EFT 战术地图网页.lnk`、`卸载 EFT 战术地图.lnk`；
- 安装完成提示；除非 `-NoLaunch`，自动启动 `启动.bat`；
- 没有独立卸载器，没有安装/卸载注册项；卸载靠开始菜单的 `卸载.bat`。

### 7.2 启动

- `启动.bat`：
  - 优先使用内置 `runtime\python.exe`；没有则要求系统 Python 3.10+；
  - 检查 `data\maps.json`；
  - 运行 `python app.py`；
  - 关闭控制台窗口即结束后端；
  - 启动失败时自动运行 `app.py --diagnose` 并暂停。
- `打开网页.bat`：
  - 读取 `ui_url.txt` 中的地址；没有则用 `http://127.0.0.1:8765`；
  - 用默认浏览器打开；不会自动打开，需要手动双击。

### 7.3 卸载（`卸载.bat`）

- 交互确认 Y/N；
- 删除桌面 `EFT 战术地图.lnk` 和开始菜单 `EFT 战术地图` 文件夹；
- 后台隐藏启动 `cmd`，等待 2 秒后 `rmdir /s /q` 删除当前安装目录（包括程序、config、state、全部数据）；
- 不区分缓存/用户数据，不做选项；无卸载器残留；
- 若后端仍在运行、文件被占用，删除可能失败；建议先关闭控制台/程序。

---

## 8. 重写桌面外壳时的对应关系

如果要用新 UI 重写桌面版，需要实现同一套生命周期：

1. 单实例互斥（或等价的已有实例检测）；
2. 外层安装器临时目录回退 + 内嵌/携带 Inno（或等价安装器）；
3. 安装：per-user 默认目录、WebView2 检测、配置保留、快捷方式、可选启动；
4. 启动：先起后端并健康检查，再加载 UI；失败提示；
5. 端口选择 8765 → 空闲端口；
6. 父进程 ID 看门狗或等价机制，防止后端孤儿；
7. 关闭窗口 → 托盘/退出选择；
8. 退出选择：在线 leave、删除或保留本地数据、杀后端；
9. 卸载：缓存与用户数据两个独立选项；卸载步骤清理对应目录；静默参数；
10. 明确数据保留矩阵与错误日志位置。
