using System;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
class MapWindow : Form {
 WebView2 view=new WebView2();
 NotifyIcon tray=new NotifyIcon();
 bool done=false,busy=false,ready=false;
 int result=1;
 string endpoint;
 MapWindow(string url,int pid){
  endpoint=url;Text="北标  /  EFT 战术地图   1.2.1";Width=1460;Height=920;MinimumSize=new Size(990,650);StartPosition=FormStartPosition.CenterScreen;BackColor=Color.FromArgb(14,22,24);
  view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;Controls.Add(view);
  tray.Text=Text;Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath)??SystemIcons.Application;tray.Icon=Icon;tray.Visible=true;
  tray.ContextMenuStrip=new ContextMenuStrip();
  tray.ContextMenuStrip.Items.Add("显示地图",null,delegate{RestoreMap();});
  tray.ContextMenuStrip.Items.Add("在浏览器打开",null,delegate{Process.Start(endpoint);});
  tray.ContextMenuStrip.Items.Add("退出",null,delegate{Close();});
  tray.DoubleClick+=delegate{RestoreMap();};
  FormClosed+=delegate{tray.Dispose();};
  var timer=new Timer();timer.Interval=3000;timer.Tick+=delegate{try{if(!Process.GetProcessById(pid).HasExited)return;}catch{}done=true;Close();};timer.Start();
  Shown+=async delegate{
   try{
    await view.EnsureCoreWebView2Async(null);
    view.CoreWebView2.WindowCloseRequested+=delegate{done=true;Close();};
    view.CoreWebView2.NavigationStarting+=(o,e)=>{if(e.Uri!=endpoint)e.Cancel=true;};
    view.Source=new Uri(endpoint);ready=true;result=0;
   }catch{done=true;Close();}
  };
  FormClosing+=async (o,e)=>{
   if(done||!ready)return;
   e.Cancel=true;if(busy)return;busy=true;
   var answer=MessageBox.Show(this,"删除本战局保存在本机的绘图和备忘？\n选择“否”保留数据并退出。","退出北标",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
   if(answer==DialogResult.Cancel){busy=false;return;}
   try{await view.ExecuteScriptAsync("exitNative("+(answer==DialogResult.Yes?"true":"false")+")");await System.Threading.Tasks.Task.Delay(450);}catch{}
   done=true;BeginInvoke(new Action(Close));
  };
 }
 void RestoreMap(){Show();WindowState=FormWindowState.Normal;Activate();}
 [STAThread] static int Main(string[] args){
  Application.EnableVisualStyles();
  var frm=new MapWindow(args[0],int.Parse(args[1]));Application.Run(frm);return frm.result;
 }
}
