from atlas import BASE, taskdb, poidb
import os,sys,time,json,math,re,uuid,subprocess,threading,traceback,shutil,stat
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from functools import lru_cache
ROOT=Path(__file__).resolve().parent
def choose_profile(root):
 original=root/'profile'
 def writable(folder):
  folder.mkdir(parents=True,exist_ok=True)
  test=folder/('.probe-'+uuid.uuid4().hex)
  with test.open('xb'):pass
  test.unlink()
 def check(folder):
  writable(folder)
  writable(folder/'shell')
  for file in (folder/'config.json',folder/'address.txt',folder/'shell'/'overlay.ini'):
   if file.exists():
    with file.open('r+b'):pass
 try:
  check(original)
  return original
 except OSError:
  import hashlib
  stamp=hashlib.sha256(os.fsencode(os.path.normcase(str(root)))).hexdigest()[:16]
  candidate=Path(os.getenv('LOCALAPPDATA') or Path.home()/'AppData'/'Local')/'EFT Tactical Map'/stamp/'profile'
  check(candidate)
  for name in ('config.json','catalog-v2.json','shell/overlay.ini'):
   prev=original/name;out=candidate/name
   if not out.exists() and prev.is_file() and not prev.is_symlink():
    try:
     with prev.open('rb') as src,out.open('xb') as dst:shutil.copyfileobj(src,dst)
    except OSError:pass
  return candidate
try:DATA=choose_profile(ROOT)
except OSError:
 if os.name=='nt':
  import ctypes
  ctypes.windll.user32.MessageBoxW(0,'无法写入 profile 或本地用户目录，请解压到可写文件夹再运行。','EFT Tactical Map',16)
 raise
SHELL=DATA/'shell'
def diagnostic(message):
 try:
  path=SHELL/'startup.log'
  with path.open('w' if path.exists() and path.stat().st_size>131072 else 'a',encoding='utf-8',errors='replace') as log:
   log.write(time.strftime('%Y-%m-%d %H:%M:%S ')+message+'\n')
 except OSError:pass
DB=DATA/'config.json'
def read(path,default):
 try:return json.loads(path.read_text('utf-8-sig'))
 except:return default
def save(path,x):
 t=path.with_suffix('.tmp')
 t.write_text(json.dumps(x,ensure_ascii=False),'utf8')
 os.replace(t,path)
if os.name=='nt':import ctypes
cfg=read(DB,None)
if not isinstance(cfg,dict):cfg={}
if 'shots' not in cfg:
 docs=Path.home()/'Documents'
 if os.name=='nt':
  b=ctypes.create_unicode_buffer(1024)
  if not ctypes.windll.shell32.SHGetFolderPathW(None,5|0x4000,None,0,b):docs=Path(b.value)
 cfg['shots']=str(docs/'Escape from Tarkov'/'Screenshots')
if 'logs' not in cfg:
 choices=[Path(r'F:\EFTgame\Escape from Tarkov\Logs'),Path(r'C:\Battlestate Games\EFT\Logs'),Path(r'D:\Battlestate Games\EFT\Logs')]
 cfg['logs']=next((str(p) for p in choices if os.name=='nt' and ctypes.windll.kernel32.GetDriveTypeW(p.anchor)==3 and p.is_dir()),'')
if not cfg.get('id'):cfg['id']=str(uuid.uuid4())
aliases=dict(bigmap='customs',factory4_day='factory',factory4_night='factory',sandbox='ground-zero',sandbox_high='ground-zero',rezervbase='reserve',tarkovstreets='streets-of-tarkov',laboratory='the-lab',labyrinth='the-labyrinth',interchange='interchange',lighthouse='lighthouse',woods='woods',shoreline='shoreline',terminal='terminal',icebreaker='icebreaker',customs='customs',factory='factory',reserve='reserve',labyrinthmap='the-labyrinth')
number=r'[-+]?\d+(?:\.\d+)?'
@lru_cache(maxsize=8192)
def parse(name):
 m=re.search(r'_(%s),\s*(%s),\s*(%s)_(%s),\s*(%s),\s*(%s),\s*(%s)(?:_(%s))?'%((number,)*8),name)
 if not m:return
 x,y,z,a,b,c,d,f=map(float,m.groups('0'))
 if not all(math.isfinite(v) and abs(v)<1e6 for v in (x,y,z,a,b,c,d,f)):return
 return dict(x=x,y=y,z=z,heading=math.degrees(math.atan2(2*(a*c+b*d),1-2*(a*a+b*b)))%360,fov=f,name=name)
LOG_TYPE=r'(application|notifications|backend|traces|errors|network-connection|output|sentry|push-notifications)'
LOG_FILE=re.compile(r'^(?P<prefix>.+?[ _.-])(?P<kind>'+LOG_TYPE+r')(?:_\d+)?\.log$',re.I)
def regular(p,root):
 try:
  return p.is_file() and not p.is_symlink() and not getattr(p,'is_junction',lambda:False)() and p.resolve().is_relative_to(root.resolve()) and not (getattr(p.lstat(),'st_file_attributes',0)&0x400)
 except OSError:return False
def shot_identity(p):
 st=p.stat()
 return dict(name=p.name,ts=st.st_mtime_ns//1000000,identity=str(st.st_mtime_ns)+':'+str(st.st_size)+':'+str(st.st_ino))
def file_identity(p):
 st=p.stat()
 return (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns)
def log_clean_candidates():
 # Only direct files in EFT log sessions; never recurse into another application.
 value=cfg.get('logs','')
 if not value:return []
 root=Path(value).absolute()
 if not root.is_dir() or root.is_symlink() or getattr(root,'is_junction',lambda:False)():return []
 sessions=[root] if root.name.lower().startswith('log_') else []
 if root.name.lower()=='logs':
  sessions.extend(p for p in root.iterdir() if p.is_dir() and p.name.lower().startswith('log_') and not p.is_symlink() and not getattr(p,'is_junction',lambda:False)())
 result=[]
 for session in sessions:
  if not session.resolve().is_relative_to(root.resolve()):continue
  matching=[]
  for p in session.iterdir():
   m=LOG_FILE.fullmatch(p.name)
   if m and regular(p,root):matching.append((p,m))
  # A session must have an application or push-notification log. Other types must
  # share its filename prefix, so arbitrary errors.log and nested files stay untouched.
  prefixes={m['prefix'].casefold() for p,m in matching if m['kind'].lower() in ('application','push-notifications')}
  result.extend(p for p,m in matching if m['prefix'].casefold() in prefixes)
 return sorted(result)
previews={}
def clean_candidates(key):
 return log_clean_candidates() if key=='logs' else files('shots')
def files(key):
 p=Path(cfg[key]).absolute()
 if not cfg[key] or not p.is_dir() or p==Path(p.anchor):return []
 try:
  items=[x for x in (p.glob('*') if key=='shots' else p.glob('**/*.log')) if x.is_file() and not x.is_symlink() and x.resolve().is_relative_to(p.resolve()) and (x.suffix.lower() in ['.png','.jpg','.jpeg'] and parse(x.name) if key=='shots' else re.search(r'(application|notifications|backend|traces|errors|network-connection|output|sentry|push-notifications)(?:_\d+)?\.log$',x.name,re.I))]
  return sorted(items,key=lambda x:x.stat().st_mtime_ns,reverse=True)
 except OSError:return []
aliases.update(factory4_night='night-factory',sandbox_high='ground-zero-21',laboratory_dark='the-lab',sandbox_start='ground-zero')
def events(s):
 # Skip the expensive JSON and quest regex passes on unrelated log chunks.
 if not s.isascii():return parse_events(s)
 lower=s.lower()
 if any(word in lower for word in ('quest','qid','taskid')):return parse_events(s)
 if '{' not in s:return []
 return parse_events(s)
def parse_events(s):
 # Decode one message object at a time. Do not search across notifications.
 out=[]
 for m in re.finditer(r'"(?:message|Message)"\s*:\s*(?=\{)|(?m:^\s*(?=\{))',s):
  try:msg,_=json.JSONDecoder().raw_decode(s,m.end())
  except ValueError:continue
  if not isinstance(msg,dict):continue
  typ=str(msg.get('type',''))
  tid=str(msg.get('templateId','')).split(' ')[0].lower()
  if typ in ('10','11','12') and re.fullmatch(r'[a-f0-9]{24}',tid):out.append((m.start(),tid,typ=='10'))
 for match in re.finditer(r'(?i)\b(quest(?:id|started|accepted|finished|completed|failed)?|qid|taskId)[" :=,|]+([\da-f]{24})\b',s):
  tag=match[1].lower()
  context=s[s.rfind('\n',0,match.start())+1:match.start()]
  state=re.match(r'(?i)[", :|]*status[" :=]+([0-9])',s[match.end():match.end()+35])
  ended=tag in ('questfinished','questcompleted','questfailed') or re.search(r'(?i)quest(?:finished|completed|failed)\b',context) or (state and state[1] in '45')
  out.append((match.start(),match[2].lower(),not ended))
 return [(i,on)for _,i,on in sorted(out)]
indexes={}
_locationPattern=re.compile(r'(?i)(?:location(?:id)?|map(?:name)?|scene|loaded level)[\s":=|]+([a-z_0-9]+)')
def last_location(text):
 # Skip the regex over large, irrelevant ASCII tails. Keep full unicode matching otherwise.
 if text.isascii():
  lower=text.lower()
  if not any(k in lower for k in ('map','location','scene','loaded level')):return None
  # A raid's location most often occurs in its latest lines.
  # A period cannot be inside a location match, unlike a newline.
  cut=text.rfind('.',0,max(0,len(text)-8192))
  if cut>0:
   for v in reversed(list(_locationPattern.finditer(text,cut+1))):
    if v[1].lower() in aliases:return v
 return next((v for v in reversed(list(_locationPattern.finditer(text))) if v[1].lower() in aliases),None)
def scan_logs():
 logs=files('logs')
 stamp=[];loc_events=[]
 active=set();loc='';loc_event=''
 for p in reversed(logs):
  try:
   st=p.stat();marker=(st.st_mtime_ns,st.st_size)
   stamp.append((p.name,st.st_mtime_ns//1000000,st.st_size))
   if p not in indexes or indexes[p][0]!=marker:
    signal='notifications' in p.name.lower()
    with p.open('rb') as f:
     if not signal:f.seek(max(0,st.st_size-4000000))
     s=f.read().decode('utf8','ignore')
    match=last_location(s)
    here=aliases[match[1].lower()] if match else ''
    offset=(0 if signal else max(0,st.st_size-4000000))
    event=str(p.resolve())+':'+str(st.st_ino)+':'+str(offset+len(s[:match.start()].encode('utf8')))+':'+here if match else ''
    indexes[p]=(marker,events(s) if signal or 'application' in p.name.lower() else [],here,event)
   _,items,here,event=indexes[p]
   for i,on in items:(active.add if on else active.discard)(i)
   if here:loc=here;loc_event=event;loc_events.append(event)
  except OSError:continue
 for path in set(indexes)-set(logs):indexes.pop(path,None)
 return dict(stamp=stamp[-20:],loc=loc,locEvent=loc_event,locEvents=loc_events,activeTasks=sorted(active))
_shotsSnapshot=None
_shotsRevision=0
def scan_shots(known=None):
 global _shotsSnapshot,_shotsRevision
 root=Path(cfg['shots']).absolute()
 rows=[]
 if cfg['shots'] and root!=Path(root.anchor):
  try:
   with os.scandir(root) as entries:
    for entry in entries:
     name=entry.name
     if not name.lower().endswith(('.png','.jpg','.jpeg')):continue
     parsed=parse(name)
     if not parsed:continue
     try:
      if not entry.is_file(follow_symlinks=False) or entry.is_symlink():continue
      # DirEntry.stat does not always report Windows file IDs.
      st=os.stat(entry.path,follow_symlinks=False) if os.name=='nt' else entry.stat(follow_symlinks=False)
      if getattr(st,'st_file_attributes',0)&0x400 or not stat.S_ISREG(st.st_mode):continue
      rows.append((st.st_mtime_ns,name,st.st_size,st.st_ino,parsed))
     except OSError:continue
  except OSError:rows=[]
 rows.sort(key=lambda r:r[0],reverse=True)
 current=(root,rows)
 if current!=_shotsSnapshot:
  _shotsSnapshot=current;_shotsRevision+=1
 elif known==_shotsRevision:
  return dict(shotsRevision=_shotsRevision)
 return dict(shots=[dict(parsed,ts=ns//1000000,identity=f'{ns}:{size}:{ino}') for ns,name,size,ino,parsed in rows],shotsRevision=_shotsRevision)
def scan(part=None):
 if part=='shots':return scan_shots()
 if part=='logs':return scan_logs()
 return {**scan_logs(),**scan_shots()}
def catalog_stamp():
 stamps=[]
 for path in (BASE/'maps.json',BASE/'tasks.json',BASE/'poi.json',DATA/'extras.json',DATA/'catalog-v2.json'):
  try:stamps.append(':'.join(map(str,file_identity(path))))
  except OSError:stamps.append('-')
 return '|'.join(stamps)
token=uuid.uuid4().hex
last=time.time()
lock=threading.Lock()
scan_locks={key:threading.Lock() for key in ('logs','shots')}
def api(key,d):
 global last
 if key=='scan':
  last=time.time()
  if d.get('part')=='shots':return scan_shots(d.get('shotsRevision'))
  return scan(d.get('part'))
 if key=='load':
  stamp=catalog_stamp()
  base=dict(shots=[],stamp=[],loc='',locEvent='',locEvents=[],activeTasks=[]) if d.get('fast') else scan()
  result=dict(config=cfg.copy(),**base,catalogStamp=stamp,relocated=DATA!=ROOT/'profile')
  if d.get('catalogStamp')!=stamp:result.update(catalog())
  return result
 if key=='restore':
  for f in ['extras.json','catalog-v2.json']:(DATA/f).unlink(missing_ok=True)
  return True
 if key=='save':
  cfg.update(d);save(DB,cfg);return True
 if key=='choose':
  # Fallback for explicitly opened browser edition. Native shell uses its own
  # owned dialog immediately, without starting a new process.
  env=dict(os.environ,EFT_PICK_PATH=str(d.get('path','')))
  ps="""Add-Type -AssemblyName System.Windows.Forms; $owner=New-Object Windows.Forms.Form; $owner.TopMost=$true; $owner.ShowInTaskbar=$false; $owner.Opacity=0; $owner.Size=New-Object Drawing.Size(1,1); $owner.StartPosition='CenterScreen'; $owner.Show(); $owner.Activate(); try{$f=New-Object Windows.Forms.FolderBrowserDialog; $f.Description='选择文件夹'; $f.ShowNewFolderButton=$false; if(Test-Path -LiteralPath $env:EFT_PICK_PATH -PathType Container){$f.SelectedPath=$env:EFT_PICK_PATH}; if($f.ShowDialog($owner) -eq 'OK'){[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Console]::Write($f.SelectedPath)}}finally{$owner.Dispose()}"""
  return subprocess.check_output(['powershell','-NoProfile','-STA','-Command',ps],env=env,creationflags=0x8000000).decode('utf-8-sig')
 if key=='cleanPreview':
  k=d.get('key')
  if k not in ('logs','shots'):raise ValueError('未知清理类型')
  root=Path(cfg.get(k,'')).resolve()
  snapshots=[]
  for p in clean_candidates(k):
   try:snapshots.append((p,file_identity(p)))
   except OSError:continue
  ticket=uuid.uuid4().hex
  previews.clear()
  previews[ticket]=(k,root,time.monotonic(),snapshots)
  return dict(ticket=ticket,files=[str(p.relative_to(root)) if p.is_relative_to(root) else str(p) for p,_ in snapshots])
 if key=='clean':
  k=d.get('key')
  if k not in ('logs','shots'):raise ValueError('未知清理类型')
  if d.get('name'):
   # Screenshot auto-clean: match the exact file generation localized by UI.
   if k!='shots' or not cfg.get('autoDelete') or not d.get('identity'):return 0
   for p in files(k):
    if p.name==d['name'] and shot_identity(p)['identity']==d['identity']:
     try:p.unlink();return 1
     except OSError:return 0
   return 0
  snapshot=previews.pop(d.get('ticket',''),None)
  if not snapshot or snapshot[0]!=k or snapshot[1]!=Path(cfg.get(k,'')).resolve() or time.monotonic()-snapshot[2]>600:
   raise ValueError('清理清单已失效，请重新预览')
  allowed=set(clean_candidates(k))
  count=0;skipped=0
  for p,identity in snapshot[3]:
   try:
    if p not in allowed or file_identity(p)!=identity:skipped+=1;continue
    p.unlink();count+=1
   except OSError:skipped+=1
  return dict(deleted=count,skipped=skipped)
 if key=='update':return update(d.get('which','all'))
 if key=='status':return status
 raise KeyError(key)
# The overlay has no network session or screenshot watcher. Only the main
# document can send rendered frames through the authenticated local API.
class OverlayBridge:
 def __init__(self):
  self.guard=threading.RLock()
  self.proc=None
  self.sid=None
 def start(self):
  import queue
  with self.guard:
   if self.proc and self.proc.poll() is None:raise RuntimeError('已有浮窗正在运行。')
   folder=SHELL
   folder.mkdir(exist_ok=True)
   exe=BASE/'TacticalOverlay132b3.exe' if os.name=='nt' else folder/'TacticalOverlay132b3.exe'
   if not exe.is_file():
    diagnostic('Missing overlay executable')
    raise FileNotFoundError('浮窗组件缺失，请重新完整解压。')
   try:
    proc=subprocess.Popen([str(exe)],cwd=folder,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,creationflags=0x8000000 if os.name=='nt' else 0)
   except OSError:
    diagnostic('Overlay launch '+traceback.format_exc())
    raise
   def stderr():
    with proc.stderr:
     for line in proc.stderr:
      diagnostic('Overlay: '+line[:1200].decode('utf8','replace').strip())
   threading.Thread(target=stderr,daemon=True).start()
   self.proc=proc
   self.sid=uuid.uuid4().hex
   self.events=q=queue.Queue()
   def watch():
    try:
     for line in proc.stdout:
      if line.startswith(b'view '):q.started=True
      q.put(line.decode('utf-8-sig','replace').strip())
    finally:
     q.put('closed')
     proc.stdout.close()
     code=proc.wait()
     if code or self.proc is proc and not getattr(q,'started',False):diagnostic('Overlay exited 0x%08X'%(code&0xffffffff))
     if not proc.stdin.closed:proc.stdin.close()
   threading.Thread(target=watch,daemon=True).start()
   return self.sid
 def command(self,d):
  cmd=d['command']
  if cmd=='open':return self.start()
  if cmd=='timeout':
   diagnostic('Overlay did not send ready')
   return []
  with self.guard:
   p=self.proc
   if not p or d.get('sid')!=self.sid:return ['closed']
   if cmd!='close' and p.poll()!=None:return ['closed']
   if cmd=='close':
    self.proc=None
    self.sid=None
    try:p.stdin.close()
    except OSError:pass
    def reap():
     try:p.wait(timeout=3)
     except subprocess.TimeoutExpired:
      if p.poll() is None:p.terminate()
    threading.Thread(target=reap,daemon=True).start()
    return []
   if cmd!='events':
    if cmd=='frame':
     frame=d['jpeg']
     if len(frame)>2500000 or not re.fullmatch(r'[A-Za-z0-9+/=]+',frame):raise ValueError()
     line='image '+frame
    elif cmd in ('find','offline','online'):line=cmd
    else:raise ValueError()
    p.stdin.write((line+'\n').encode('ascii'));p.stdin.flush()
    return []
   q=self.events
  import queue
  try:
   events=[q.get(timeout=10)]
   while len(events)<64 and not q.empty():events.append(q.get_nowait())
   return events
  except queue.Empty:return []
overlay=OverlayBridge()

class Handler(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def reply(self,data,mime='application/json',code=200):
  self.send_response(code);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
 def do_GET(self):
  if self.path in ('/favicon.ico','/favicon.ico?v=1.3.2-beta3'):self.reply((BASE/'TacticalMap.ico').read_bytes(),'image/x-icon')
  elif self.path=='/'+token:
   # Initiate SVG reads during HTML parsing. Only known map IDs enter the markup.
   page=(ROOT/'index.html').read_bytes()
   k=cfg.get('map','customs')
   if isinstance(k,str) and re.fullmatch('[a-z0-9-]+',k):
    meta=localmaps().get(k)
    if meta and not meta.get('guide'):
     level=cfg.get('level',0)
     if type(level)!=int or level<0 or level>len(meta['layers']):level=0
     layers=bool(meta.get('static') or meta.get('contextLayers')) and not meta.get('files') and not meta.get('bundledFloors')
     prefix='/maps/'+k+'.svg?floor='
     paths=[prefix+str(level)+('&amp;part=structure' if layers and level==0 else '')]
     if layers:paths.append(prefix+'0&amp;part=context')
     links=''.join('<link rel="preload" as="image" fetchpriority="high" href="'+path+'">' for path in paths)
     page=page.replace(b'<style>',links.encode('ascii')+b'<style>',1)
   self.reply(page,'text/html; charset=utf-8')
  elif (m:=re.fullmatch(r'/maps/([a-zA-Z0-9_-]+)\.svg\?floor=(\d+)(?:&part=(context|structure))?',self.path)):
   k,level=m[1],int(m[2]);part=m[3]
   meta=localmaps().get(k,{})
   if not meta or level>len(meta['layers']):return self.send_error(404)
   external=meta.get('files')
   path=BASE/'maps'/meta['bundledFloors'][level] if meta.get('bundledFloors') else DATA/'floors'/meta['files'][level] if external else BASE/'maps'/(k+'.svg')
   if not path.is_file():return self.send_error(404)
   raw=path.read_bytes()
   if not external and not meta.get('bundledFloors'):
    ids=[meta['svgLayer']]+[x['svgLayer'] for x in meta['layers']]
    show={ids[level]}|set(meta.get('static',[]) if level==0 else [])
    context=meta.get('contextLayers',[])
    if context:
     show=set(context) if part=='context' else {ids[level]}
    elif level==0 and part=='context':show={ids[0]}
    elif level==0 and part=='structure':show=set(meta.get('static',[]))
    css=''.join('svg > g#'+v+'{display:'+('inline' if v in show else 'none')+'!important;}' for v in set(ids+meta.get('static',[])+context))
    raw=raw.replace(b'</svg>',b'<style>'+css.encode()+b'</style></svg>')
   self.send_response(200);self.send_header('Content-Type','image/svg+xml');self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; sandbox");self.end_headers();self.wfile.write(raw)
  else:self.send_error(404)
 def do_POST(self):
  if self.headers.get('Origin')!=url or self.headers.get('X-Key')!=token:return self.send_error(403)
  try:
   d=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
   if self.path=='/overlay':result=overlay.command(d)
   elif self.path=='/choose':result=api('choose',d)
   elif self.path=='/scan' and d.get('part') in scan_locks:
    with scan_locks[d['part']]:result=api('scan',d)
   else:
    with lock:result=api(self.path[1:],d)
   self.reply(json.dumps(result,ensure_ascii=False,separators=(',',':')).encode('utf8','backslashreplace'))
  except Exception as e:self.reply(json.dumps(str(e)).encode(),code=400)
status={'busy':False,'msg':''}
@lru_cache(maxsize=2)
def _map_json(filename,identity):
 return read(filename,{})
def _map_data(filename):
 try:return _map_json(filename,file_identity(filename))
 except OSError:return {}
def localmaps():
 data=_map_data(DATA/'extras.json')
 baseline=_map_data(BASE/'maps.json').copy()
 for k,spec in data.items():
  if k in baseline and not baseline[k].get('sourceProjection') and all((DATA/'floors'/f).is_file() and re.fullmatch(r'[a-z0-9-]+\.svg',f) for f in spec.get('files',[])):
   baseline[k]={**baseline[k],**spec}
 return baseline
def catalog():
 baseline=localmaps()
 latest=read(DATA/'catalog-v2.json',{})
 basepoi=read(BASE/'poi.json',{})
 # The live POI feed has no mode-specific requirements. Never reuse hints
 # from a previous season or copy a PMC rule onto its SCAV counterpart.
 points=basepoi.copy()
 cached=latest.get('poi') or {}
 for k,rows in basepoi.items():
  if k in ('lighthouse','the-lab','ground-zero','ground-zero-21','icebreaker','the-labyrinth','terminal'):continue
  if not isinstance(rows,list) or not isinstance(cached.get(k),list) or not cached[k]:continue
  def identity(p):return (p.get('id'),p.get('faction') or '')
  verified={identity(p):p for p in rows if p.get('kind')=='撤离' and p.get('id')}
  combined=[];seen=set()
  for p in cached[k]:
   if not isinstance(p,dict):continue
   if p.get('kind')=='撤离':
    key=identity(p);seen.add(key)
    source=verified.get(key,{})
    for field in ('requirements','modeRequirements','requirementStatus'):
     p.pop(field,None)
     if field in source:p[field]=source[field]
   combined.append(p)
  # A regular-only catalog may omit an entire seasonal vehicle variant.
  combined.extend(p for key,p in verified.items() if key not in seen and 'modeRequirements' in p
                  and not any(q.get('kind')=='撤离' and q.get('name')==p['name']
                              and q.get('faction')==p['faction'] for q in combined))
  points[k]=combined
 return dict(maps=baseline,tasks=latest.get('tasks') or read(BASE/'tasks.json',{}),poi=points)
def download(addr):
 from urllib.request import Request,urlopen
 with urlopen(Request(addr,headers={'User-Agent':'EFT-Map/1.3.2-beta3'}),timeout=12 if 'nuget.org' in addr else 18) as r:return r.read(90000000)
def feed(key):
 data=json.loads(download('https://json.tarkov.dev/regular/'+key))
 x=data.get('data',data)
 return x.get(key,x)
def syncdata(which='all'):
 import concurrent.futures,xml.etree.ElementTree as ET
 errors=[];done=[];maps=read(BASE/'maps.json',{})
 def refresh():
  mt=feed('maps');tt=feed('tasks')
  tq=taskdb(tt,mt,feed('tasks_zh'));pq=poidb(mt,feed('maps_zh'))
  if len(tq)<506 or len(pq)<15 or sum(len(t['places'])for t in tq.values())<500:raise ValueError('目录校验未通过')
  save(DATA/'catalog-v2.json',dict(tasks=tq,poi=pq))
  done.append(str(len(tq))+' 项任务及地图标记')
 extra=read(DATA/'extras.json',{})
 (DATA/'floors').mkdir(exist_ok=True)
 def floors(k,nums):
  dest=[];m=maps[k];rev=uuid.uuid4().hex[:8]
  for n in nums:
   raw=download('https://www.eftarkov.com/assets/maps/'+m['id']+'/'+str(n)+'.svg')
   if len(raw)<1000 or b'<!ENTITY' in raw:raise ValueError('图源内容无效')
   svg=ET.fromstring(raw)
   if svg.tag.split('}')[-1]!='svg' or any(a.tag.split('}')[-1] in ('script','foreignObject','image') for a in svg.iter()):raise ValueError('仅支持纯矢量底图')
   fname=k+'-'+rev+'-'+str(n)+'.svg'
   path=DATA/'floors'/fname
   tmp=path.with_suffix('.part');tmp.write_bytes(raw);tmp.replace(path)
   dest.append(fname)
  layers=[]
  for n in nums[1:]:
   name=str(n)+'层' if n>0 else '地下'+str(-n)+'层'
   l=dict(name=name,extents=[])
   for old in m['layers']:
    if old['name'].split()[0]==str(n)+'F' or old['name'].split()[0]=='B'+str(-n) or (k=='the-lab' and old['name']==('Technical' if n<0 else 'Second Level')):l['extents']=old['extents']
   layers.append(l)
  extra[k]=dict(files=dest,layers=layers,base='1层',notice='中文 Wiki · 请核对坐标校准')
  done.append(m['title']+str(len(nums))+'层')
 try:
  with concurrent.futures.ThreadPoolExecutor(4)as pool:
   jobs={pool.submit(refresh):'任务和点位'} if which in ('all','data') else {}
   for k,nums in [('lighthouse',[1,2,3,-1,-2]),('icebreaker',[1,2,3,4,5,6,7,8,9,10,-1,-2,-3,-4]),('the-lab',[1,2,-1]),('the-labyrinth',[1])]:
    if which in ('all',k):jobs[pool.submit(floors,k,nums)]=maps[k]['title']
   for f in concurrent.futures.as_completed(jobs):
    try:f.result()
    except Exception as e:errors.append(jobs[f]+'（'+str(e)[:48]+'）')
    status['msg']='已处理 '+str(len(done)+len(errors))+' / '+str(len(jobs))+'，正在保存…'
  save(DATA/'extras.json',extra)
  keep={f for m in extra.values() for f in m['files']}
  for p in (DATA/'floors').glob('*.svg'):
   if re.fullmatch(r'[a-z-]+-[0-9a-f]{8}--?\d+\.svg',p.name) and p.name not in keep:p.unlink(missing_ok=True)
 finally:status.update(busy=False,msg='已更新 '+('、'.join(done) or '0 项')+('。保留原数据 '+ '、'.join(errors) if errors else ''))
def update(which):
 if not status['busy']:
  status.update(busy=True,msg='正在下载地图与任务数据…')
  threading.Thread(target=syncdata,args=(which,),daemon=True).start()
 return status
def native(target):
 exe=BASE/'EFTTacticalMap18.exe'
 if not all((BASE/name).is_file() for name in (exe.name,'WebView2Loader.dll','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll')):
  diagnostic('Desktop host incomplete, switching to browser')
  return False
 result=subprocess.call([str(exe),target,str(os.getpid())],cwd=SHELL)
 if result:diagnostic('Desktop host exited 0x%08X'%(result&0xffffffff))
 return result==0

class LocalServer(ThreadingHTTPServer):
 # Loopback only. HTTPServer.server_bind otherwise performs reverse DNS at every launch.
 def server_bind(self):
  from socketserver import TCPServer
  TCPServer.server_bind(self)
  self.server_name,self.server_port=self.server_address[:2]
 request_queue_size=32

def main():
 global url
 if '--open' in sys.argv:
  import webbrowser
  address=(DATA/'address.txt').read_text().strip()
  if re.fullmatch(r'http://127\.0\.0\.1:[0-9]{1,5}/[a-f0-9]{32}',address):webbrowser.open(address)
  return
 if os.name=='nt':
  kernel=ctypes.WinDLL('kernel32',use_last_error=True)
  kernel.CreateMutexW.restype=ctypes.c_void_p
  mutex=kernel.CreateMutexW(None,False,'Local\\EFTNorth121')
  if ctypes.get_last_error()==183:
   ctypes.windll.user32.MessageBoxW(0,'客户端已在运行，请检查任务栏。','EFT Tactical Map',64);return
 try:server=LocalServer(('127.0.0.1',8765),Handler)
 except OSError:server=LocalServer(('127.0.0.1',0),Handler)
 url='http://127.0.0.1:'+str(server.server_port)
 target=url+'/'+token
 (DATA/'address.txt').write_text(target)
 if os.name!='nt':print(target,flush=True);server.serve_forever();return
 threading.Thread(target=server.serve_forever,daemon=True).start()
 if '--manual' in sys.argv:
  print(target);input('Press ENTER to stop.');return
 try:
  if '--edge' not in sys.argv and '--browser' not in sys.argv and native(target):return
 except Exception:(DATA/'shell-error.log').write_text(traceback.format_exc(),encoding='utf8')
 import webbrowser
 global last
 last=time.time()
 edge=next((p for rel in ('Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe') for var in ['ProgramFiles(x86)','ProgramFiles','LOCALAPPDATA'] if os.getenv(var) and (p:=Path(os.environ[var])/rel).is_file()),None)
 if edge and '--browser' not in sys.argv:
  try:subprocess.Popen([str(edge),'--app='+target,'--user-data-dir='+str(DATA/('Edge' if edge.name.lower()=='msedge.exe' else 'Chrome')),'--no-first-run','--no-default-browser-check'])
  except OSError:
   (DATA/'edge-error.log').write_text(traceback.format_exc(),encoding='utf8')
   if not webbrowser.open(target):raise RuntimeError('Cannot open browser: '+target)
 elif not webbrowser.open(target):raise RuntimeError('Cannot open browser: '+target)
 while time.time()-last<100 or overlay.proc and overlay.proc.poll() is None:time.sleep(2)
if __name__=='__main__':
 try:main()
 except Exception:
  (DATA/'error.log').write_text(traceback.format_exc(),encoding='utf8')
  if os.name=='nt':ctypes.windll.user32.MessageBoxW(0,'启动失败，请查看 profile/error.log','EFT Tactical Map',16)
  else:raise
