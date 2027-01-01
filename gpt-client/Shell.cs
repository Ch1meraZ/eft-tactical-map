using System;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
[assembly: System.Reflection.AssemblyTitle("EFT Tactical Map")]
[assembly: System.Reflection.AssemblyProduct("EFT Tactical Map")]
[assembly: System.Reflection.AssemblyVersion("1.3.1.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.3.1.0")]
class MapWindow : Form {
 WebView2 view=new WebView2();
 NotifyIcon tray=new NotifyIcon();
 bool done=false,busy=false,ready=false,choosing=false;
 int result=1;
 string endpoint;
 [DllImport("user32.dll", SetLastError=true)] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 static void EnableHighDpi(){
  try { if(SetProcessDpiAwarenessContext(new IntPtr(-4)))return; }
  catch(EntryPointNotFoundException){}
  try { SetProcessDPIAware(); } catch(EntryPointNotFoundException){}
 }
 MapWindow(string url,int pid){
  AutoScaleMode=System.Windows.Forms.AutoScaleMode.Dpi;
  endpoint=url;Text="EFT Tactical Map";Width=1460;Height=920;MinimumSize=new Size(990,650);StartPosition=FormStartPosition.CenterScreen;BackColor=Color.FromArgb(33,33,33);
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
    view.CoreWebView2.WebMessageReceived+=(o,e)=>{
     if(e.Source!=endpoint)return;
     string reply;
     try{reply=e.TryGetWebMessageAsString();}catch{return;}
     if(reply.StartsWith("eftmap:choose:")){
      var msg=reply.Substring(14);int colon=msg.IndexOf(':');if(colon<1)return;
      string id=msg.Substring(0,colon),path=msg.Substring(colon+1),selected="";
      if(!System.Text.RegularExpressions.Regex.IsMatch(id,@"^\d+$"))return;
      if(choosing){view.CoreWebView2.PostWebMessageAsString("eftmap:folder:"+id+":");return;}
      choosing=true;
      BeginInvoke(new Action(delegate{
       try{
        RestoreMap();
        using(var picker=new FolderBrowserDialog()){
         picker.Description="选择游戏文件夹";picker.ShowNewFolderButton=false;
         if(System.IO.Directory.Exists(path))picker.SelectedPath=path;
         if(picker.ShowDialog(this)==DialogResult.OK)selected=picker.SelectedPath;
        }
       }catch(Exception ex){MessageBox.Show(this,ex.Message,"EFT Tactical Map");}
       finally{choosing=false;}
       if(!IsDisposed&&view.CoreWebView2!=null)view.CoreWebView2.PostWebMessageAsString("eftmap:folder:"+id+":"+selected);
      }));
      return;
     }
     if(!busy)return;
     if(reply=="eftmap:cancel")busy=false;
     if(reply=="eftmap:quit"){done=true;BeginInvoke(new Action(Close));}
    };
    view.Source=new Uri(endpoint);ready=true;result=0;
   }catch{done=true;Close();}
  };
  FormClosing+=async (o,e)=>{
   if(done||!ready)return;
   e.Cancel=true;if(busy)return;busy=true;
   try{
    var handled=await view.ExecuteScriptAsync("typeof requestWindowExit==='function' && (requestWindowExit(),true)");
    if(handled=="true")return;
   }catch{}
   busy=false;
   if(MessageBox.Show(this,"地图窗口未能响应。保留本地数据并退出？","退出 EFT Tactical Map",MessageBoxButtons.OKCancel,MessageBoxIcon.Question)==DialogResult.OK){
    done=true;BeginInvoke(new Action(Close));
   }
  };
 }
 void RestoreMap(){Show();if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;Activate();}
 [STAThread] static int Main(string[] args){
  EnableHighDpi();
  Application.EnableVisualStyles();
  var frm=new MapWindow(args[0],int.Parse(args[1]));Application.Run(frm);return frm.result;
 }
}
