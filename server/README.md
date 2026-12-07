# EFT 战术地图在线服务端

版本：**1.2**

这是客户端「在线模式」使用的局域网同步服务端。只需要运行在一台电脑上，其他电脑安装客户端后填写启动时显示的地址即可连接。

1.2 起服务端同时同步玩家任务 ID，客户端可查看同战局玩家的任务并选择显示其任务地点；任务详情仍由各客户端本地任务目录提供。

## 启动

双击 **`启动服务器.bat`**。

启动后会自动显示：

```text
============================================================
  EFT // TACTICAL MAP   -   ONLINE SERVER
============================================================
  版本       : 1.2
  监听       : 0.0.0.0:9000
  本机       : http://127.0.0.1:9000
  局域网地址 :
               http://192.168.1.23:9000
============================================================
```

把 `http://192.168.1.23:9000` 这样的地址填入客户端：

```text
地图模式 → 在线 → 服务器地址 → 连接
```

## 阿里云 Windows ECS / 云服务器

服务端可以直接在阿里云 Windows 10/Windows Server ECS 上运行，不需要安装 Python。

### 1. 上传并解压

把 `EFT-Tactical-Map-Server.zip` 上传到 ECS（RDP 复制粘贴、OSS 或浏览器下载均可），解压到例如：

```text
C:\EFT-Server
```

### 2. 启动

双击：

```text
C:\EFT-Server\启动服务器.bat
```

如果 Windows 防火墙弹窗，选择允许访问。

服务端会尝试读取阿里云 ECS 元数据，自动显示公网/EIP 地址：

```text
公网地址   : http://47.xx.xx.xx:9000
```

如果没有自动识别，请用阿里云控制台看到的**公网 IP 或 EIP**，也可以手动指定：

```text
启动服务器.bat --public-ip 47.xx.xx.xx
```

### 3. 阿里云安全组

ECS 控制台 → 实例 → 安全组 → 配置规则 → 入方向，添加：

```text
协议：TCP
端口：9000
授权对象：建议填写客户端公网 IP；临时测试可填 0.0.0.0/0
```

### 4. Windows 防火墙

在服务器上用管理员 PowerShell 执行：

```powershell
New-NetFirewallRule -DisplayName "EFT Tactical Map Online" `
  -Direction Inbound -Protocol TCP -LocalPort 9000 -Action Allow
```

### 5. 客户端连接

客户端「地图模式 → 在线 → 服务器地址」填写：

```text
http://47.xx.xx.xx:9000
```

不要填 `127.0.0.1` 或 `192.168.x.x`，那些是服务器内网地址，外部客户端无法访问。

可以在客户端浏览器先打开：

```text
http://47.xx.xx.xx:9000/api/health
```

看到 `"ok": true` 说明安全组和防火墙已通。

### 6. 让服务端在远程桌面断开后继续运行

直接关闭远程桌面窗口通常只是断开连接，程序会继续运行；如果服务器注销用户，程序会停止。

长期运行建议用任务计划程序（管理员 PowerShell）：

```powershell
schtasks /Create /TN "EFT Online Server" `
  /SC ONSTART /RU SYSTEM /RL HIGHEST `
  /TR "cmd /c C:\EFT-Server\启动服务器.bat > C:\EFT-Server\server.log 2>&1" /F
```

之后可从 `C:\EFT-Server\server.log` 查看启动地址。也可以使用 NSSM 把服务端注册为 Windows 服务。

### 7. 安全提醒

当前在线服务端**没有账号鉴权**：

- 阿里云安全组不要长期对 `0.0.0.0/0` 开放 9000；
- 最好只允许固定客户端公网 IP；
- 更推荐使用 Tailscale/WireGuard 组网后走内网地址；
- 公网部署建议在反向代理层增加 HTTPS 和登录认证；
- 不要把 RDP 3389 长期暴露给所有地址。

## 客户端设置

每台需要同步的电脑：

1. 安装并运行本地地图程序；
2. 地图模式选择「在线」；
3. 服务器地址填服务端显示的局域网地址；
4. 点击「连接」；
5. 两台电脑填写**同一个战局代码**；
6. 选择相同地图和楼层。

## 同步内容

- 画笔、矩形、椭圆、图钉等操作；
- 橡皮/撤销删除；
- 清空自己的笔迹；
- 玩家位置（75 秒 TTL）；
- 玩家备忘，按玩家独立展示，只有本人能删除；
- 按战局代码隔离。

## 重连全量同步

客户端重连或重新启动后，会先读取本机 SQLite 中全部图形/图钉和本地备忘，发送 `resync: true` 的全量同步。服务端先清除该玩家旧的操作并广播 `purge`，再接收当前本地数据，因此断线期间本地新增或删除的标点、图形、备忘会重新对齐。

## 掉线与清理

- 客户端正常关闭页面、切回本地模式或切换战局时，会调用 `/api/online/leave`，服务端立即清除该玩家的笔迹、图钉、位置和备忘；
- 如果是断网、崩溃等异常断开，服务端 75 秒收不到同步后自动清理，并向其他客户端广播 `purge`；
- 清理只影响服务端和同战局其他玩家的视图，不会删除该玩家自己电脑上的本地笔迹/备忘。

## 防火墙

如果客户端连接不上，在服务端电脑用管理员 PowerShell 放行端口：

```powershell
New-NetFirewallRule -DisplayName "EFT Tactical Map Online" `
  -Direction Inbound -Protocol TCP -LocalPort 9000 -Action Allow
```

如果启动时端口被占用，服务端会自动顺延端口，请以控制台显示的地址为准。

## 数据与安全

- 数据保存在内存中，服务端重启后清空；
- 默认无账号鉴权，仅用于可信局域网；
- 不要直接暴露到公网；
- 公网使用请放在 VPN、反向代理和登录鉴权之后。

## 命令行

```text
runtime\python.exe online_server.py --port 9000
runtime\python.exe online_server.py --host 0.0.0.0 --port 9000
```

协议见 [ONLINE_PROTOCOL.md](ONLINE_PROTOCOL.md)。
