using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace EftTacticalMap.Desktop
{
    internal static class Program
    {
        private static readonly string ErrorLog = Path.Combine(
            Path.GetTempPath(), "eft-tactical-map-desktop-error.log");

        [STAThread]
        private static void Main()
        {
            bool createdNew;
            try
            {
                AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e)
                {
                    WriteError("AppDomain", e.ExceptionObject as Exception);
                };
                Application.ThreadException += delegate(object sender, System.Threading.ThreadExceptionEventArgs e)
                {
                    WriteError("ThreadException", e.Exception);
                };
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);

                using (Mutex mutex = new Mutex(true, "Local\\EFT_Tactical_Map_Desktop", out createdNew))
                {
                    if (!createdNew)
                    {
                        MessageBox.Show(
                            "EFT 战术地图已经在运行。\n请查看任务栏或系统托盘。",
                            "EFT 战术地图",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Information);
                        return;
                    }

                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.Run(new MainForm());
                }
            }
            catch (Exception ex)
            {
                WriteError("Main", ex);
                MessageBox.Show(
                    "启动失败：\n\n" + ex.Message + "\n\n日志：" + ErrorLog,
                    "EFT 战术地图",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
        }

        private static void WriteError(string where, Exception ex)
        {
            try
            {
                string text = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + where + "\r\n" +
                    (ex == null ? "(unknown)" : ex.ToString()) + "\r\n\r\n";
                File.AppendAllText(ErrorLog, text, Encoding.UTF8);
            }
            catch (Exception)
            {
            }
        }
    }
}

