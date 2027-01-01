#if OVERLAY
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Runtime.InteropServices;
[assembly: System.Reflection.AssemblyTitle("EFT Tactical Map")]
[assembly: System.Reflection.AssemblyVersion("1.3.1.3")]
[assembly: System.Reflection.AssemblyInformationalVersion("1.3.1-beta3")]

class Pane:Form {
 public bool Through;
 public Action<Graphics> Render;
 public Pane(){
  AutoScaleMode=AutoScaleMode.None; FormBorderStyle=FormBorderStyle.None;
  ShowInTaskbar=false; StartPosition=FormStartPosition.Manual; DoubleBuffered=true;
  BackColor=Color.FromArgb(26,30,38); ForeColor=Color.White;
  Font=new Font("Microsoft YaHei UI",13,FontStyle.Regular,GraphicsUnit.Pixel);
 }
 protected override bool ShowWithoutActivation{get{return true;}}
 protected override CreateParams CreateParams{
  get{CreateParams cp=base.CreateParams;cp.ExStyle|=0x80;
   if(Through)cp.ExStyle|=0x80020;
   return cp;}
 }
 [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int Style(IntPtr h,int n);
 [DllImport("user32.dll",EntryPoint="SetWindowLongW")] static extern int Style(IntPtr h,int n,int s);
 public void Pin(bool value){
  Through=value;
  if(IsHandleCreated && Environment.OSVersion.Platform==PlatformID.Win32NT){
   int s=Style(Handle,-20);
   Style(Handle,-20,value?s|0x80020:s&~0x20);
  }
 }
 public static GraphicsPath Round(float x,float y,float w,float h,float r){
  var path=new GraphicsPath();float d=Math.Min(2*r,Math.Min(w,h));
  if(w==h && d==w)path.AddEllipse(x,y,w,h);
  else{
   path.AddArc(x,y,d,d,180,90);path.AddArc(x+w-d,y,d,d,270,90);
   path.AddArc(x+w-d,y+h-d,d,d,0,90);path.AddArc(x,y+h-d,d,d,90,90);
  }
  path.CloseFigure();return path;
 }
 public void Shape(int w,int h,int radius){
  ClientSize=new Size(w,h);
  using(var p=Round(0,0,w,h,radius))Region=new Region(p);
  Invalidate();
 }
 protected override void OnPaint(PaintEventArgs e){
  if(Region!=null)e.Graphics.SetClip(Region,CombineMode.Intersect);
  e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
  if(Render!=null)Render(e.Graphics);
 }
}

class Mini:Pane {
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
 readonly Pane bar=new Pane(),panel=new Pane(),notice=new Pane();
 readonly Timer tick=new Timer();
 readonly ToolTip tip=new ToolTip();
 readonly string prefs=Path.Combine(Application.StartupPath,"overlay.ini");
 int size=320,alpha=85,zoom=0,slide=-1,hover=-1;
 bool square=false,top=true,follow=true,locked=false,drag=false,compact=false,offline=false;
 Point anchor,origin;
 Bitmap picture;
 readonly System.Diagnostics.Stopwatch clock=System.Diagnostics.Stopwatch.StartNew();
 readonly bool motion=SystemInformation.IsMenuAnimationEnabled;
 long lastActive,lastTick;
 bool settingsOpen,changingOrder,leaving;
 double expansion=1,settingsAmount=0,visibility=0,topAmount,followAmount,shapeAmount;
 int corner;
 static double Smooth(double t){return t*t*(3-2*t);}
 double Step(double v,bool on,double delta,double duration){
  if(!motion)return on?1:0;
  return on?Math.Min(1,v+delta/duration):Math.Max(0,v-delta/duration);
 }
 void ApplyOrder(){
  changingOrder=true;
  try{
   foreach(Pane w in new Pane[]{this,bar,panel,notice})if(w.TopMost!=top)w.TopMost=top;
   if(settingsOpen&&panel.Visible)panel.BringToFront();
  }finally{changingOrder=false;}
 }
 void AdjustShape(int n){
  int r=(int)Math.Round((n/2.0+1)*(1-Smooth(shapeAmount))+28*Smooth(shapeAmount));
  if(corner==r&&Width==n&&Height==n)return;
  corner=r;Shape(n,n,r);
 }
 void Settings(bool value){
  if(settingsOpen==value)return;
  settingsOpen=value;
  Wake();bar.Invalidate();
  if(value){
   Place(false);
   if(!panel.Visible){panel.Opacity=motion?.03:.98;panel.Show();}
   panel.BringToFront();panel.Activate();
  }
 }
 void ExitMini(){
  if(leaving)return;
  leaving=true;Settings(false);notice.Hide();tick.Interval=16;
  if(!motion||visibility<=0)Close();
 }
 static int Bound(int x,int lo,int hi){return Math.Max(lo,Math.Min(x,hi));}
 static int Flag(bool b){return b?1:0;}
 static void Send(string msg){Console.Out.WriteLine(msg);Console.Out.Flush();}
 static Color blue=Color.FromArgb(10,132,255),soft=Color.FromArgb(183,196,216);
 static void Fill(Graphics g,Color color,int x,int y,int w,int h,int r){
  if(w<1||h<1)return;
  using(var b=new SolidBrush(color))using(var path=Round(x,y,w,h,r))g.FillPath(b,path);
 }
 void LabelAt(Graphics g,string text,int x,int y,int w,int h,Color col){
  TextRenderer.DrawText(g,text,Font,new Rectangle(x,y,w,h),col,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPadding);
 }
 void ReadPrefs(){
  var a=Screen.PrimaryScreen.WorkingArea;Location=new Point(a.Right-352,a.Top+65);
  try{
   int[] t=Array.ConvertAll(File.ReadAllText(prefs).Trim().Split(','),int.Parse);
   if(t.Length!=9)return;
   Location=new Point(t[0],t[1]);size=Bound(t[2],180,800);alpha=Bound(t[3],10,100);
   square=t[4]==1;locked=t[5]==1;follow=t[6]==1;top=t[7]==1;zoom=Bound(t[8],-32,56);
  }catch{}
 }
 void SavePrefs(){
  try{File.WriteAllText(prefs,String.Join(",",new int[]{Left,Top,size,alpha,Flag(square),Flag(locked),Flag(follow),Flag(top),zoom}));}catch{}
 }
 void State(){Send("view "+Width+" "+zoom+" "+Flag(follow));}
 void Place(bool resize){
  Rectangle b=Screen.FromPoint(new Point(Left+Width/2,Top+Height/2)).WorkingArea;
  if(resize){
   int n=Math.Min(size,Math.Min(b.Width,b.Height-54));
   AdjustShape(n);
   Opacity=Math.Max(.01,alpha/100.0*Smooth(visibility));Pin(locked);
   ApplyOrder();
  }
  Location=new Point(Bound(Left,b.Left,b.Right-Width),Bound(Top,b.Top,b.Bottom-Height-52));
  bar.Location=new Point(Left+(Width-bar.Width)/2,Bottom+6);
  if(slide<0){
   int x=Right+10;
   if(x+panel.Width>b.Right)x=Left-10-panel.Width;
   if(x<b.Left)x=Left+(Width-panel.Width)/2;
   panel.Location=new Point(Bound(x,b.Left,b.Right-panel.Width),Bound(Top,b.Top,b.Bottom-panel.Height));
  }
  notice.Location=new Point(Bound(Left+(Width-notice.Width)/2,b.Left,b.Right-notice.Width),Top+(Height-notice.Height)/2);
 }
 void Wake(){
  lastActive=clock.ElapsedMilliseconds;
  if(tick.Enabled&&expansion<1)tick.Interval=16;
 }
 void Fade(){
  long now=clock.ElapsedMilliseconds;
  double delta=Math.Max(1,Math.Min(50,now-lastTick));lastTick=now;
  if(drag||settingsOpen||notice.Visible||bar.Bounds.Contains(Cursor.Position)||(!locked&&Bounds.Contains(Cursor.Position)))Wake();
  bool show=now-lastActive<2000;
  double oldVis=visibility;
  visibility=Step(visibility,!leaving,delta,leaving?145:220);
  if(leaving&&visibility<=0){Close();return;}
  if(oldVis!=visibility){
   Opacity=Math.Max(.01,alpha/100.0*Smooth(visibility));Pin(locked);
  }
  double oldExp=expansion;
  expansion=Step(expansion,show,delta,show?165:225);
  if(oldExp!=expansion){
   double v=Smooth(expansion);
   compact=v<.45;
   int w=64+2*(int)Math.Round(56*v),h=14+2*(int)Math.Round(15*v);
   if(bar.Width!=w||bar.Height!=h){
    bar.Shape(w,h,h/2);
    bar.Location=new Point(Left+(Width-w)/2,Bottom+6);
   }
   if(compact)hover=-1;
   bar.Invalidate();
  }
  if(oldVis!=visibility||oldExp!=expansion){
   double a=Smooth(expansion);
   bar.Opacity=Math.Max(.01,Smooth(visibility)*(.73+.24*a-.44*Math.Sin(Math.PI*a)));
  }
  double prev=settingsAmount;
  settingsAmount=Step(settingsAmount,settingsOpen,delta,settingsOpen?160:115);
  if(prev!=settingsAmount||(!settingsOpen&&panel.Visible)){
   if(settingsAmount==0)panel.Hide();
   else panel.Opacity=.02+.96*Smooth(settingsAmount);
  }
  double a0=topAmount,a1=followAmount,a2=shapeAmount;
  topAmount=Step(topAmount,top,delta,155);
  followAmount=Step(followAmount,follow,delta,155);
  shapeAmount=Step(shapeAmount,square,delta,210);
  if(shapeAmount!=a2)AdjustShape(Width);
  if(a0!=topAmount||a1!=followAmount||a2!=shapeAmount)panel.Invalidate();
  bool moving=visibility!=1||leaving||expansion!=Flag(show)||settingsAmount!=Flag(settingsOpen)
    ||topAmount!=Flag(top)||followAmount!=Flag(follow)||shapeAmount!=Flag(square);
  int rate=moving?16:50;
  if(tick.Interval!=rate)tick.Interval=rate;
 }
 void PaintMap(Graphics g){
  if(picture!=null)g.DrawImage(picture,ClientRectangle);
  else LabelAt(g,"正在加载地图…",0,0,Width,Height,soft);
  using(var outline=Round(1,1,Width-2,Height-2,Math.Max(1,corner-1)))
  using(var edge=new Pen(Color.FromArgb(115,211,232,255),1.5f))g.DrawPath(edge,outline);
 }
 void PaintBar(Graphics g){
  if(compact){Fill(g,soft,bar.Width/2-18,bar.Height/2-2,36,4,2);return;}
  g.ScaleTransform(bar.Width/176f,bar.Height/44f);
  for(int i=0;i<4;i++){
   int x=22+i*44;
   if(i==2&&locked||i==1&&settingsOpen)Fill(g,blue,x-17,5,34,34,17);
   else if(i==hover)Fill(g,Color.FromArgb(60,68,80),x-17,5,34,34,17);
   using(var p=new Pen(i==0&&locked?Color.Gray:Color.White,2)){
    p.StartCap=p.EndCap=LineCap.Round;
    if(i==0){for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b+=2)g.FillEllipse(locked?Brushes.Gray:Brushes.White,x+b*4-2,20+a*7,4,4);}
    if(i==1){for(int a=-1;a<=1;a++){int y=22+a*7;g.DrawLine(p,x-9,y,x+9,y);g.FillEllipse(Brushes.White,x+(a==0?4:-4)-3,y-3,6,6);}}
    if(i==2){g.DrawLine(p,x-6,13,x+6,13);g.DrawLines(p,new Point[]{new Point(x-4,13),new Point(x-4,20),new Point(x-8,24),new Point(x+8,24),new Point(x+4,20),new Point(x+4,13)});g.DrawLine(p,x,24,x,32);}
    if(i==3){g.DrawRectangle(p,x-9,15,18,14);g.DrawLines(p,new Point[]{new Point(x-5,23),new Point(x-5,19),new Point(x-1,19)});g.DrawLine(p,x-5,19,x+4,26);}
   }
  }
 }
 void PaintPanel(Graphics g){
  LabelAt(g,"浮窗设置",14,10,68,28,Color.White);LabelAt(g,"×",230,6,34,34,soft);
  string[] names={"地图不透明度","窗口大小","地图缩放"};
  string[] vals={alpha+"%",size+" px",Math.Round(Math.Pow(2,zoom/8.0)*100)+"%"};
  int[] val={(alpha-10)*220/90,(size-180)*220/620,(zoom+32)*220/88};
  for(int i=0;i<3;i++){
   int y=42+50*i;
   LabelAt(g,names[i],12,y,94,21,soft);LabelAt(g,vals[i],171,y,90,21,Color.White);
   Fill(g,Color.FromArgb(65,75,89),24,y+30,220,5,3);Fill(g,blue,24,y+30,val[i],5,3);
   g.FillEllipse(Brushes.White,17+val[i],y+25,15,15);
  }
  Fill(g,Color.FromArgb(45,50,60),18,194,232,32,16);Fill(g,blue,18+(int)Math.Round(116*Smooth(shapeAmount)),194,116,32,16);
  LabelAt(g,"圆形",18,194,116,32,Color.White);LabelAt(g,"圆角方形",134,194,116,32,Color.White);
  for(int i=0;i<2;i++){
   double on=Smooth(i==0?topAmount:followAmount);int y=237+i*34;
   LabelAt(g,i==0?"窗口置顶":"跟随玩家",14,y,72,24,Color.White);
   Fill(g,Color.FromArgb(70-(int)(60*on),78+(int)(54*on),90+(int)(165*on)),208,y,42,24,12);g.FillEllipse(Brushes.White,211+(int)Math.Round(18*on),y+3,18,18);
  }
 }
 void Adjust(int x){
  int v=Bound(x-24,0,220);
  if(slide==0){alpha=10+(v*90+110)/220;Opacity=alpha/100.0;Pin(locked);}
  if(slide==1){size=180+(v*620+110)/220;Place(true);State();}
  if(slide==2){zoom=(v*88+110)/220-32;State();}
  panel.Invalidate();
 }
 void Options(MouseEventArgs e){
  if(e.Button!=MouseButtons.Left)return;
  if(!settingsOpen)return;
  if(e.Y<40&&e.X>220){Settings(false);return;}
  for(int i=0;i<3;i++)if(Math.Abs(e.Y-74-50*i)<16){slide=i;panel.Capture=true;Adjust(e.X);return;}
  if(e.Y>=194&&e.Y<=226)square=e.X>=134;
  else if(e.Y>=233&&e.Y<267){top=!top;ApplyOrder();}
  else if(e.Y>=267&&e.Y<=302){follow=!follow;State();}
  else return;
  tick.Interval=16;panel.Invalidate();SavePrefs();
 }
 void Receive(string line){
  if(line==null){ExitMini();return;}
  if(leaving)return;
  if(line=="find"){
   Rectangle b=Screen.PrimaryScreen.WorkingArea;
   Location=new Point(b.Left+(b.Width-Width)/2,b.Top+(b.Height-Height-52)/2);
   Place(true);Wake();BringToFront();bar.BringToFront();SavePrefs();return;
  }
  if(line=="online"){offline=false;notice.Hide();return;}
  if(line=="offline"){
   if(!offline){notice.Show();notice.BringToFront();}
   offline=true;return;
  }
  if(line.StartsWith("image ")){
   using(var mem=new MemoryStream(Convert.FromBase64String(line.Substring(6))))
   using(var img=Image.FromStream(mem)){
    var old=picture;picture=new Bitmap(img);

    if(old!=null)old.Dispose();Invalidate();
   }
  }
 }
 void Listen(){
  try{
   while(true){
    string s=Console.ReadLine();
    Invoke(new Action(delegate{Receive(s);}));
    if(s==null)return;
   }
  }catch{if(!IsDisposed&&IsHandleCreated)BeginInvoke(new Action(Close));}
 }
 public Mini(){
  Text="EFT Tactical Map";ReadPrefs();topAmount=Flag(top);followAmount=Flag(follow);shapeAmount=Flag(square);
  Render=PaintMap;bar.Render=PaintBar;panel.Render=PaintPanel;
  bar.Shape(176,44,22);panel.Shape(268,310,22);notice.Shape(228,120,22);
  panel.Opacity=.98;bar.Opacity=.01;notice.Opacity=.99;
  notice.Render=delegate(Graphics g){
   LabelAt(g,"连接超时",0,12,228,24,Color.FromArgb(255,145,145));
   LabelAt(g,"正在每 3 秒自动重试",0,40,228,22,soft);
   Fill(g,blue,48,73,132,32,16);LabelAt(g,"知道了",48,73,132,32,Color.White);
  };
  notice.MouseDown+=delegate(object o,MouseEventArgs e){if(e.Y>=70&&e.X>44&&e.X<184)notice.Hide();};
  bar.VisibleChanged+=delegate{bar.Invalidate();};panel.VisibleChanged+=delegate{bar.Invalidate();};
  bar.MouseEnter+=delegate{Wake();};
  bar.MouseMove+=delegate(object o,MouseEventArgs e){
   if(drag){
    Point pt=Cursor.Position;Location=new Point(origin.X+pt.X-anchor.X,origin.Y+pt.Y-anchor.Y);
    Place(false);return;
   }
   int i=Bound(e.X*4/bar.Width,0,3);
   if(i!=hover){
    hover=i;bar.Invalidate();bar.Cursor=i==0&&!locked?Cursors.SizeAll:Cursors.Hand;
    tip.SetToolTip(bar,new string[]{locked?"解除固定后可拖动":"拖动浮窗","浮窗设置",locked?"解除固定":"固定并穿透鼠标","退出浮窗模式"}[i]);
   }
  };
  bar.MouseLeave+=delegate{hover=-1;bar.Invalidate();};
  bar.MouseDown+=delegate(object o,MouseEventArgs e){
   if(e.Button!=MouseButtons.Left||compact)return;
   Wake();int i=Bound(e.X*4/bar.Width,0,3);
   if(i!=1)Settings(false);
   if(i==0&&!locked){drag=true;bar.Capture=true;anchor=Cursor.Position;origin=Location;}
   if(i==1)Settings(!settingsOpen);
   if(i==2){locked=!locked;Pin(locked);SavePrefs();hover=-1;bar.Invalidate();}
   if(i==3)ExitMini();
  };
  bar.MouseUp+=delegate{drag=false;bar.Capture=false;SavePrefs();};
  bar.MouseCaptureChanged+=delegate{if(!bar.Capture)drag=false;};
  panel.MouseDown+=delegate(object o,MouseEventArgs e){Options(e);};
  panel.MouseMove+=delegate(object o,MouseEventArgs e){if(slide>=0)Adjust(e.X);};
  panel.MouseUp+=delegate{bool moved=slide==1;slide=-1;panel.Capture=false;if(moved)Place(false);SavePrefs();};
  panel.MouseCaptureChanged+=delegate{if(!panel.Capture)slide=-1;};
  panel.Deactivate+=delegate{
   // Toggling TopMost can transiently deactivate an owned window.
   if(!settingsOpen||changingOrder||slide>=0||panel.Capture||leaving)return;
   Point pt=Cursor.Position;
   if(panel.Bounds.Contains(pt)||bar.Bounds.Contains(pt)||notice.Visible)return;
   Settings(false);
  };
  MouseDown+=delegate{Settings(false);};
  MouseWheel+=delegate(object o,MouseEventArgs e){if(!locked){zoom=Bound(zoom+Math.Sign(e.Delta)*2,-32,56);State();panel.Invalidate();SavePrefs();}};
  MouseEnter+=delegate{Wake();};
  bar.FormClosing+=delegate(object o,FormClosingEventArgs e){if(e.CloseReason==CloseReason.UserClosing){e.Cancel=true;BeginInvoke(new Action(Close));}};
  foreach(Pane child in new Pane[]{panel,notice}){
   child.FormClosing+=delegate(object o,FormClosingEventArgs e){if(e.CloseReason==CloseReason.UserClosing){e.Cancel=true;if(o==panel)Settings(false);else ((Pane)o).Hide();}};
  }
  Shown+=delegate{
   bar.Owner=this;panel.Owner=this;notice.Owner=this;
   Place(true);bar.Show();State();Wake();
   var reader=new System.Threading.Thread(Listen);reader.IsBackground=true;reader.Start();
   lastTick=clock.ElapsedMilliseconds;tick.Interval=16;tick.Tick+=delegate{Fade();};tick.Start();
  };
  FormClosed+=delegate{tick.Dispose();tip.Dispose();SavePrefs();if(picture!=null)picture.Dispose();};
  Place(true);
 }
 [STAThread] static void Main(){
  try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
  Application.EnableVisualStyles();Application.Run(new Mini());
 }
}

#else
using System;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
[assembly: System.Reflection.AssemblyTitle("EFT Tactical Map")]
[assembly: System.Reflection.AssemblyProduct("EFT Tactical Map")]
[assembly: System.Reflection.AssemblyVersion("1.3.1.3")]
[assembly: System.Reflection.AssemblyFileVersion("1.3.1.3")]
[assembly: System.Reflection.AssemblyInformationalVersion("1.3.1-beta3")]
class MapWindow : Form {
 ToolStripMenuItem miniItem=new ToolStripMenuItem("进入浮窗模式");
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
  view.CreationProperties=new CoreWebView2CreationProperties();
  view.CreationProperties.AdditionalBrowserArguments="--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
  view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;Controls.Add(view);
  tray.Text=Text;Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath)??SystemIcons.Application;tray.Icon=Icon;tray.Visible=true;
  tray.ContextMenuStrip=new ContextMenuStrip();
  tray.ContextMenuStrip.Items.Add("显示地图",null,delegate{RestoreMap();});
  miniItem.Click+=delegate{
   if(!ready||busy||view.CoreWebView2==null)return;
   if(miniItem.Text=="退出浮窗模式")RestoreMap();
   view.CoreWebView2.PostWebMessageAsString("eftmap:mini:toggle");
  };
  tray.ContextMenuStrip.Items.Add(miniItem);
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
     if(reply=="eftmap:mini:on"){miniItem.Text="退出浮窗模式";return;}
     if(reply=="eftmap:mini:off"){miniItem.Text="进入浮窗模式";RestoreMap();return;}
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
   e.Cancel=true;if(busy)return;busy=true;RestoreMap();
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

#endif
