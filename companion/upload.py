import getpass,urllib.request as u,re,sys
from forever_config import REPO_ROOT
url=sys.argv[1].rstrip('/')
if not re.fullmatch(r'https://[a-zA-Z0-9.-]+',url):raise ValueError('HTTPS origin required')
class NoRedirect(u.HTTPRedirectHandler):
 def redirect_request(self,*args):return None
req=u.Request(url+'/snapshot',(REPO_ROOT / 'latest.json').read_bytes(),{'Authorization':'Bearer '+getpass.getpass('Write token: '),'Content-Type':'application/json'},method='PUT')
print(u.build_opener(NoRedirect).open(req,timeout=30).status)
