"""Draw installer/dmg/background.png and background@2x.png in the style of the app. Needs Google Chrome.
Usage: python3 tools/draw-dmg-background.py"""
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'companion'))
import home_page

CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
A = (ROOT / 'site/assets').as_uri()
PAGE = f"""<!doctype html><meta charset=utf-8><style>{home_page.THEME.replace('@FONT@',A+'/cinzel.woff2')}
@font-face{{font-family:Kai;src:url({A}/gkai00mp.ttf)}}
html,body{{width:660px;height:420px;min-height:0;overflow:hidden}}
.f{{position:absolute;inset:26px 6px 6px;border:18px solid transparent;border-image:var(--frame) 36/27px;background:var(--stone) padding-box,linear-gradient(#33261a,#1a120b) padding-box}}
.plate{{position:absolute;z-index:3;left:50%;top:8px;transform:translateX(-50%);width:250px;height:44px;display:grid;place-items:center;font:700 21px/1 var(--h);color:var(--gold);text-shadow:0 2px 2px #000;background:linear-gradient(#8a6230,#4a3113);clip-path:polygon(22px 0,calc(100% - 22px) 0,100% 50%,calc(100% - 22px) 100%,22px 100%,0 50%)}}
.plate:before{{content:"";position:absolute;inset:3px;z-index:-1;background:linear-gradient(#2c1d0f,#120b06);clip-path:inherit}}
.p{{position:absolute;inset:60px 36px 36px;border-radius:5px;box-shadow:0 0 0 2px #1a0f06,inset 0 0 46px rgba(112,66,20,.55),0 3px 10px #000;background:radial-gradient(ellipse at 50% 42%,#f3dfae,#e2c184 62%,#c99a5b)}}
svg{{position:absolute;left:262px;top:150px;width:136px;height:88px;filter:drop-shadow(0 3px 3px rgba(60,25,0,.5))}}
.t{{position:absolute;left:0;right:0;top:318px;text-align:center;color:#4a2208;font:700 19px/1.3 var(--h)}}.t span{{font-weight:400;font-size:21px;margin-left:16px}}
</style><div class=f></div><div class=plate>ForeverLink</div><div class=p></div>
<svg viewBox="0 0 136 88"><defs><linearGradient id=a x2=0 y2=1><stop stop-color="#d8382c"/><stop offset=.5 stop-color="#8c0f0c"/><stop offset=1 stop-color="#5c0605"/></linearGradient><linearGradient id=b x2=0 y2=1><stop stop-color="#ffe9a6"/><stop offset=1 stop-color="#8a5c1f"/></linearGradient></defs>
<path d="M8 30H76V8L128 44 76 80V58H8L20 44Z" fill="url(#a)" stroke="#2a1204" stroke-width=9 stroke-linejoin=round /><path d="M8 30H76V8L128 44 76 80V58H8L20 44Z" fill="url(#a)" stroke="url(#b)" stroke-width=5 stroke-linejoin=round /></svg>
<div class=t>Drag to install<span>拖入即可安装</span></div>"""

with tempfile.TemporaryDirectory() as folder:
    page = Path(folder) / 'page.html'
    page.write_text(PAGE, encoding='utf-8')
    for scale, name in ((1, 'background.png'), (2, 'background@2x.png')):
        subprocess.run([CHROME, '--headless=new', f'--user-data-dir={folder}/profile', '--allow-file-access-from-files',
                        '--hide-scrollbars', '--window-size=660,420', f'--force-device-scale-factor={scale}',
                        f'--screenshot={ROOT / "installer/dmg" / name}', page.as_uri()], check=True, capture_output=True, timeout=60)
