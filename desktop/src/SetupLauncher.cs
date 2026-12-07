using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

namespace EftTacticalMap.SetupLauncher
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string temp = null;
            string payload = null;
            try
            {
                string baseTemp = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "EFT-Tactical-Map", "SetupTemp");
                try
                {
                    Directory.CreateDirectory(baseTemp);
                    temp = baseTemp;
                }
                catch (Exception)
                {
                    string besideExe = Path.Combine(
                        Path.GetDirectoryName(Application.ExecutablePath), "SetupTemp");
                    Directory.CreateDirectory(besideExe);
                    temp = besideExe;
                }

                payload = Path.Combine(temp, "EFT-Tactical-Map-Desktop-Setup-Payload.exe");
                using (Stream resource = Assembly.GetExecutingAssembly()
                    .GetManifestResourceStream("SetupPayload"))
                {
                    if (resource == null)
                    {
                        throw new InvalidOperationException("安装器载荷缺失。");
                    }
                    using (FileStream output = File.Create(payload))
                    {
                        resource.CopyTo(output);
                    }
                }

                ProcessStartInfo info = new ProcessStartInfo(payload);
                info.UseShellExecute = false;
                info.WorkingDirectory = temp;
                info.Arguments = QuoteArguments(args);
                info.EnvironmentVariables["TEMP"] = temp;
                info.EnvironmentVariables["TMP"] = temp;
                using (Process process = Process.Start(info))
                {
                    process.WaitForExit();
                    int code = process.ExitCode;
                    if (code != 0)
                    {
                        MessageBox.Show(
                            "安装器退出，代码：" + code + "\n\n" +
                            "如果系统仍然拦截临时目录或注册表，请改用桌面便携包。",
                            "EFT 战术地图",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                    }
                    return code;
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "无法启动安装器：\n" + ex.Message + "\n\n" +
                    "请改用桌面便携包，或联系维护者。",
                    "EFT 战术地图",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return 1;
            }
            finally
            {
                try
                {
                    if (payload != null && File.Exists(payload))
                    {
                        File.Delete(payload);
                    }
                    if (temp != null && Directory.Exists(temp) &&
                        Directory.GetFileSystemEntries(temp).Length == 0)
                    {
                        Directory.Delete(temp, false);
                    }
                }
                catch (Exception)
                {
                }
            }
        }

        private static string QuoteArguments(string[] args)
        {
            if (args == null || args.Length == 0)
            {
                return "";
            }
            StringBuilder builder = new StringBuilder();
            foreach (string arg in args)
            {
                if (builder.Length > 0)
                {
                    builder.Append(' ');
                }
                builder.Append(Quote(arg));
            }
            return builder.ToString();
        }

        private static string Quote(string value)
        {
            if (string.IsNullOrEmpty(value))
            {
                return "\"\"";
            }
            if (value.IndexOf(' ') < 0 && value.IndexOf('\t') < 0 &&
                value.IndexOf('"') < 0)
            {
                return value;
            }
            return "\"" + value.Replace("\"", "\\\"") + "\"";
        }
    }
}
