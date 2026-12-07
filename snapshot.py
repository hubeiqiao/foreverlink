import re,json,datetime as dt,hashlib,sys
from pathlib import Path
import cbor2
from character_context import OWNER, character_id, owner_key, text, load_goals, owner_instance_observations, read_character_context, read_static
from knowledge_index import read_knowledge
from questdb import item_catalog_names
root=Path('/Applications/World of Warcraft/_forever_/WTF/Account')
def parse(b, *, single_table=False):
 t=iter(x for x in re.findall(rb'"(?:\\.|[^"\\])*"|--[^\n]*|[\w.+-]+|[^\s]',b,re.S) if not x.startswith(b'--'))
 def advance():
  try:return next(t)
  except StopIteration as e:raise ValueError('incomplete Lua table') from e
 def val(x):
  if x==b'{':
   d={};i=1;x=advance()
   while x!=b'}':
    if x==b'[':
     k=val(advance())
     if type(k) not in (str,int,float) or advance()!=b']' or advance()!=b'=':raise ValueError('unsupported Lua key')
     x=advance()
    elif re.fullmatch(rb'[A-Za-z_]\w*',x) and x not in (b'true',b'false',b'nil'):
     k=x.decode()
     if advance()!=b'=':raise ValueError()
     x=advance()
    else:k=i;i+=1
    d[k]=val(x);x=advance()
    if x in (b',',b';'):x=advance()
   return d
  if x.startswith(b'"'):return re.sub(rb'\\(\d{1,3}|.)',lambda m:bytes([int(m[1])]) if m[1].isdigit() else {b'n':b'\n',b'r':b'\r',b't':b'\t',b'\n':b'\n'}.get(m[1],m[1]),x[1:-1],flags=re.S).decode('latin1')
  if x in (b'true',b'false',b'nil'):return {b'true':True,b'false':False,b'nil':None}[x]
  return float(x) if b'.' in x or b'e' in x.lower() else int(x)
 if single_table:return val(advance())
 d={}
 for x in t:
  if advance()!=b'=':raise ValueError()
  d[x.decode()]=val(advance())
 return d
def read(p):
 try:return parse(p.read_bytes())
 except (FileNotFoundError, ValueError):return {}

def owner_saved(root):
 matches=[]
 for p in sorted(root.glob('*/SavedVariables')):
  b=read(p/'BagBrother.lua').get('BrotherBags',{})
  if isinstance(b,dict) and any(owner_key(n,r) for r,cs in b.items() if isinstance(cs,dict)
                                for n,c in cs.items() if isinstance(c,dict) and 'level' in c):matches.append(p)
 if len(matches)>1:raise ValueError('ambiguous owner account')
 return matches[0] if matches else None
def unpack(v):
 if isinstance(v,str):v=cbor2.loads(v.encode('latin1'))
 if isinstance(v,dict) and v.get('serialized'):
  return {k:w for i,s in v.items() if isinstance(i,int) for k,w in unpack(s).items()}
 return v
def items(d):
 out=[]
 for slot,s in d.items():
  m=re.fullmatch(r'(\d+)(?::[\d:-]*)?(?:;(\d+))?',str(s))
  if m and isinstance(slot,int):out.append(dict(slot=slot,id=int(m[1]),count=int(m[2] or 1)))
  elif type(slot) is int and s is not None:out.append(dict(slot=slot,id=None,count=None,why='Unsupported item representation'))
 return out
addons=root.parent.parent/'Interface/AddOns'
def locale_names(path=None,locale='enUS'):
 # Name tables shipped with DungeonsForeverProf (enUS or zhCN): recipe spell IDs, item IDs, professions.
 path=path or addons/f'DungeonsForeverProf/Data/Locales/{locale}.lua'
 out={'spell':{},'item':{},'profession':{}};cur=None
 if not path.exists():return out
 for line in path.read_text(encoding='utf-8',errors='replace').splitlines():
  m=re.match(r'^  (\w+) = ',line)
  if m:cur=m[1] if m[1] in out else None
  if cur=='profession':
   for k,n in re.findall(r'\[?"?([\w-]+)"?\]? = "((?:[^"\\]|\\.)*)"',line):out[cur][k]=n
  elif cur:
   for k,n in re.findall(r'\[(\d+)\] = "((?:[^"\\]|\\.)*)"',line):out[cur][int(k)]=n
 return out
def item_facts(path=None):
 # DungeonsForeverProf item table: vendor sell price, vendor buy price (only vendor-sold items carry one), bind type (1 = bind on pickup).
 path=path or addons/'DungeonsForeverProf/Data/Entities.lua';out={}
 if not path.exists():return out
 for i,body in re.findall(r'^\s*\[(\d+)\] = \{([^{}]*sellPriceCopper[^{}]*)\}',path.read_text(encoding='utf-8',errors='replace'),re.M):
  f=dict((k,int(v)) for k,v in re.findall(r'(\w+) = (-?\d+)',body))
  out[int(i)]=[f.get('sellPriceCopper',0),f.get('buyPriceCopper'),f.get('bindType')]
 return out
def ah_scan(db,faction):
 # Price rows are [lowest, units at lowest, total units, reference, optional depth].
 best=None
 for k,v in db.get('prof',{}).get('auctionFullScans',{}).items():
  if isinstance(v,dict) and str(k).endswith(':'+faction) and v.get('c') and (best is None or v.get('completedAt',0)>best.get('completedAt',0)):best=v
 if not best:return None
 prices={}
 for src in (best.get('ref',{}),best.get('items',{})):
  for i,r in src.items():
   if type(i)!=int or not isinstance(r,dict) or type(r.get('p'))!=int or r['p']<=0:continue
   depth=[]
   for j in range(1,6):
    level=r['d'].get(j) if isinstance(r.get('d'),dict) else None
    if not isinstance(level,dict) or not all(type(level.get(n))==int and level[n]>0 for n in (1,2)):break
    depth.append([level[1],level[2]])
   q=r.get('q') if type(r.get('q'))==int else None
   prices[i]=[*depth[0],q,r['p'],depth] if depth else [None,None,q,r['p']]
 return dict(at=best.get('completedAt'),prices=prices)

HISTORY_ITEMS=3000  # Auctionator daily series uploaded per market, bags and recipe items first (about 100 bytes each)
CACHE=Path(__file__).resolve().parent/'ah-scans.json'
def load_cache(path=None):
 # Full scans kept per auction house between runs; JSON turns item ids into strings, so turn them back.
 path=path or CACHE
 try:
  c=json.loads(path.read_text())
  if not isinstance(c,dict):return {}
  for k,slot in c.items():
   if not isinstance(slot,dict):raise ValueError('invalid market slot')
   if k=='known':continue
   for sc in slot.values():
    if not isinstance(sc,dict) or type(sc.get('at')) is not int:raise ValueError('invalid market scan')
    sc['prices']={int(i):([None,None,v[1],v[0]] if len(v)==2 else v) for i,v in sc['prices'].items()
                  if isinstance(v,list) and len(v) in (2,4,5)}
  return c
 except (OSError,ValueError,TypeError,AttributeError,KeyError):return {}
def save_cache(c,path=None):
 path=path or CACHE;tmp=path.with_suffix('.tmp')
 tmp.write_text(json.dumps(c,separators=(',',':')));tmp.replace(path)
def visits(fl):
 # Auction house visits ForeverLink recorded: [{market: faction|neutral, open, close}].
 v=fl.get('ahVisits') or {}
 return [x for _,x in sorted(v.items()) if isinstance(x,dict)] if isinstance(v,dict) else []
def scan_market(at,vs,known=None):
 # Explicit labels override visits. Overlapping visits must agree about the house.
 label=(known or {}).get(str(at))
 if label in ('faction','neutral'):return label
 houses=set()
 for v in vs:
  o=v.get('open') or 0;c=v.get('close') or o+4*3600
  if o-60<=at<=c+120 and v.get('market') in ('faction','neutral'):houses.add(v['market'])
 return houses.pop() if len(houses)==1 else 'house-unknown'
def ah_scans(db,faction,vs,cache,key):
 # Newest faction and neutral full scans. DungeonsForeverProf keeps one scan per faction and files a
 # neutral scan under the player's faction, replacing the faction scan, so the cache keeps each house.
 slot=cache.setdefault(key,{});cur=ah_scan(db,faction);known=cache.get('known',{})
 for m in ('faction','neutral'):
  cached=slot.get(m)
  if cached and cached.get('house')!=m:
   if scan_market(cached.get('at') or 0,vs,known)==m:cached['house']=m
   else:del slot[m]
 if cur and cur.get('at'):
  m=scan_market(cur['at'],vs,known)
  if m!='house-unknown' and (slot.get(m) or {}).get('at',0)<=cur['at']:slot[m]={**cur,'house':m}
 return slot.get('faction'),slot.get('neutral')
def talent_trees(path=None):
 # Class talent trees from DungeonsForeverClass: which tree each talent name belongs to, with row and column.
 path=path or addons/'DungeonsForeverClass/Core/Data/Data_TalentTrees.lua'
 out={};cls=None
 if not path.exists():return out
 for line in path.read_text(encoding='utf-8',errors='replace').splitlines():
  m=re.match(r'^    ([A-Z]+) = \{',line)
  if m:cls=out.setdefault(m[1],[]);continue
  m=re.match(r'^        \{ name = "([^"]+)", nameEn = "([^"]+)"',line)
  if m and cls is not None:cls.append(dict(name=m[1],nameEn=m[2],nodes={}));continue
  m=re.match(r'^\s+\{ n = "([^"]+)", max = (\d+), row = (\d+), col = (\d+)',line)
  if m and cls:cls[-1]['nodes'][m[1]]=[int(m[3]),int(m[4]),int(m[2])]
 return out
def auctionator_history(h,a,today):
 # Auctionator day zero is 2020-01-01; use Unix UTC days in the upload.
 # Empty Lua tables decode as lists.
 amounts={int(k):v for k,v in a.items()} if isinstance(a,dict) else {}
 return sorted([day,p,None,amounts.get(day-18262)] for k,p in (h.items() if isinstance(h,dict) else ())
               if today-59 <= (day:=int(k)+18262) <= today and type(p)==int and p>0)

def auctionator_postings(history, now):
 # Keep base item keys only. Auctionator also writes variant keys for the same post.
 postings={}
 history=unpack(history)
 if not isinstance(history,dict):return postings
 for key,rows in history.items():
  if not str(key).isdigit() or not isinstance(rows,dict):continue
  entries=[]
  for row in rows.values():
   if not isinstance(row,dict):continue
   at,price,quantity=(row.get(k) for k in ('time','price','quantity'))
   if all(type(n)==int for n in (at,price,quantity)) and now-30*86400<=at<=now and price>=0 and quantity>0:
    entries.append([at,price,quantity])
  if entries:postings[int(key)]=sorted(entries)
 return postings

def saved_recipes(db,names,who,facts=None,zh=None):
 zh=zh or {'spell':{},'item':{},'profession':{}}
 # Learned recipes per profession from DungeonsForeverProf, captured when each profession window was opened.
 guids=[g for g,c in db.get('chars',{}).items() if isinstance(c,dict) and c.get('name')==who[0] and c.get('class')==who[1]]
 if len(guids)!=1:return None
 cl=db.get('client',{}).get(guids[0],{});recs=cl.get('recipes',{});profs={};items=set()
 for slug,ros in cl.get('recipeRosters',{}).items():
  if not isinstance(ros,dict):continue
  learned=[]
  for sid in sorted(k for k in ros.get('ids',{}) if isinstance(k,int)):
   r=recs.get(sid)
   if not isinstance(r,dict) or not r.get('learned'):continue
   mats=[[m[1],m[2]] for m in r.get('mats',{}).values() if isinstance(m,dict) and isinstance(m.get(1),int) and isinstance(m.get(2),int)]
   items.update([r.get('item')]+[m[0] for m in mats])
   learned.append(dict(spell=sid,name=names['spell'].get(sid),nameZh=zh['spell'].get(sid),item=r.get('item'),min=r.get('outputMin'),max=r.get('outputMax',r.get('outputMin')),mats=mats))
  profs[slug]=dict(name=names['profession'].get(slug,slug.replace('-',' ').title()),nameZh=zh['profession'].get(slug),observedAt=ros.get('observedAt'),complete=ros.get('complete') is True,learnedCount=len(learned),windowCount=len(ros.get('ids',{})),recipes=learned)
 items={i for i in items if isinstance(i,int)};facts=facts or {}
 extra=dict(vendor={i:facts[i] for i in sorted(items) if i in facts})
 extra['itemNamesZh']={i:zh['item'][i] for i in sorted(items) if i in zh['item']}
 return dict(source='DungeonsForeverProf SavedVariables',professions=profs,**extra,itemNames={i:names['item'][i] for i in sorted(x for x in items if isinstance(x,int)) if i in names['item']})
def snapshot():
 chars=[];markets={};saved={};names=None;facts=None;zh=None;scans={};history={};postings={};wanted={};cache=load_cache();before=json.dumps(cache,sort_keys=True)
 now=int(dt.datetime.now(dt.timezone.utc).timestamp());today=now//86400
 for p in filter(None,[owner_saved(root)]):
  def load(name,key=None):
   f=p/(name+'.lua')
   if f.exists():saved[alias+name]=dt.datetime.fromtimestamp(f.stat().st_mtime,dt.timezone.utc).isoformat()
   data=read(f)
   return data if key is None else data.get(key,{})
  alias=hashlib.sha256(str(p).encode()).hexdigest()[:8]+'-'
  b=load('BagBrother','BrotherBags');q=load('Questie','QuestieConfig').get('char',{})
  auctionator=load('Auctionator');a=auctionator.get('AUCTIONATOR_PRICE_DATABASE',{})
  postings[alias]=auctionator_postings(auctionator.get('AUCTIONATOR_POSTING_HISTORY',{}),now)
  dfp=load('DungeonsForeverProf','DungeonsForeverProfDB')
  if names is None:names=locale_names();facts=item_facts();zh=locale_names(locale='zhCN')
  vs=visits(load('ForeverLink','ForeverLinkDB'))
  for fa in ('Alliance','Horde'):
   if dfp:
    fs,ns=ah_scans(dfp,fa,vs,cache,alias+fa)
    scans[alias+fa]=dict(faction=fs,neutral=ns)
  for r,cs in b.items():
   if not isinstance(cs,dict):continue
   for n,c in cs.items():
    if not isinstance(c,dict) or 'level' not in c or not owner_key(n,r):continue
    faction='Alliance' if c.get('faction') is True else 'Horde' if c.get('faction') is False else None
    market=r+' '+(faction or '')
    mid=alias+hashlib.sha256(market.encode()).hexdigest()[:8]
    if market in a and mid not in markets:
     prices=markets[mid]={};history[mid]={}
     for k,v in unpack(a[market]).items():
      k=k.decode() if isinstance(k,bytes) else str(k)
      if not re.fullmatch('(?:gr:)?[0-9:]+',k):continue
      v=unpack(v);price=v.get(b'm',v.get('m'))
      h=v.get(b'h',v.get('h',{}))
      if k.isdigit() and h:
       series=auctionator_history(h,v.get(b'a',v.get('a',{})),today)
       if series:history[mid][int(k)]=series
      if type(price)==int and price>0:
       day=max(map(int,h),default=None)
       prices[k]=dict(copper=price,scanDay=str(dt.date(2020,1,1)+dt.timedelta(days=day)) if day!=None else None)
    done=q.get(n,{}).get('complete')
    recipes=saved_recipes(dfp,names,(n.split(' ')[0],c['class']),facts,zh) if dfp else None
    bags={i:items(v.get('items',{})) for i,v in c.items() if isinstance(i,int) and 0<=i<=4 and isinstance(v,dict)}
    wanted.setdefault(mid,set()).update(int(i) for i in (recipes or {}).get('vendor',{}))
    wanted[mid].update(x['id'] for bag in bags.values() for x in bag)
    cash=c.get('money')
    character=dict(auctionMarket=alias+faction if faction else None,postingAccount=alias,id=character_id(p,text(n),text(r)),job=c['class'],level=c['level'],copper=cash if type(cash) is int and cash>=0 else None,market=mid if mid in markets else None,equipment=items(c.get('equip',{})),bags=bags,questieCompleted=sorted(k for k,v in done.items() if v is True and isinstance(k,int)) if done is not None else None,race=c.get('race'),faction=faction,savedRecipes=recipes)
    if faction and isinstance(n,str):
     companion=Path.home()/'Library/Application Support/ForeverMCP/live-state.json'
     observations=owner_instance_observations(companion,character['id'])
     character['context']=read_character_context(p,addons,read,r,faction,now,character['questieCompleted'],
                                                  observations,job=character['job'],level=character['level'])
    chars.append(character)
 if len(chars)!=1:raise ValueError('Expected one saved owner character')
 for mid,series in history.items():
  selected=sorted(series,key=lambda i:(i not in wanted[mid],i))[:HISTORY_ITEMS]
  history[mid]={i:series[i] for i in selected}
 if json.dumps(cache,sort_keys=True)!=before:save_cache(cache)
 jobs={c['job'] for c in chars};tt=talent_trees()
 data=read_static(addons,parse,(zh or {}).get('item',{}))
 data['knowledge']=read_knowledge(addons,parse)
 reward_items={item for row in data['quest_rewards'].values() for item in row['items']}
 missing_names={item for item in reward_items if item not in names['item'] or item not in zh['item']}
 reward_en,reward_zh=item_catalog_names(missing_names)
 for item,name in reward_en.items():names['item'].setdefault(item,name)
 for item,name in reward_zh.items():zh['item'].setdefault(item,name)
 goals=load_goals(Path(__file__).resolve().with_name('goals.json'))
 if goals is not None:data['goals']=goals
 return dict(**data,region='US',savedUTC=saved,characters=chars,markets=markets,auctionScans=scans,auctionHistory=history,auctionPostings=postings,auctionItems=dict(vendor=facts,itemNames=(names or {}).get('item'),itemNamesZh=(zh or {}).get('item')),talentTrees={j:tt[j] for j in jobs if j in tt})
if __name__=='__main__': print(json.dumps(snapshot(),indent=2))
