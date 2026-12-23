#!/usr/bin/env python3
"""Draw the in-game guide pictures that show a chat: the first page, the voice page and one per question.

Needs macOS fonts, Chrome, Pillow==10.4.0 and playwright.
Run python3 scripts/guide-art.py --previews /path/to/previews
"""

import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

MEDIA = Path(__file__).resolve().parents[1] / 'addon/ForeverLink/Media'
TGA_HEADER = bytes.fromhex('00000a000000000000000000000400021800')
TGA_FOOTER = b'\0' * 8 + b'TRUEVISION-XFILE.\0'

# Any class can be reading, so no picture names a class, a pet or a role. ChatGPT is the app in every one.
GEAR = {'en': ('You can see my gear, right? Which pieces have no enchant?', 'Two pieces have no enchant: gloves and boots.'),
        'zh': ('你能看到我的装备吧，哪几件没附魔？', '有两件装备没附魔：手套和靴子。')}
CHATS = {
    'ask': GEAR,
    'ask-sell': {'en': ('What should I sell today, how many, and at what price?',
                        'List two stacks of Thorium Bars first.<br>Keep the herbs your own recipes need.'),
                 'zh': ('今天卖什么、卖多少、挂多少钱？', '先挂 2 组瑟银锭。<br>草药留着，你自己的配方要用。')},
    'ask-flip': {'en': ('What is worth flipping now?',
                        'The price is rising, but so is the supply.<br>Buy a few, and stop if it falls below your cost.'),
                 'zh': ('现在有什么值得倒卖？', '价格在涨，存量也在变多。<br>先少买一点，跌破成本就停手。')},
    'ask-fight': {'en': ('Review my last boss fight. What should I change?',
                         'You used your big cooldown 6 seconds late.<br>Press it at the pull, on a key you can reach.'),
                  'zh': ('复盘我上一场 BOSS 战，该怎么改？', '大技能晚开了 6 秒。<br>下次开场就用，换到顺手的键位。')},
    'ask-improve': {'en': ('What should I improve next, and what will it cost?',
                           '1. Boots enchant  2. Dungeon ring  3. Food<br>Each one comes with its cost in gold.'),
                    'zh': ('我先补什么，要花多少金？', '1. 靴子附魔　2. 副本戒指　3. 食物<br>每一项都算好要花多少金。')},
    'ask-wipe': {'en': ('Review that wipe. What do we change next pull?',
                        'The off-tank died first, with no healing for 5 seconds.<br>Fix: healer assignments, cooldown order, positions.'),
                 'zh': ('复盘刚才的灭团，下一把先改什么？', '副坦最先倒下，之前 5 秒没有治疗。<br>先改：治疗分工、减伤顺序、站位。')},
    'voice': {'en': ('Is my talent build OK?', 'Yes, it fits what you play.<br>Two points could move.'),
              'zh': ('我这个天赋可以的吧？', '可以，适合你现在打的内容。<br>有 2 点可以挪一下。')},
}
WORDS = {
    'en': {'who': 'Your character', 'updated': '10 seconds ago', 'mode': 'read-only', 'client': 'ForeverLink<br>client',
           'level': 'Any class, any level', 'facts': 'Gear, talents, stats'},
    'zh': {'who': '你的角色', 'updated': '10 秒前更新', 'mode': '只读', 'client': 'ForeverLink<br>客户端',
           'level': '任何职业、任何等级', 'facts': '装备 · 天赋 · 属性'},
}
CSS = '''* { box-sizing: border-box; margin: 0; }
body { position: relative; width: 1024px; height: 512px; overflow: hidden; background: #16120f; color: #fff;
  font: 500 28px/1.38 -apple-system, "PingFang SC", sans-serif; -webkit-font-smoothing: antialiased; }
.chat { position: absolute; left: 62px; top: 26px; width: 900px; height: 460px; padding: 26px 36px;
  background: #202020; border: 2px solid #3c3c3c; border-radius: 22px; display: flex; flex-direction: column; }
.app { color: #c8c8c8; font-weight: 600; }
.question { align-self: flex-end; margin: auto 0; padding: 12px 22px; border-radius: 22px; background: #303030; }
.question b { color: #a4d2ff; font-weight: 600; }
.linked { align-self: flex-start; margin: 10px 0 12px; padding: 3px 18px; border: 2px solid #8b6d35; border-radius: 40px;
  background: #3a2f1c; color: #ffdf8f; font-size: 26px; }
.who { color: #ffdf8f; font-weight: 700; }
.intro .chat { left: 500px; top: 26px; width: 500px; height: 460px; padding: 24px 26px; font-size: 24px; }
.intro .linked { font-size: 23px; }
.card { position: absolute; left: 24px; top: 150px; width: 306px; height: 212px; padding: 28px 24px; display: grid;
  align-content: space-between; border: 2px solid #4a3c26; border-radius: 16px; background: #221c17; color: #cdbfa8; font-size: 24px; }
.card b { color: #b8dc82; font-size: 30px; }
.via { position: absolute; left: 330px; top: 206px; width: 170px; text-align: center; color: #f5cf86; font-size: 21px; line-height: 1.3; }
.via svg { display: block; width: 84px; margin: 0 auto 10px; }'''


def page_html(name, lang):
    words = WORDS[lang]
    question, answer = CHATS['ask' if name == 'intro' else name][lang]
    chat = (f'<div class="chat"><p class="app">ChatGPT</p><p class="question"><b>@ForeverLink</b> {question}</p>'
            f'<p class="linked">✓ ForeverLink · {words["mode"]}</p>'
            f'<p><span class="who">{words["who"]}</span> · {words["updated"]}</p><p>{answer}</p></div>')
    if name == 'intro':
        chat = (f'<div class="card"><b>{words["who"]}</b><span>{words["level"]}</span><span>{words["facts"]}</span></div>'
                '<div class="via"><svg viewBox="0 0 84 24" fill="none" stroke="#e0a04a" stroke-width="4" stroke-linecap="round" '
                f'stroke-linejoin="round"><path d="M4 12h74M68 3l10 9-10 9"/></svg>{words["client"]}</div>{chat}')
    return f'<!doctype html><html lang="{lang}"><meta charset="utf-8"><style>{CSS}</style><body class="{name}">{chat}'


def encode(image, name):
    buffer = BytesIO()
    image.save(buffer, format='TGA', compression='tga_rle', orientation=-1)
    encoded = buffer.getvalue()
    if encoded[:18] != TGA_HEADER:
        raise ValueError(f'{name} must be a 1024x512, 24-bit, bottom-left RLE TGA')
    # Pillow appends a TGA 2.0 footer. The other textures use the original format.
    return encoded.removesuffix(TGA_FOOTER)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--previews', type=Path, help='directory for full-size PNGs')
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        page = browser.new_page(viewport={'width': 1024, 'height': 512})
        for name in ('intro', *CHATS):
            for lang in WORDS:
                page.set_content(page_html(name, lang))
                if page.evaluate("[...document.querySelectorAll('.chat, .card')].some(b => b.scrollHeight > b.clientHeight || b.scrollWidth > b.clientWidth)"):
                    raise ValueError(f'{name}-{lang}: text does not fit')
                image = Image.open(BytesIO(page.screenshot())).convert('RGB')
                (MEDIA / f'{name}-{lang}.tga').write_bytes(encode(image, name))
                if args.previews:
                    args.previews.mkdir(parents=True, exist_ok=True)
                    image.save(args.previews / f'{name}-{lang}.png')
        browser.close()


if __name__ == '__main__':
    main()
