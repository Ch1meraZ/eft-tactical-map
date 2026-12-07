using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace EftTacticalMap.Desktop
{
    public sealed class MainForm : Form
    {
        private readonly string _appDir;
        private readonly string _localData;
        private readonly string _logDir;
        private readonly WebView2 _webView;
        private readonly Label _status;
        private NotifyIcon _tray;
        private Process _python;
        private HttpClient _http;
        private string _url;
        private int _port;
        private bool _exiting;
        private bool _trayHintShown;

        public MainForm()
        {
            _appDir = Path.GetDirectoryName(Application.ExecutablePath);
            string dataOverride = Environment.GetEnvironmentVariable("EFT_TACTICAL_MAP_DATA");
            if (string.IsNullOrEmpty(dataOverride))
            {
                dataOverride = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "EFT-Tactical-Map");
            }
            try
            {
                Directory.CreateDirectory(dataOverride);
            }
            catch (Exception)
            {
                // Fall back to a writable folder next to the app for portable use.
                dataOverride = Path.Combine(_appDir, "userdata");
                Directory.CreateDirectory(dataOverride);
            }
            _localData = dataOverride;
            _logDir = Path.Combine(_localData, "logs");
            Directory.CreateDirectory(_localData);
            Directory.CreateDirectory(_logDir);

            Text = "EFT // TACTICAL MAP";
            Width = 1600;
            Height = 960;
            MinimumSize = new Size(1100, 700);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(10, 15, 12);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch (Exception)
            {
            }

            _webView = new WebView2();
            _webView.Dock = DockStyle.Fill;
            _webView.Visible = false;
            Controls.Add(_webView);

            _status = new Label();
            _status.Dock = DockStyle.Fill;
            _status.TextAlign = ContentAlignment.MiddleCenter;
            _status.Font = new Font("Segoe UI", 12F, FontStyle.Regular);
            _status.ForeColor = Color.FromArgb(217, 181, 113);
            _status.BackColor = Color.FromArgb(10, 15, 12);
            _status.Text = "正在启动本地服务，请稍候…";
            Controls.Add(_status);
            _status.BringToFront();

            CreateTray();
            Shown += OnShown;
            FormClosing += OnFormClosing;
            FormClosed += OnFormClosed;
        }

        private void CreateTray()
        {
            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem openWindow = new ToolStripMenuItem("打开窗口");
            openWindow.Click += delegate { RestoreWindow(); };
            ToolStripMenuItem openPage = new ToolStripMenuItem("在浏览器打开");
            openPage.Click += delegate { OpenInBrowser(); };
            ToolStripMenuItem exit = new ToolStripMenuItem("退出");
            exit.Click += delegate { ExitApplication(); };
            menu.Items.Add(openWindow);
            menu.Items.Add(openPage);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exit);

            _tray = new NotifyIcon();
            _tray.Icon = Icon != null ? Icon : SystemIcons.Application;
            _tray.Text = "EFT // TACTICAL MAP";
            _tray.ContextMenuStrip = menu;
            _tray.Visible = true;
            _tray.DoubleClick += delegate { RestoreWindow(); };
        }

        private async void OnShown(object sender, EventArgs e)
        {
            await StartAsync();
        }

        private async Task StartAsync()
        {
            Log("desktop shell starting");
            bool webReady = await InitWebViewAsync();
            if (!webReady)
            {
                _status.Text = "WebView2 初始化失败，请查看日志";
                return;
            }

            string python = Path.Combine(_appDir, "runtime", "python.exe");
            string script = Path.Combine(_appDir, "app.py");
            if (!File.Exists(python) || !File.Exists(script))
            {
                ShowStartupError("缺少运行文件：\n\n" + python + "\n" + script);
                return;
            }

            _port = PickPort();
            _url = "http://127.0.0.1:" + _port + "/";
            Log("starting backend " + python + " app.py --port " + _port);

            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = python;
            info.Arguments = "-u app.py --port " + _port + " --parent-pid " +
                Process.GetCurrentProcess().Id;
            info.WorkingDirectory = _appDir;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;

            try
            {
                _python = new Process();
                _python.StartInfo = info;
                _python.EnableRaisingEvents = true;
                _python.OutputDataReceived += delegate(object s, DataReceivedEventArgs a) { LogBackend(a.Data); };
                _python.ErrorDataReceived += delegate(object s, DataReceivedEventArgs a) { LogBackend(a.Data); };
                _python.Exited += PythonExited;
                _python.Start();
                _python.BeginOutputReadLine();
                _python.BeginErrorReadLine();
            }
            catch (Exception ex)
            {
                ShowStartupError("无法启动本地服务：\n" + ex.Message);
                return;
            }

            bool ready = await WaitForBackendAsync();
            if (!ready)
            {
                ShowStartupError("本地服务启动超时。\n\n请查看日志：\n" + Path.Combine(_logDir, "desktop.log"));
                StopBackend();
                return;
            }

            _status.Visible = false;
            _webView.Visible = true;
            _webView.BringToFront();
            try
            {
                _webView.Source = new Uri(_url);
                Log("webview loaded " + _url);
            }
            catch (Exception ex)
            {
                ShowStartupError("无法加载网页：" + ex.Message);
            }
        }

        private async Task<bool> InitWebViewAsync()
        {
            try
            {
                string version = CoreWebView2Environment.GetAvailableBrowserVersionString();
                if (string.IsNullOrEmpty(version))
                {
                    throw new InvalidOperationException("未检测到 WebView2 Runtime。");
                }
                string userData = Path.Combine(_localData, "WebView2");
                Directory.CreateDirectory(userData);
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userData, null);
                await _webView.EnsureCoreWebView2Async(env);
                _webView.CoreWebView2.AddHostObjectToScript("folderPicker", new FolderPickerHost());
                _webView.CoreWebView2.Settings.AreDevToolsEnabled = false;
                _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                _webView.CoreWebView2.DocumentTitleChanged += delegate
                {
                    string documentTitle = _webView.CoreWebView2.DocumentTitle;
                    if (!string.IsNullOrEmpty(documentTitle))
                    {
                        Text = documentTitle;
                    }
                };
                Log("webview2 runtime " + version);
                return true;
            }
            catch (Exception ex)
            {
                Log("webview init failed: " + ex);
                MessageBox.Show(
                    "无法初始化 WebView2。\n\n请安装 Microsoft Edge WebView2 Runtime：\n" +
                    "https://go.microsoft.com/fwlink/p/?LinkId=2124703\n\n" + ex.Message,
                    "EFT 战术地图",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return false;
            }
        }

        private async Task<bool> WaitForBackendAsync()
        {
            HttpClientHandler handler = new HttpClientHandler();
            handler.UseProxy = false;
            handler.Proxy = null;
            _http = new HttpClient(handler);
            _http.Timeout = TimeSpan.FromSeconds(1.5);

            for (int i = 0; i < 120; i++)
            {
                if (_python == null || _python.HasExited)
                {
                    return false;
                }
                try
                {
                    HttpResponseMessage response = await _http.GetAsync(_url + "api/health");
                    if (response.IsSuccessStatusCode)
                    {
                        Log("backend ready " + _url);
                        return true;
                    }
                }
                catch (Exception)
                {
                }
                await Task.Delay(250);
            }
            return false;
        }

        private static int PickPort()
        {
            TcpListener listener = new TcpListener(IPAddress.Loopback, 8765);
            try
            {
                listener.Start();
                listener.Stop();
                return 8765;
            }
            catch (Exception)
            {
                try
                {
                    listener.Stop();
                }
                catch (Exception)
                {
                }
            }

            listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private void PythonExited(object sender, EventArgs e)
        {
            if (_exiting || IsDisposed)
            {
                return;
            }
            try
            {
                BeginInvoke(new Action(delegate
                {
                    Log("backend exited");
                    _status.Visible = true;
                    _status.Text = "本地服务已退出。";
                    _status.BringToFront();
                    MessageBox.Show(
                        "本地服务已退出。\n\n日志：" + Path.Combine(_logDir, "desktop.log"),
                        "EFT 战术地图",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    _exiting = true;
                    StopBackend();
                    Close();
                }));
            }
            catch (Exception)
            {
            }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!_exiting && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                if (!PromptExitAndMaybeClear())
                {
                    Hide();
                    if (!_trayHintShown && _tray != null)
                    {
                        _tray.ShowBalloonTip(3000, "EFT 战术地图", "程序仍在运行，可从系统托盘重新打开。", ToolTipIcon.Info);
                        _trayHintShown = true;
                    }
                    return;
                }
                _exiting = true;
                StopBackend();
                BeginInvoke(new Action(delegate { Close(); }));
                return;
            }
            if (!_exiting)
            {
                _exiting = true;
            }
            StopBackend();
        }

        private void OnFormClosed(object sender, FormClosedEventArgs e)
        {
            StopBackend();
            if (_tray != null)
            {
                _tray.Visible = false;
                _tray.Dispose();
                _tray = null;
            }
        }

        private void RestoreWindow()
        {
            Show();
            WindowState = FormWindowState.Normal;
            Activate();
            BringToFront();
        }

        private void OpenInBrowser()
        {
            if (string.IsNullOrEmpty(_url))
            {
                return;
            }
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(_url);
                info.UseShellExecute = true;
                Process.Start(info);
            }
            catch (Exception ex)
            {
                Log("open browser failed: " + ex.Message);
            }
        }

        private void ExitApplication()
        {
            if (!PromptExitAndMaybeClear())
            {
                return;
            }
            _exiting = true;
            StopBackend();
            Close();
            Application.Exit();
        }

        private bool PromptExitAndMaybeClear()
        {
            DialogResult result = MessageBox.Show(
                this,
                "是否退出 EFT 战术地图？\n\n" +
                "是：退出并删除本地标点、图形、备忘、共享位置\n" +
                "否：退出并保留这些本地数据，下次启动继续使用\n" +
                "取消：不退出，最小化到系统托盘",
                "退出 EFT 战术地图",
                MessageBoxButtons.YesNoCancel,
                MessageBoxIcon.Question,
                MessageBoxDefaultButton.Button2);
            if (result == DialogResult.Cancel)
            {
                return false;
            }
            NotifyWebLeave();
            if (result == DialogResult.Yes)
            {
                ClearLocalData();
            }
            return true;
        }

        private void WaitTaskWithPump(Task task, int timeoutMs)
        {
            DateTime until = DateTime.UtcNow.AddMilliseconds(timeoutMs);
            while (task != null && !task.IsCompleted && DateTime.UtcNow < until)
            {
                Application.DoEvents();
                Thread.Sleep(15);
            }
        }

        private void NotifyWebLeave()
        {
            try
            {
                if (_webView != null && _webView.CoreWebView2 != null)
                {
                    Task task = _webView.CoreWebView2.ExecuteScriptAsync(
                        "try { if (window.EFTMap && EFTMap.leaveOnline) EFTMap.leaveOnline(); } catch (e) {}");
                    WaitTaskWithPump(task, 1200);
                }
            }
            catch (Exception ex)
            {
                Log("notify web leave failed: " + ex.Message);
            }
        }

        private void ClearLocalData()
        {
            try
            {
                if (_webView != null && _webView.CoreWebView2 != null)
                {
                    Task task = _webView.CoreWebView2.ExecuteScriptAsync(
                        "try { localStorage.removeItem('eft.memos'); } catch (e) {}");
                    WaitTaskWithPump(task, 1200);
                }
            }
            catch (Exception ex)
            {
                Log("clear web local data failed: " + ex.Message);
            }
            try
            {
                if (_http != null && !string.IsNullOrEmpty(_url))
                {
                    StringContent body = new StringContent("{}", Encoding.UTF8, "application/json");
                    Task<HttpResponseMessage> task = _http.PostAsync(_url + "api/client-data/clear", body);
                    WaitTaskWithPump(task, 1800);
                }
            }
            catch (Exception ex)
            {
                Log("clear local data failed: " + ex.Message);
            }
        }

        private void StopBackend()
        {
            if (_http != null)
            {
                try
                {
                    _http.Dispose();
                }
                catch (Exception)
                {
                }
                _http = null;
            }
            if (_python == null)
            {
                return;
            }
            try
            {
                if (!_python.HasExited)
                {
                    _python.Kill();
                    _python.WaitForExit(3000);
                }
            }
            catch (Exception ex)
            {
                Log("stop backend error: " + ex.Message);
            }
            try
            {
                _python.Dispose();
            }
            catch (Exception)
            {
            }
            _python = null;
        }

        private void ShowStartupError(string message)
        {
            Log("startup error: " + message);
            _status.Visible = true;
            _status.Text = "启动失败，请查看日志";
            _status.BringToFront();
            MessageBox.Show(
                message + "\n\n日志：" + Path.Combine(_logDir, "desktop.log"),
                "EFT 战术地图",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }

        private void LogBackend(string line)
        {
            if (line != null)
            {
                Log("backend: " + line);
            }
        }

        private void Log(string message)
        {
            try
            {
                string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + "\r\n";
                File.AppendAllText(Path.Combine(_logDir, "desktop.log"), line, Encoding.UTF8);
            }
            catch (Exception)
            {
            }
        }
    }
}
