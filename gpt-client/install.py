"""EFT Tactical Map installation controller. Uses the bundled Python runtime."""
from pathlib import Path, PurePosixPath
import os, sys, shutil, struct, tempfile, traceback, zipfile, uuid, time
SOURCE=Path(__file__).resolve().parent
VERSION="1.3.2-beta6"
LOG=Path(tempfile.gettempdir())/"EFT-Tactical-Map-Setup.log"
APP="EFT Tactical Map"
def log(message):
    with LOG.open("a",encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S")+" "+str(message)+"\n")
def existing_app(p):
    return (p/"client.py").is_file() and (p/"assets/maps.json").is_file()
def same_name(p):
    return p.name.casefold() in {n.casefold() for n in (APP,APP+" Batch","EFT-North","EFT-North-Batch")}
def verify_destination(raw,source=SOURCE):
    if not str(raw).strip(): raise ValueError("请选择安装目录。")
    p=Path(str(raw).strip().strip('"')).expanduser()
    if not p.is_absolute(): raise ValueError("请输入完整的绝对路径。")
    p=p.resolve()
    if p==Path(p.anchor): raise ValueError("不能安装到磁盘根目录。")
    if p==source or source in p.parents or p in source.parents:
        raise ValueError("安装目录必须与安装文件所在目录分开。")
    if p.exists() and (not p.is_dir() or (any(p.iterdir()) and not (same_name(p) or existing_app(p)))):
        raise ValueError("请选择空目录、同名 EFT Tactical Map 目录或已有安装目录。")
    return p
def payload_files(source,stage):
    if (source/"payload.zip").is_file():
        with zipfile.ZipFile(source/"payload.zip") as z:
            if (bad:=z.testzip()):raise ValueError("安装包校验失败: "+bad)
            for ent in z.infolist():
                name=PurePosixPath(ent.filename)
                if name.is_absolute() or ".." in name.parts or "\\" in ent.filename or ":" in ent.filename or not name.parts or name.parts[0]=="profile":
                    raise ValueError("Invalid package entry: "+ent.filename)
                if ent.is_dir():continue
                out=stage.joinpath(*name.parts)
                out.parent.mkdir(parents=True,exist_ok=True)
                with z.open(ent) as f,out.open("wb") as g:shutil.copyfileobj(f,g)
        shutil.copytree(source/"runtime",stage/"runtime")
    else:
        for name in ["assets","runtime"]:
            shutil.copytree(source/name,stage/name)
        for f in source.iterdir():
            if f.is_file() and f.name in ["client.py","atlas.py","index.html","Shell.cs","EFT Tactical Map.exe","Readme.txt","Start.bat","Open.bat","Start-Edge.bat","Uninstall.exe","Install-Batch.bat","install.py"]:
                shutil.copy2(f,stage/f.name)
    for name in ["client.py","atlas.py","index.html","assets/maps.json","assets/tasks.json","runtime/python.exe","runtime/pythonw.exe","runtime/python313.dll","runtime/python313.zip","EFT Tactical Map.exe"]:
        if not (stage/name).is_file():raise ValueError("Missing file: "+name)
def install_files(dest,source=SOURCE):
    dest=verify_destination(dest,source)
    dest.parent.mkdir(parents=True,exist_ok=True)
    # A same-name but not-yet-recognized directory may contain personal files.
    # Preserve any colliding originals in a separate backup after a successful install.
    preserve_originals=dest.is_dir() and not existing_app(dest)
    with tempfile.TemporaryDirectory(prefix="EFT-install-",dir=dest.parent) as work:
        stage=Path(work)/"new";stage.mkdir()
        backup=Path(work)/"old";backup.mkdir()
        payload_files(source,stage)
        dest.mkdir(exist_ok=True)
        replaced=[]
        try:
            for f in sorted(stage.rglob("*")):
                if not f.is_file():continue
                rel=f.relative_to(stage);target=dest/rel
                # Avoid writing through a redirect in an old install.
                if not target.resolve().is_relative_to(dest):raise ValueError("Unsafe destination: "+str(target))
                target.parent.mkdir(parents=True,exist_ok=True)
                old=backup/rel
                had=target.exists()
                if target.is_symlink() or (had and not target.is_file()):
                    raise ValueError("安装文件与现有目录或链接冲突: "+str(target))
                if had:
                    old.parent.mkdir(parents=True,exist_ok=True)
                    os.replace(target,old)
                replaced.append((target,old,had))
                os.replace(f,target)
            if preserve_originals and any(had for _,_,had in replaced):
                saved=dest.parent/(dest.name+" - preinstall backup "+uuid.uuid4().hex[:8])
                os.replace(backup,saved)
                try:log("Original same-name files backed up: "+str(saved))
                except OSError:pass
        except Exception:
            for target,old,had in reversed(replaced):
                if target.exists():target.unlink()
                if had:os.replace(old,target)
            raise
    return dest
def default_path(batch=False):
    base=Path(os.environ.get("LOCALAPPDATA",Path.home()))/"Programs"
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r"Software\Microsoft\Windows\CurrentVersion\Uninstall\EFTNorth"+("Batch" if batch else "")) as k:
            old=Path(winreg.QueryValueEx(k,"InstallLocation")[0])
            if (old/"client.py").is_file() and (old/"assets/maps.json").is_file():return old
    except OSError:pass
    legacy=base/("EFT-North-Batch" if batch else "EFT-North")
    return legacy if (legacy/"client.py").is_file() else base/("EFT Tactical Map Batch" if batch else APP)
def windows():
    import ctypes as c
    from ctypes import wintypes as w
    user=c.WinDLL("user32",use_last_error=True); kernel=c.WinDLL("kernel32",use_last_error=True)
    shell=c.WinDLL("shell32",use_last_error=True); ole=c.OleDLL("ole32")
    P=c.c_void_p; I=c.c_ssize_t; U=c.c_size_t; W=c.c_wchar_p
    def bind(d,n,r,*args):
        f=getattr(d,n);f.restype=r;f.argtypes=args;return f
    mb=bind(user,"MessageBoxW",c.c_int,P,W,W,w.UINT)
    def alert(message,flags=0x40,hwnd=None):return mb(hwnd,str(message),APP+" - 安装",flags)
    def select_directory(hwnd):
        class BI(c.Structure):
            _fields_=[("owner",P),("root",P),("display",W),("title",W),("flags",w.UINT),("callback",P),("lparam",I),("image",c.c_int)]
        b=c.create_unicode_buffer(260); bi=BI(hwnd,None,c.cast(b,W),"选择安装目录（可新建文件夹）",0x41,None,0,0)
        browse=bind(shell,"SHBrowseForFolderW",P,c.POINTER(BI))
        getpath=bind(shell,"SHGetPathFromIDListW",w.BOOL,P,W)
        free=bind(ole,"CoTaskMemFree",None,P)
        pidl=browse(c.byref(bi))
        if pidl:
            try:
                if getpath(pidl,b):return b.value
            finally:free(pidl)
    def dialog(default):
        def ws(s):return s.encode("utf-16-le")+b"\0\0"
        children=[]
        def item(klass,label,ident,x,y,width,height,extra=0):
            style=0x50000000|extra
            children.append((style,klass,label,ident,x,y,width,height))
        item(0x82,"安装 EFT Tactical Map "+VERSION,100,10,10,300,13)
        item(0x82,"请选择安装目录。升级会保留原有用户配置。",101,10,28,300,13)
        item(0x81,"",102,10,48,235,15,0x00810080)
        item(0x80,"浏览…",103,251,48,59,15,0x10000)
        item(0x80,"创建桌面快捷方式",104,10,76,250,13,0x10003)
        item(0x80,"创建开始菜单快捷方式",105,10,93,250,13,0x10003)
        item(0x82,"安装前请关闭旧版客户端。",106,10,115,300,12)
        item(0x80,"安装",1,191,137,56,17,0x10001)
        item(0x80,"取消",2,254,137,56,17,0x10000)
        t=bytearray(struct.pack("<IIHhhhh",0x80c808c0,8,len(children),0,0,320,165))
        t+=b"\0\0\0\0"+ws(APP+" - 安装")+struct.pack("<H",9)+ws("Microsoft YaHei UI")
        for style,klass,label,ident,x,y,width,height in children:
            t+=b"\0"*((-len(t))%4)
            t+=struct.pack("<IIhhhhH",style,0,x,y,width,height,ident)+struct.pack("<HH",0xffff,klass)+ws(label)+b"\0\0"
        buf=c.create_string_buffer(bytes(t))
        settext=bind(user,"SetDlgItemTextW",w.BOOL,P,c.c_int,W)
        gettext=bind(user,"GetDlgItemTextW",w.UINT,P,c.c_int,W,c.c_int)
        send=bind(user,"SendDlgItemMessageW",I,P,c.c_int,w.UINT,U,I)
        end=bind(user,"EndDialog",w.BOOL,P,I)
        DLG=c.WINFUNCTYPE(I,P,w.UINT,U,I)
        result=[]
        @DLG
        def callback(hwnd,msg,wp,lp):
            try:
                if msg==0x110:
                    settext(hwnd,102,str(default))
                    send(hwnd,104,0xf1,1,0);send(hwnd,105,0xf1,1,0)
                    return 1
                if msg==0x111:
                    ident=wp&0xffff
                    if ident==103:
                        got=select_directory(hwnd)
                        if got:settext(hwnd,102,got)
                        return 1
                    if ident==2:end(hwnd,0);return 1
                    if ident==1:
                        b=c.create_unicode_buffer(4096);gettext(hwnd,102,b,len(b))
                        try:dest=verify_destination(b.value)
                        except Exception as ex:alert(ex,0x30,hwnd);return 1
                        result.append((dest,send(hwnd,104,0xf0,0,0)==1,send(hwnd,105,0xf0,0,0)==1))
                        end(hwnd,1);return 1
                if msg==0x10:end(hwnd,0);return 1
            except Exception:
                log(traceback.format_exc());alert("安装窗口出错，请查看日志。",0x10,hwnd);end(hwnd,-2);return 1
            return 0
        inst=bind(kernel,"GetModuleHandleW",P,W)(None)
        dialogbox=bind(user,"DialogBoxIndirectParamW",I,P,P,P,DLG,I)
        rv=dialogbox(inst,c.cast(buf,P),None,callback,0)
        if rv<0:raise OSError("DialogBox failed: "+str(c.get_last_error()))
        return result[0] if result else None
    def link(dest,folder):
        class GUID(c.Structure):
            _fields_=[("b",c.c_ubyte*16)]
        def guid(s):return GUID.from_buffer_copy(uuid.UUID(s).bytes_le)
        def method(obj,i,restype,*args):
            vt=c.cast(obj,c.POINTER(c.POINTER(P))).contents
            return c.WINFUNCTYPE(restype,P,*args)(vt[i])
        def check(hr):
            if hr<0:raise OSError("COM HRESULT "+hex(hr&0xffffffff))
        link=P();persist=P()
        cls=guid("00021401-0000-0000-C000-000000000046")
        iid=guid("000214f9-0000-0000-C000-000000000046")
        ip=guid("0000010b-0000-0000-C000-000000000046")
        cocreate=bind(ole,"CoCreateInstance",c.c_long,c.POINTER(GUID),P,w.DWORD,c.POINTER(GUID),c.POINTER(P))
        check(cocreate(c.byref(cls),None,1,c.byref(iid),c.byref(link)))
        try:
            check(method(link,20,c.c_long,W)(link,str(dest/"EFT Tactical Map.exe")))
            check(method(link,9,c.c_long,W)(link,str(dest)))
            check(method(link,7,c.c_long,W)(link,APP))
            check(method(link,17,c.c_long,W,c.c_int)(link,str(dest/"assets/TacticalMap.ico"),0))
            check(method(link,0,c.c_long,c.POINTER(GUID),c.POINTER(P))(link,c.byref(ip),c.byref(persist)))
            try:
                check(method(persist,6,c.c_long,W,w.BOOL)(persist,str(folder/(APP+".lnk")),True))
            finally:method(persist,2,w.ULONG)(persist)
        finally:method(link,2,w.ULONG)(link)
    def shortcut(dest,csidl):
        b=c.create_unicode_buffer(260)
        f=bind(shell,"SHGetFolderPathW",c.c_long,P,c.c_int,P,w.DWORD,W)
        hr=f(None,csidl,None,0,b)
        if hr!=0:raise OSError("Cannot locate shortcut folder "+str(hr))
        link(dest,Path(b.value))
    return alert,dialog,shortcut,ole
def register(dest):
    import winreg
    dest=Path(dest).resolve()
    uninstall=dest/"Uninstall.exe"
    if not uninstall.is_file():raise FileNotFoundError(str(uninstall))
    batch="--batch" in sys.argv
    base=r"Software\Microsoft\Windows\CurrentVersion\Uninstall\EFTNorth"
    path=base+("Batch" if batch else "")
    alternate=base+("" if batch else "Batch")
    root=winreg.HKEY_CURRENT_USER
    flags=winreg.KEY_WOW64_64KEY
    values={
        "DisplayName":APP+(" Batch" if batch else ""),
        "DisplayVersion":VERSION,"Publisher":APP,
        "InstallLocation":str(dest),"InstallDate":time.strftime("%Y%m%d"),
        "DisplayIcon":'"'+str(dest/"EFT Tactical Map.exe")+'",0',
        "UninstallString":'"'+str(uninstall)+'"',
        "NoModify":1,"NoRepair":1,
    }
    with winreg.CreateKeyEx(root,path,0,flags|winreg.KEY_SET_VALUE|winreg.KEY_QUERY_VALUE) as k:
        for name in ("SystemComponent","NoRemove","ParentKeyName","ParentDisplayName","WindowsInstaller"):
            try:winreg.DeleteValue(k,name)
            except FileNotFoundError:pass
        for name,val in values.items():
            winreg.SetValueEx(k,name,0,winreg.REG_SZ if isinstance(val,str) else winreg.REG_DWORD,val)
    with winreg.OpenKey(root,path,0,flags|winreg.KEY_QUERY_VALUE) as k:
        for name,val in values.items():
            if winreg.QueryValueEx(k,name)!=(val,winreg.REG_SZ if isinstance(val,str) else winreg.REG_DWORD):
                raise OSError("Windows 卸载信息校验失败 "+name)
    log("Uninstall entry verified HKCU "+path)
    try:
        with winreg.OpenKey(root,alternate,0,flags|winreg.KEY_QUERY_VALUE) as k:
            same=Path(winreg.QueryValueEx(k,"InstallLocation")[0])==dest
        if same:winreg.DeleteKeyEx(root,alternate,flags,0)
    except FileNotFoundError:pass

def main():
    log("=== "+VERSION+" start ===")
    alert,dialog,shortcut,ole=windows()
    # STA is needed by the native folder picker and shell links.
    ole.CoInitializeEx(None,2)
    try:
        selection=dialog(default_path("--batch" in sys.argv))
        if not selection:log("Cancelled");return 0
        dest,desktop,menu=selection;log("Destination: "+str(dest))
        try:install_files(dest)
        except Exception as ex:
            log(traceback.format_exc());alert("安装失败。请确认客户端已关闭、目录可写，并查看：\n"+str(LOG)+"\n\n"+str(ex),0x10);return 1
        warnings=[]
        for enabled,folder in [(desktop,0x10),(menu,0x02)]:
            if enabled:
                try:shortcut(dest,folder)
                except Exception:
                    log(traceback.format_exc());warnings.append("快捷方式创建失败")
        try:register(dest)
        except Exception:
            log(traceback.format_exc())
            alert("程序文件已安装，但 Windows 卸载列表注册失败。可直接运行 "+str(dest/"Uninstall.exe")+"。日志见 "+str(LOG),0x30)
            return 1
        log("Files installed successfully; warnings: "+str(warnings))
        alert("安装完成。\n"+str(dest/"EFT Tactical Map.exe")+("\n"+"；".join(warnings)+"。详见日志。" if warnings else ""))
        return 0
    finally:ole.CoUninitialize()
if __name__=="__main__":
    try:sys.exit(main())
    except Exception:
        try:log(traceback.format_exc())
        except Exception:pass
        try:windows()[0]("安装程序异常。错误记录：\n"+str(LOG),0x10)
        except Exception:pass
        sys.exit(1)
