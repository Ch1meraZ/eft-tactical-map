"""Offline compilers for tarkov.dev JSON. Keep map IDs separate from floor geometry."""
import json
from pathlib import Path
BASE=Path(__file__).resolve().parent/'assets'
SHARED={'ground-zero-21':'ground-zero','night-factory':'factory','the-lab-dark':'the-lab','ground-zero-tutorial':'ground-zero'}
EXTRAS={'the-lab-dark','ground-zero-tutorial'}
def values(v):return list(v.values()) if isinstance(v,dict) else v or []
def loc(v):
 return {a:round(float(v.get(a,0) or 0),3) for a in 'xyz'}
def taskdb(qs,mt,tt):
 def key(x):
  s=mt.get(x,{}).get('normalizedName')
  return SHARED.get(s,s) if s in EXTRAS else s
 out={}
 for tid,t in qs.items():
  if not t.get('name'):continue
  details=[];places=[];maps=set();entries=[]
  def add(i):
   k=key(i)
   if k:maps.add(k)
   return k
  add(t.get('map'))
  for obj in values(t.get('objectives')):
   for k in obj.get('maps') or []:add(k)
   label=obj.get('description','')
   count=obj.get('count')
   details.append(('可选 · ' if obj.get('optional') else '')+tt.get(label,label)+('  ·  需要 '+str(count) if count is not None and count>0 else ''))
   entries.append(dict(id=obj.get('id'),type=obj.get('type'),count=count))
   for v in values(obj.get('zones'))+values(obj.get('possibleLocations')):
    k=add(v.get('map') or obj.get('map') or t.get('map'))
    if not k:continue
    for pt in (v.get('positions') or [v.get('position') or v.get('center') or v]):
     if not isinstance(pt,dict) or 'x' not in pt or 'z' not in pt:continue
     area=[[round(a['x'],3),round(a['z'],3)] for a in v.get('outline',[]) if 'x' in a and 'z' in a]
     if (pt['x'],pt['z'])==(0,0) and not area:continue
     entry=dict(map=k,**loc(pt),area=area,objective=len(details)-1)
     if entry not in places:places.append(entry)
  out[tid]=dict(name=tt.get(t['name'],t['name']),level=t.get('minPlayerLevel',t.get('level')),trader=t.get('trader'),details=details,objectives=entries,places=places,maps=sorted(maps))
 return out
# Some source snapshots assign one switch group to every exit. Bind by exit and function.
relations={
 'customs':{'ZB-1013':['ZB-013'],'ZB-013':['ZB-013']},
 'reserve':{'地堡密闭门':['Bunker Hermetic'],'D-2':['D-2']},
 'interchange':{'安全屋撤离点':['Mall Main Power','Saferoom']},
 'the-lab':{'库房大门':['Hangar Gate'],'医疗区电梯':['Med Elevator'],'货运电梯':['Cargo Elevator'],'主电梯':['Main Elevator'],'停车场大门':['Parking Gate'],'污水管道':['Sewage Conduit','Water Level']}}
terms={'ZB-013 Power Switch':'ZB-013 电源','Lightkeeper Switch':'灯塔商人开关','Bunker Hermetic Door Power Switch':'地堡密闭门电源','D-2 Power Switch':'D-2 电源','D-2 Door Switch':'D-2 开门按钮','Mall Main Power Switch':'商场总电源','Non-Kiba Alarms Switch':'商场警报（不含 KIBA）','Alarms Switch':'警报开关','Saferoom Exfil Switch':'安全屋关门开关','Saferoom Exfil Unlock Switch':'安全屋解锁面板','Object 14 Container Switch':'14号集装箱开关','Hangar Gate Switch':'库房大门开关','Water Level Switch':'水位开关','Parking Gate Switch':'停车场大门开关','Sewage Conduit Pump Button':'污水泵按钮','Alarm Switch':'警报开关','Containment Block Power Switch':'隔离区电源','Sealed Door':'密封门','Steam Trap Switch':'蒸汽陷阱','Fire Trap Switch':'喷火陷阱','Shotgun Trap Switch':'霰弹枪陷阱','Toxic Pool Trap Switch':'毒池陷阱','Toxic Puddle Trap Switch':'毒液陷阱'}
for a,b in zip(['Med','Main','Cargo'],['医疗区','主','货运']):
 for x,y in zip(['Power','Call','Extract'],['电源','呼叫','撤离']):terms[a+' Elevator '+x+' Button']=b+'电梯 · '+y
def poidb(mt,tr):
 out={}
 for mid,m in mt.items():
  k=m['normalizedName']
  if k in EXTRAS:continue
  result=out[k]=[]
  switches={}
  for field,kind in [('extracts','撤离'),('transits','转移'),('switches','拉闸')]:
   for v in values(m.get(field)):
    p=v.get('position')
    if not p:continue
    raw=v.get('name') or v.get('description') or ''
    name=tr.get(raw,raw)
    if field=='transits':name='前往'+tr.get(str(v.get('map'))+' Name',name)
    if field=='switches':switches[v['id']]=name;name=terms.get(name,name)
    result.append(dict(**loc(p),kind=kind,name=name,id=v['id'],faction=v.get('faction',''),links=[]))
  for e in result:
   if e['kind']!='撤离':continue
   prefixes=relations.get(k,{}).get(e['name'],[])
   e['links']=[i for i,n in switches.items() if any(n.startswith(a)for a in prefixes)]
   for b in result:
    if b['kind']=='拉闸' and b['id'] in e['links']:b['links'].append(e['id'])
 return out
