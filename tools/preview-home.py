#!/usr/bin/env python3
"""Serve the real desktop renderer with synthetic records. Run python3 tools/preview-home.py."""
import argparse
from pathlib import Path
import secrets
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'companion'))
import home_page
import pair_page

STATES = ('healthy', 'closed', 'no_character', 'no_ai', 'helper_update', 'addon_update', 'stopped', 'offline', 'unknown')


def fixture(state):
    now = int(time.time() * 1000)
    def row(key, name, what, how=None, sent='always'):
        return dict(id=key, name=name, what=what, how=how, sections=[key], sent=sent, addon=None)
    groups = [
        dict(id='items', name=['Gear and storage', '装备与物品'], rows=[
            row('bags', ['Bags', '背包'], ['Items, quantities and bag slots.', '物品、数量和背包位置。']),
            row('bank', ['Bank', '银行'], ['Items and bank slots.', '物品和银行位置。'],
                ['Open your bank in the game.', '在游戏里打开银行。'])]),
        dict(id='trade', name=['Professions and auctions', '专业与拍卖行'], rows=[
            row('recipes:*', ['Recipes', '配方'], ['Learned recipes and materials.', '已学配方和所需材料。'],
                ['Open a profession window.', '打开专业窗口。'])]),
        dict(id='combat', name=['Boss fights', '首领战斗'], rows=[
            row('raid', ['Group details', '团队详情'], ['Group names and combat totals.', '团队成员名称和战斗统计。'],
                sent='not_in_china')]),
        dict(id='local', name=['On this computer only', '仅保存在这台电脑上'], rows=[
            row('folders', ['Addon folders', '插件文件夹'], ['Which supported addons are installed.', '已安装的受支持插件。'],
                sent='never')])]
    addons = [dict(id='fixture-bags', name='Fixture Bags', nameZh='示例背包', folders=['FixtureBags'],
                   url='https://example.invalid/bags', adds=['Saved inventory and bank items.', '上次保存的背包和银行物品。']),
              dict(id='fixture-market', name='Fixture Market', nameZh='示例拍卖行', folders=['FixtureMarket'],
                   url='https://example.invalid/market', adds=['Prices from your scans.', '你扫描过的拍卖行价格。'])]
    summary = dict(characters=[dict(name='FixtureMage', level=60, job='MAGE', synced_at=now - 120000),
                               dict(name='FixtureDruid', level=42, job='DRUID', synced_at=now - 86400000)],
                   apps=[dict(name='ChatGPT', connected_at=now - 5 * 86400000), dict(name='Claude', connected_at=now - 86400000)],
                   received={'bags': now - 120000, 'recipes:*': now - 3600000}, latest_helper='0.1.2',
                   latest_addon='0.1.4', linked_computers=1)
    facts = dict(catalog=dict(groups=groups, addons=addons), summary=summary, os='Windows', region='US',
                 helper='0.1.2', addon='0.1.4', installed={'fixture-bags': True, 'fixture-market': False},
                 running=True, reads={'bags': now - 180000, 'recipes:*': now - 3600000})
    if state == 'closed':
        facts.update(running=False)
    elif state == 'no_character':
        facts.update(step='save', pending=True, reads={}, summary={})
    elif state == 'no_ai':
        summary.update(apps=[], linked_computers=0)
    elif state == 'helper_update':
        facts.update(helper='0.1.1')
    elif state == 'addon_update':
        facts.update(addon='0.1.3')
    elif state == 'stopped':
        facts.update(stopped=True)
    elif state in ('offline', 'unknown'):
        facts.update(offline=state == 'offline', local=[{**summary['characters'][0], 'synced_at': None}], summary={})
    assert home_page.status(facts) == state
    return facts


class Preview(pair_page.Handler):
    def do_GET(self):
        if not self.trusted_host() or not self.same_origin():
            return self.send(403)
        if self.path == '/states' or self.path == '/' and not self.session():
            links = ''.join(f'<li><a href="/show/{state}/{lang}">{state} · {lang}</a></li>'
                            for state in STATES for lang in ('en', 'zh'))
            return self.send(200, f'<!doctype html><meta charset="utf-8"><h1>Synthetic preview</h1><ul>{links}</ul>'.encode(),
                             {'Content-Type': 'text/html; charset=utf-8'})
        if self.path.startswith('/show/'):
            if self.path.count('/') != 3:
                return self.send(404)
            _, _, state, lang = self.path.split('/')
            if state not in STATES or lang not in ('en', 'zh'):
                return self.send(404)
            key = secrets.token_urlsafe(32)
            self.server.sessions[key] = dict(until=time.monotonic() + 600, csrf=secrets.token_urlsafe(24),
                                             home=fixture(state), lang=lang, state=state)
            return self.send(303, headers={'Set-Cookie': f'{pair_page.COOKIE}={key}; HttpOnly; SameSite=Strict; Path=/',
                                           'Location': '/'})
        session = self.session()
        if not session:
            return self.expired()
        if self.path == '/?refresh':
            return self.send(303, headers={'Location': '/'})
        if self.path == '/pair':
            return self.pair(session)
        if self.path in ('/', '/?lang=en', '/?lang=zh', '/pair?lang=en', '/pair?lang=zh'):
            return super().do_GET()
        return self.send(404)

    do_HEAD = do_GET

    def pair(self, session):
        nonce = secrets.token_urlsafe(16)
        page = pair_page.render(pair_page.TEXT[session['lang']], session.get('code'), None, nonce, True, csrf=session['csrf'])
        self.send(200, page.encode(), {'Content-Type': 'text/html; charset=utf-8',
                  'Content-Security-Policy': f"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; form-action 'self'"})

    def do_POST(self):
        if not self.trusted_host() or not self.same_origin(required=True) or not (session := self.session()):
            return self.send(403)
        fields = self.approval_form()
        if fields.get('csrf') != [session['csrf']]:
            return self.send(403)
        if self.path == '/disconnect' and fields.get('confirm') == ['yes']:
            session['home']['summary'].update(apps=[], linked_computers=0)
            return self.send(303, headers={'Location': '/'})
        if self.path in ('/code', '/new'):
            session['code'] = dict(code='PREVIEW', uses_left=1, expires_in=600)
            return self.send(303, headers={'Location': '/pair'})
        return self.send(404)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=47616)
    with tempfile.TemporaryDirectory() as folder, pair_page.PairingServer(
            Path(folder) / 'synthetic-settings.json', parser.parse_args().port) as server:
        server.RequestHandlerClass = Preview
        print(f'http://127.0.0.1:{server.port}/states', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
