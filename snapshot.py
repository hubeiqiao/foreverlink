import re,json,datetime as dt,hashlib,sys
from pathlib import Path
import cbor2
root=Path('/Applications/World of Warcraft/_forever_/WTF/Account')
def parse(b):
 t=iter(x for x in re.findall(rb'"(?:\\.|[^"\\])*"|--[^\n]*|[\w.+-]+|[^\s]',b,re.S) if not x.startswith(b'--'))
 def val(x):
  if x==b'{':
   d={};i=1;x=next(t)
   while x!=b'}':
    if x==b'[':
     k=val(next(t))
     if next(t)!=b']' or next(t)!=b'=':raise ValueError()
     x=next(t)
    else:k=i;i+=1
    d[k]=val(x);x=next(t)
    if x==b',':x=next(t)
   return d
  if x.startswith(b'"'):return re.sub(rb'\\(\d{1,3}|.)',lambda m:bytes([int(m[1])]) if m[1].isdigit() else {b'n':b'\n',b'r':b'\r',b't':b'\t',b'\n':b'\n'}.get(m[1],m[1]),x[1:-1],flags=re.S).decode('latin1')
  if x in (b'true',b'false',b'nil'):return {b'true':True,b'false':False,b'nil':None}[x]
  return float(x) if b'.' in x or b'e' in x.lower() else int(x)
 d={}
 for x in t:
  if next(t)!=b'=':raise ValueError()
  d[x.decode()]=val(next(t))
 return d
def read(p):return parse(p.read_bytes()) if p.exists() else {}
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
 return out
def snapshot():
 chars=[];markets={};saved={}
 for p in root.glob('*/SavedVariables'):
  def load(name,key):
   f=p/(name+'.lua')
   if f.exists():saved[alias+name]=dt.datetime.fromtimestamp(f.stat().st_mtime,dt.timezone.utc).isoformat()
   return read(f).get(key,{})
  alias=hashlib.sha256(str(p).encode()).hexdigest()[:8]+'-'
  b=load('BagBrother','BrotherBags');q=load('Questie','QuestieConfig').get('char',{})
  a=load('Auctionator','AUCTIONATOR_PRICE_DATABASE')
  for r,cs in b.items():
   if not isinstance(cs,dict):continue
   for n,c in cs.items():
    if not isinstance(c,dict) or 'level' not in c:continue
    market=r+(' Alliance' if c.get('faction') else ' Horde')
    mid=alias+hashlib.sha256(market.encode()).hexdigest()[:8]
    if market in a and mid not in markets:
     prices=markets[mid]={}
     for k,v in unpack(a[market]).items():
      k=k.decode() if isinstance(k,bytes) else str(k)
      if not re.fullmatch('(?:gr:)?[0-9:]+',k):continue
      v=unpack(v);price=v.get(b'm',v.get('m'))
      h=v.get(b'h',v.get('h',{}))
      if type(price)==int and price>0:
       day=max(map(int,h),default=None)
       prices[k]=dict(copper=price,scanDay=str(dt.date(2020,1,1)+dt.timedelta(days=day)) if day!=None else None)
    done=q.get(n,{}).get('complete')
    chars.append(dict(id=alias+hashlib.sha256((n+' '+r).encode()).hexdigest()[:8],job=c['class'],level=c['level'],copper=c.get('money'),market=mid if mid in markets else None,equipment=items(c.get('equip',{})),bags={i:items(v.get('items',{})) for i,v in c.items() if isinstance(i,int) and 0<=i<=4 and isinstance(v,dict)},questieCompleted=sorted(k for k,v in done.items() if v is True and isinstance(k,int)) if done is not None else None))
 if not chars:raise ValueError('No cached characters')
 return dict(region='US',savedUTC=saved,characters=chars,markets=markets)
if __name__=='__main__': print(json.dumps(snapshot(),indent=2))
