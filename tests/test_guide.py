"""First-login guide in the addon. Run: python3 -m unittest tests/test_guide.py (needs luajit)."""
import re
import shutil
import subprocess
import unicodedata
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ADDON = ROOT / 'addon/ForeverLink'
GUIDE = ADDON / 'Guide.lua'
ISSUES = 'https://github.com/hubeiqiao/foreverlink/issues'
PUNCTUATION = '「」『』，。、：；！？（）《》—…·→“”‘’　'
LUA_TEXT = re.compile(r'''
    --\[(?P<comment>=*)\[.*?\](?P=comment)\] | --[^\n]* |
    "(?:\\.|[^"\\])*" | '(?:\\.|[^'\\])*' |
    \[(?P<long_string>=*)\[.*?\](?P=long_string)\]
''', re.DOTALL | re.VERBOSE)
BODY_WIDTH = 512
FONT_SIZE = 14
LINE_HEIGHT = FONT_SIZE * 1.55
RESTART = {
    'enUS': 'If WoW was open during setup, quit it completely and reopen it (/reload isn’t enough the first time).',
    'zhCN': '如果安装时魔兽世界开着，请完全退出再重新启动（首次仅输入 /reload 不够）。',
}
FEEDBACK = {
    'enUS': 'Questions or bugs? GitHub or X @hubeiqiao',
    'zhCN': '有问题欢迎反馈：GitHub 或 X @hubeiqiao',
    'zhTW': '有问题欢迎反馈：GitHub 或 X @hubeiqiao',
}
FIRST_QUESTION = {
    'en': 'Which character can you see, when was it last updated, and which of my gear has no enchant?',
    'zh': '你能看到我的哪个角色？什么时候更新的？哪几件装备没附魔？',
}
VOICE = {
    'en': ('Open the setup guide', 'Talk to ChatGPT while you play',
           'In ChatGPT on the web or desktop, start a new chat, type @ and pick ForeverLink, then click the '
           'voice button next to the message box. Put on headphones, go back to the game and just ask: '
           '“How much reputation until Honored?” “Is my hit chance high enough?” ChatGPT reads your latest '
           'character data before it answers.'),
    'zh': ('打开图文教程', '边玩边语音问 ChatGPT',
           '在 ChatGPT 网页版或桌面版新开对话，输入 @ 选择 ForeverLink，再点输入框右侧的语音按钮。'
           '戴上耳机，回到游戏，直接说「我离崇拜还差多少声望？」「我的命中够了吗？」ChatGPT 会读取你角色的最新数据再回答。'),
}


def run(locale, state, *args):
    out = subprocess.run(['luajit', str(ROOT / 'tests/guide_harness.lua'), str(GUIDE), locale, state, *args],
                         capture_output=True, encoding='utf-8')
    if out.returncode:
        raise AssertionError(out.stderr)
    return out.stdout


def rendered_bodies(output):
    for line in output.splitlines():
        if line.startswith('body\t'):
            _, page, copy, body = line.split('\t', 3)
            yield page, copy, body.replace(r'\n', '\n')


def allowed_glyph(char):
    return (' ' <= char <= '~' or char in PUNCTUATION or
            unicodedata.name(char, '').startswith('CJK UNIFIED IDEOGRAPH-'))


def body_lines(body):
    count = 0
    for paragraph in body.split('\n'):
        count += 1
        width = 0
        # Wrap ASCII words as units and allow wrapping between CJK glyphs.
        for token in re.findall(r'[!-~]+| +|[^ -~]', paragraph):
            pixels = sum(0.55 if ' ' <= char <= '~' else 1 for char in token) * FONT_SIZE
            if pixels > BODY_WIDTH:
                raise AssertionError(f'Guide body word exceeds {BODY_WIDTH} px: {token!r}')
            if width + pixels > BODY_WIDTH:
                count += 1
                width = 0
            if width or not token.isspace():
                width += pixels
    return count


class ConnectionCopyTest(unittest.TestCase):
    def test_chatgpt_archive_upload_is_desktop_only(self):
        result = subprocess.run(
            ['git', 'grep', '-nEi',
             r'Upload(<[^>]*>|[[:space:]])+plugin(<[^>]*>|[[:space:]])+archive|'
             r'(ChatGPT|网页).{0,100}(上传|upload|download.{0,60}ForeverLink-plugin[.]zip)',
             '--', '*.mjs', '*.md', '*.html', '*.lua', '*.txt', '*.py', '*.ps1', '*.sh', '*.cmd',
             ':!tests/**', ':!tools/**', ':!scripts/build-plugin.mjs'],
            cwd=ROOT, capture_output=True, encoding='utf-8',
        )
        self.assertIn(result.returncode, (0, 1), result.stderr)
        from_desktop = re.compile(r'Using the ChatGPT desktop app\?|使用 ChatGPT 桌面应用？')
        archive_step = re.compile(
            r'Upload plugin archive|'
            r'(?:ChatGPT|网页版).{0,100}(?:上传.{0,60}(?:插件|ZIP)|'
            r'upload .{0,60}(?:archive|zip)|download.{0,60}ForeverLink-plugin[.]zip)',
            re.IGNORECASE,
        )
        offenders = []
        for match in result.stdout.splitlines():
            copy = re.sub(r'<[^>]+>|[*`]', '', match.split(':', 2)[2])
            # Isolate the desktop hint and Claude instructions from ChatGPT web steps.
            for sentence in re.split(r'(?<=[.。])\s+|(?<=。)|\\n', copy):
                if archive_step.search(sentence) and not from_desktop.search(sentence):
                    offenders.append(match)
        self.assertFalse(offenders, '\n'.join(offenders))

    def test_current_user_docs_and_guide_use_the_new_flow(self):
        old = ('approve and link this browser|confirm link|ai in a different web browser[?] copy link|'
               '批准并关联此浏览器|确认关联|AI 在另一个浏览器的网页里？复制链接')
        result = subprocess.run(
            ['git', 'grep', '-nEi', old, '--', '*.md', '*.html', 'addon/ForeverLink/Guide.lua',
             ':!site/**', ':!docs/design/connect-flow.zh.md', ':!CHANGELOG*'],
            cwd=ROOT, capture_output=True, encoding='utf-8',
        )
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)


class GlyphTest(unittest.TestCase):
    def test_addon_string_literals_use_supported_glyphs(self):
        errors = []
        for path in sorted(ADDON.glob('*.lua')):
            source = path.read_text(encoding='utf-8')
            for match in LUA_TEXT.finditer(source):
                literal = match[0]
                if literal.startswith('--'):
                    continue
                if path.name == 'ForeverLink.lua' and literal == '"[xX×]%s*(%d+)%D*$"':
                    continue  # Reads WoW's incoming loot multiplier. It is never displayed by the addon.
                line = source.count('\n', 0, match.start()) + 1
                for char in literal:
                    if char == '\n':
                        line += 1
                    elif not allowed_glyph(char):
                        errors.append(f'{path.name}:{line}: {char!r} (U+{ord(char):04X})')
        self.assertFalse(errors, '\n'.join(errors))


@unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
class GuideTest(unittest.TestCase):
    def test_new_player_starts_at_the_first_page_and_can_finish(self):
        out = run('zhCN', 'new')
        self.assertIn('shown=1 printed=0', out)
        self.assertIn('page=1', out)
        self.assertIn('done=true', out)

    def test_old_got_it_click_still_shows_the_new_guide_once(self):
        self.assertIn('shown=1', run('zhCN', 'oldseen'))

    def test_after_finishing_only_a_chat_line_remains_until_the_helper(self):
        out = run('zhCN', 'seen')
        self.assertIn('shown=0 printed=1', out)
        self.assertIn('wowforeverlink.com/go', out)
        self.assertIn('/flk guide', out)

    def test_with_the_helper_it_starts_at_connecting_the_ai(self):
        out = run('enUS', 'helper')
        self.assertIn('shown=1', out)
        self.assertIn('page=4', out)

    def test_nothing_once_helper_installed_and_guide_finished(self):
        self.assertIn('shown=0 printed=0', run('enUS', 'helperdone'))

    def test_mac_players_get_the_terminal_command_instead_of_the_exe(self):
        mac = run('zhCN', 'mac')
        self.assertIn('head2=第 1 步：打开「终端」', mac)
        self.assertIn('done=true', mac)
        self.assertIn('copy2=nil', mac)
        self.assertIn('Command+Tab', mac)
        self.assertNotIn('Alt+Tab', mac)
        self.assertNotIn('Ctrl+C', mac)
        self.assertIn('Alt+Tab', run('zhCN', 'new'))
        pc = run('zhCN', 'new')
        self.assertIn('copy2=wowforeverlink.com/go', pc)
        self.assertIn('curl -fsSL https://wowforeverlink.com/mac | bash', mac)

    def test_every_rendered_page_and_tab_fits_and_has_supported_glyphs(self):
        for locale, lang, apps in (
            ('enUS', 'en', {'chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat'}),
            ('zhCN', 'zh', {'doubao', 'qwen', 'kimi', 'chatgpt'}),
            ('zhTW', 'zh', {'doubao', 'qwen', 'kimi', 'chatgpt'}),
        ):
            for state, install_pages in (('new', {'download', 'install'}), ('mac', {'mac1', 'mac2'})):
                with self.subTest(locale=locale, state=state):
                    output = run(locale, state)
                    generic = 'Other assistants with remote MCP and OAuth: add the server URL and connect.'
                    self.assertEqual(output.count(generic), 1 if lang == 'en' else 0)
                    if lang == 'en':
                        self.assertNotRegex(output, r'(?i)Doubao|Qwen|Kimi|WorkBuddy|CodeBuddy')
                    pages = list(rendered_bodies(output))
                    expected = {'intro', 'approve', 'consent', 'ask', 'trouble'} | apps | install_pages
                    self.assertCountEqual([page for page, _, _ in pages],
                                          [f'{id}-{lang}' for id in expected] + [f'ask-{lang}'])
                    self.assertEqual([page for page, _, _ in pages[-3:]],
                                     [f'ask-{lang}', f'ask-{lang}', f'trouble-{lang}'])
                    _, heading, voice = VOICE[lang]
                    self.assertEqual(pages[-2], (f'ask-{lang}', '', voice))
                    self.assertEqual([line for line in output.splitlines() if line.startswith('head=')][-2],
                                     f'head={heading}')
                    heights = [int(line.split('=')[1]) for line in output.splitlines() if line.startswith('height=')]
                    self.assertGreaterEqual(heights[-2] - heights[-3], LINE_HEIGHT)
                    self.assertEqual(heights[-1], heights[-3])
                    bodies = {page: body for page, _, body in pages if body != voice}
                    ids = [page.rsplit('-', 1)[0] for page, _, _ in pages]
                    self.assertEqual(ids[3:3 + len(apps) + 2][-2:], ['consent', 'approve'])
                    consent = bodies[f'consent-{lang}']
                    buttons = ('在这台电脑上批准', '允许并连接', '自动回到 AI') if lang == 'zh' else (
                        'Approve on this computer', 'Allow and connect', 'return to your AI automatically')
                    positions = [consent.index(button) for button in buttons]
                    self.assertEqual(positions, sorted(positions))
                    self.assertNotRegex(consent, '「连接」|“Connect” on the consent page')
                    self.assertIn('ForeverLink Pairing', bodies[f'approve-{lang}'])
                    intro = bodies[f'intro-{lang}']
                    ask = bodies[f'ask-{lang}']
                    self.assertIn(FIRST_QUESTION[lang], ask)
                    self.assertNotRegex(intro + ask, r'craft for gold|做什么最赚金币')
                    url = 'https://mcp.wowforeverlink.com/mcp'
                    chatgpt = bodies[f'chatgpt-{lang}']
                    primary, desktop = chatgpt.split('\n')
                    self.assertIn('Plugins → Add → Add custom MCP server', primary)
                    self.assertIn('OAuth', primary)
                    self.assertIn('Connect', primary)
                    self.assertIn('付费' if lang == 'zh' else 'Web (paid)', primary)
                    self.assertNotIn('wowforeverlink.com/download/plugin', primary)
                    self.assertIn('桌面版' if lang == 'zh' else 'Desktop app?', desktop)
                    self.assertIn('wowforeverlink.com/download/plugin', desktop)
                    self.assertIn((f'chatgpt-{lang}', url, chatgpt), pages)
                    plugin_tabs = {}
                    if lang == 'en':
                        plugin_tabs['claude'] = 'Customize → Plugins → Add → Upload plugin'
                        self.assertEqual(
                            [(page, copy) for page, copy, _ in pages if page in {'gemini-en', 'grok-en'}],
                            [('gemini-en', url), ('grok-en', url)],
                        )
                        self.assertIn('Settings → Connected Apps → Custom apps → Add a custom app', bodies['gemini-en'])
                        self.assertIn('Settings → Connectors → + Custom connector → Remote', bodies['perplexity-en'])
                        self.assertIn('Connectors → + Add Connector → Custom MCP Connector', bodies['lechat-en'])
                        for page, copy, _ in pages:
                            if page in {'perplexity-en', 'lechat-en'}:
                                self.assertEqual(copy, url)
                        self.assertIn('US only, 18+, personal Google account', bodies['gemini-en'])
                    for page, copy, body in pages:
                        with self.subTest(page=page):
                            app = page.rsplit('-', 1)[0]
                            if app in plugin_tabs:
                                self.assertEqual(copy, url)
                                self.assertIn('wowforeverlink.com/download/plugin', body)
                                self.assertIn(plugin_tabs[app], body)
                                self.assertIn('No upload? Customize → Connectors → Add custom connector.', body)
                                self.assertIn('Paste the URL below, then Connect.', body)
                            for char in body.replace('\n', '') + copy:
                                self.assertTrue(allowed_glyph(char), f'{page}: {char!r} (U+{ord(char):04X})')
                            limit = 5 if body == voice else (3 if copy else 4)
                            lines = body_lines(body)
                            self.assertLessEqual(lines, limit, f'{page}: {lines} lines ({lines * LINE_HEIGHT:.1f} px), '
                                                 f'limit {limit} ({limit * LINE_HEIGHT:.1f} px)')
                    self.assertEqual(pages[-1][1], ISSUES)
                    self.assertIn('/flk guide', pages[-1][2])
                    self.assertEqual(pages[-1][2].splitlines()[-1], FEEDBACK[locale])
                    install = 'install' if state == 'new' else 'mac2'
                    body = bodies[f'{install}-{lang}']
                    self.assertIn('完全退出并重开' if lang == 'zh' else 'fully quit and reopen WoW', body)
                    self.assertNotIn('/reload', body)

    def test_guide_command_without_guide_and_feedback_help(self):
        for locale in ('enUS', 'zhCN', 'zhTW'):
            with self.subTest(locale=locale):
                result = subprocess.run(
                    ['luajit', str(ROOT / 'tests/addon_harness.lua'), str(ADDON / 'ForeverLink.lua'),
                     'guide-command', locale], capture_output=True, encoding='utf-8', check=True)
                lang = 'zhCN' if locale == 'zhTW' else locale
                self.assertEqual(result.stdout.splitlines(), [f'restart={RESTART[lang]}', f'feedback={FEEDBACK[lang]}'])

    def test_reload_stays_quiet(self):
        self.assertIn('shown=0 printed=0', run('enUS', 'reload'))

    def test_reload_after_helper_install_continues_at_step_3(self):
        out = run('zhCN', 'helperreload')
        self.assertIn('shown=1', out)
        self.assertIn('page=4', out)

    def test_every_picture_the_guide_names_is_shipped(self):
        source = GUIDE.read_text(encoding='utf-8')
        text = source[source.index('local TEXT = {'):]
        zh_tabs = text[text.index('zh = {'):text.index('en = {')]
        en_tabs = text[text.index('en = {'):]
        for lang, block in (('zh', zh_tabs), ('en', en_tabs)):
            for name in re.findall(r'id = "(\w+)"', block):
                art = ROOT / f'addon/ForeverLink/Media/{name}-{lang}.tga'
                self.assertTrue(art.is_file(), art)
                width, height = int.from_bytes(art.read_bytes()[12:14], 'little'), int.from_bytes(art.read_bytes()[14:16], 'little')
                self.assertEqual((width, height), (1024, 512), art)

    def test_toc_loads_helper_marker_before_guide(self):
        toc = (ROOT / 'addon/ForeverLink/ForeverLink.toc').read_text().split()
        self.assertLess(toc.index('Helper.lua'), toc.index('Guide.lua'))
        self.assertLess(toc.index('Guide.lua'), toc.index('Options.lua'))
        self.assertNotIn('installed', (ROOT / 'addon/ForeverLink/Helper.lua').read_text())

    def test_settings_registration_commands_and_localized_contents(self):
        url = 'https://mcp.wowforeverlink.com/mcp'
        for api, locale, lang, state, recording, helper in (
            ('modern', 'enUS', 'en', 'helper', 'Addon installed and recording', 'Helper installed'),
            ('legacy', 'zhCN', 'zh', 'new', '插件已装好，正在记录', '继续设置：安装 ForeverLink 客户端'),
            ('modern', 'zhTW', 'zh', 'helper', '插件已装好，正在记录', 'ForeverLink 客户端已装好'),
        ):
            with self.subTest(api=api, locale=locale):
                out = run(locale, state, api)
                for copy in ('ForeverLink 9.8-test', recording, helper, *VOICE[lang], url,
                             FEEDBACK[locale], 'guide opened'):
                    self.assertIn(copy, out)

    def test_settings_without_either_api_stays_quiet(self):
        self.assertEqual(run('enUS', 'new', 'none'), '')


if __name__ == '__main__':
    unittest.main()


class HelperMarkTest(unittest.TestCase):
    def test_marks_once_and_restores_after_an_addon_update(self):
        import sys
        import tempfile
        sys.path.insert(0, str(ROOT / 'companion'))
        from helper_mark import MARK, mark_helper
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp)
            self.assertFalse(mark_helper(game))
            addon = game / 'Interface/AddOns/ForeverLink'
            addon.mkdir(parents=True)
            shipped = (ROOT / 'addon/ForeverLink/Helper.lua').read_text()
            (addon / 'Helper.lua').write_text(shipped)
            self.assertTrue(mark_helper(game))
            self.assertFalse(mark_helper(game))
            (addon / 'Helper.lua').write_text(shipped)
            self.assertTrue(mark_helper(game))
            self.assertEqual((addon / 'Helper.lua').read_text(), MARK)
