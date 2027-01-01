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
ASK_QUESTION = {
    'en': 'You can see my gear, right? Which pieces have no enchant?',
    'zh': '你能看到我的装备吧，哪几件没附魔？',
}
# The five main questions. The website, the hints and this page use the same wording.
MAIN_QUESTIONS = {
    'en': {
        'sell': 'Look at my professions, my stock and both auction houses. What should I sell today, how many, '
                'and at what price?',
        'flip': 'What is worth flipping now? Check the trend, supply and official changes, then tell me how many '
                'to buy and when to stop.',
        'fight': 'Review my last boss fight. Compared with my earlier pulls and best practice for my class and role, '
                 'what should I change in my play and keybinds?',
        'improve': 'What should I improve next? Compare BiS gear from every source, enchants, food and potions, with the gold cost of each.',
        'wipe': 'I lead the raid. Review that wipe: how did the first player die, and which three things do we '
                'change next pull?',
    },
    'zh': {
        'sell': '看看我的专业、库存和两个拍卖行，今天卖什么、卖多少、挂多少钱？',
        'flip': '现在有什么值得倒卖？看走势、存量和蓝贴，告诉我买多少、跌到多少钱该停手。',
        'fight': '复盘我上一场 BOSS 战：和我之前几次、和本职业的最佳打法比，手法和键位该怎么改？',
        'improve': '我先补什么？各来源的 BIS 装备、附魔、食物药剂一起比，每项花多少金？',
    },
}
QUESTION_ALLOWLIST = {
    'en': {
        'Sell': (
            MAIN_QUESTIONS['en']['sell'],
            'Which of my recipes make the most money? Can I at least break even selling them to a vendor?',
            'What has sold on the auction house but not reached my mailbox yet?',
        ),
        'Flip': (MAIN_QUESTIONS['en']['flip'], 'At my current pace, how long until I can afford my mount?'),
        'My fight': (MAIN_QUESTIONS['en']['fight'], 'Is my talent build OK?'),
        'Improve': (
            MAIN_QUESTIONS['en']['improve'],
            'Which of my gear still has no enchant? Which enchants are best value, '
            'and which auction house sells the materials cheapest?',
            'How far am I in my current quests, and where do I go next?',
        ),
        'Wipe review': (MAIN_QUESTIONS['en']['wipe'],),
    },
    'zh': {
        '卖东西': (
            MAIN_QUESTIONS['zh']['sell'],
            '我的配方里做哪些最赚钱？做出来卖商人能不能打平？',
            '拍卖行已经卖出去、还没到邮箱的有哪些？',
        ),
        '倒卖': (MAIN_QUESTIONS['zh']['flip'], '按我现在攒钱的速度，多久买得起坐骑？'),
        '复盘自己': (MAIN_QUESTIONS['zh']['fight'], '我这个天赋可以的吧？'),
        '提升角色': (
            MAIN_QUESTIONS['zh']['improve'],
            '开团前看看我哪几件还没附魔，上什么最划算？材料去哪个拍卖行买最便宜？',
            '我手上的任务做到哪里了，下一步去哪里？',
        ),
    },
}
USES = {'en': ('sell', 'flip', 'fight', 'improve', 'wipe'), 'zh': ('sell', 'flip', 'fight', 'improve')}
SCENARIO_HEADING = {'en': 'Try these questions', 'zh': '试试这些问题'}
WHY = {
    'en': 'Addons can’t go online, so the ForeverLink desktop app passes your data to the AI. It’s open source, and you '
          'can host everything yourself: see “Self-host” on wowforeverlink.com.',
    'zh': '插件不能联网，所以要靠 ForeverLink 客户端把数据交给 AI。它是开源的，你也可以全部自己部署，'
          '见 wowforeverlink.com 的「自部署」。',
}
ASK_BODY = {
    'en': 'Start a new chat. In ChatGPT, type @ and pick ForeverLink. '
          f'Ask “{ASK_QUESTION["en"]}”',
    'zh': '新开对话。ChatGPT 输入 @ 选择 ForeverLink，豆包选「工作」，千问办公开启连接器。'
          f'试着问「{ASK_QUESTION["zh"]}」',
}
VOICE = {
    'en': ('Open the setup guide', 'Talk to ChatGPT while you play',
           'In ChatGPT on the web or desktop, start a chat, type @ and pick ForeverLink, then click the voice '
           'button. Back in WoW, ask “Is my talent build OK?”'),
    'zh': ('打开图文教程', '边玩边语音问 ChatGPT',
           '在 ChatGPT 网页版或桌面版新开对话，输入 @ 选 ForeverLink，再点语音按钮。'
           '回到游戏，问「我这个天赋可以的吧？」'),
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


def body_lines(body, limit=BODY_WIDTH):
    count = 0
    for paragraph in body.split('\n'):
        count += 1
        width = 0
        # Wrap ASCII words as units and allow wrapping between CJK glyphs.
        for token in re.findall(r'[!-~]+| +|[^ -~]', paragraph):
            pixels = sum(0.55 if ' ' <= char <= '~' else 1 for char in token) * FONT_SIZE
            if pixels > limit:
                raise AssertionError(f'Guide body word exceeds {limit} px: {token!r}')
            if width + pixels > limit:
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
                if path.name == 'Copy.lua':
                    literal = literal.replace('×', '')  # "name ×count" in the chat font, which has Latin-1.
                line = source.count('\n', 0, match.start()) + 1
                for char in literal:
                    if char == '\n':
                        line += 1
                    elif not allowed_glyph(char):
                        errors.append(f'{path.name}:{line}: {char!r} (U+{ord(char):04X})')
        self.assertFalse(errors, '\n'.join(errors))


@unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
class GuideTest(unittest.TestCase):
    def test_native_frame_and_reduced_client_fallback(self):
        for locale in ('enUS', 'zhCN'):
            for state in ('new', 'fallback'):
                with self.subTest(locale=locale, state=state):
                    self.assertIn('verified', run(locale, state, 'skin'))
        for file in (GUIDE, ADDON / 'Copy.lua', ADDON / 'Options.lua'):
            self.assertNotRegex(file.read_text(), r':Set(?:Font|Spacing|Scale)\(')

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

    def test_first_page_saves_the_character_or_leads_to_the_download(self):
        for locale, state, client, following in (
            ('zhCN', 'unsaved', '客户端已装好，读取我的角色', '还没装客户端'),
            ('enUS', 'unsaved', 'App installed: read my character', 'Not installed'),
            ('zhCN', 'new', '客户端已装好', '还没装客户端'),
            ('zhCN', 'unsavedhelper', '客户端已装好，读取我的角色', '下一步'),
        ):
            with self.subTest(locale=locale, state=state):
                out = run(locale, state)
                self.assertIn('page=1\n', out)
                self.assertIn(f'client={client} next={following}\n', out)
                note = '客户端就能读到你的角色' if locale == 'zhCN' else 'Then the desktop app can read your character.'
                self.assertEqual(note in out, state != 'new')
                self.assertLessEqual(sum(0.55 if ' ' <= c <= '~' else 1 for c in client) * 12, 230 - 12)

    def test_the_addon_knows_whether_the_game_saved_before(self):
        source = (ADDON / 'ForeverLink.lua').read_text(encoding='utf-8')
        self.assertLess(source.index('ForeverLinkUnsaved = ForeverLinkDB == nil'),
                        source.index('ForeverLinkDB = ForeverLinkDB or {}'))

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
            for state, install_pages in (('new', {'download', 'install'}), ('unsaved', {'download', 'install'}),
                                         ('mac', {'mac1', 'mac2'})):
                with self.subTest(locale=locale, state=state):
                    output = run(locale, state)
                    generic = 'Other assistants with remote MCP and OAuth: add the server URL and connect.'
                    self.assertEqual(output.count(generic), 1 if lang == 'en' else 0)
                    if lang == 'en':
                        self.assertNotRegex(output, r'(?i)Doubao|Qwen|Kimi|WorkBuddy|CodeBuddy')
                    pages = list(rendered_bodies(output))
                    headings = [line.removeprefix('head=') for line in output.splitlines() if line.startswith('head=')]
                    scenarios = [i for i, head in enumerate(headings) if head == SCENARIO_HEADING[lang]]
                    uses = USES[lang]
                    first = len(pages) - 2 - len(uses)
                    self.assertEqual(scenarios, list(range(first, len(pages) - 2)))
                    expected = {'intro', 'approve', 'consent', 'ask', 'trouble'} | apps | install_pages
                    self.assertCountEqual([page for page, _, _ in pages],
                                          [f'{id}-{lang}' for id in expected | {'voice'}] + [f'ask-{use}-{lang}' for use in uses])
                    for i, use, (name, questions) in zip(scenarios, uses, QUESTION_ALLOWLIST[lang].items()):
                        self.assertEqual(pages[i], (f'ask-{use}-{lang}', questions[0], '\n'.join(questions)))
                        self.assertIn(f'tab\t{SCENARIO_HEADING[lang]}\t{name}\t', output)
                    _, heading, voice = VOICE[lang]
                    self.assertEqual(pages[-2], (f'voice-{lang}', '', voice))
                    self.assertEqual(headings[-2], heading)
                    layout = [tuple(map(int, line.split('\t')[1:])) for line in output.splitlines()
                              if line.startswith('layout\t')]
                    self.assertEqual(len(layout), len(pages))
                    for height, content, bottom, after in layout:
                        self.assertEqual(height, content + 90)
                        self.assertLessEqual(after, content)
                        self.assertGreaterEqual(after - bottom, 5)
                    self.assertGreater(layout[first][0], layout[first - 1][0])
                    bodies = {page: body for page, _, body in pages[:first] + pages[-1:]}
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
                    why = bodies[f"{'mac1' if state == 'mac' else 'download'}-{lang}"].split('\n')[0]
                    self.assertEqual(why, WHY[lang])
                    self.assertEqual(ask, ASK_BODY[lang])
                    self.assertNotRegex(intro + ask, r'craft for gold|做什么最赚金币')
                    self.assertEqual(intro.split('\n')[0], {
                        'en': 'Find out what to sell from your professions, stock and prices, review your fights and improve your character.',
                        'zh': '让 AI 按你的专业、库存和行情分析该卖什么，也能复盘战斗、提升角色。'}[lang])
                    url = 'https://mcp.wowforeverlink.com/mcp'
                    chatgpt = bodies[f'chatgpt-{lang}']
                    self.assertIn('Connect', chatgpt)
                    self.assertNotRegex(chatgpt, r'custom MCP|OAuth|ZIP|付费|paid')
                    listing = 'https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa'
                    self.assertIn((f'chatgpt-{lang}', listing, chatgpt), pages)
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
                    for i, (page, copy, body) in enumerate(pages):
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
                            self.assertFalse(re.search(r'(?m)^[，。、：；！？）」》]', body))
                    self.assertEqual(pages[-1][1], ISSUES)
                    self.assertIn('/flk guide', pages[-1][2])
                    self.assertEqual(pages[-1][2].splitlines()[-1], FEEDBACK[locale])
                    install = 'mac2' if state == 'mac' else 'install'
                    body = bodies[f'{install}-{lang}']
                    self.assertIn('完全退出并重开' if lang == 'zh' else 'fully quit and reopen WoW', body)
                    self.assertNotIn('/reload', body)

    def test_china_guide_differs_only_in_the_raid_leader_question(self):
        for locale, lang in (('enUS', 'en'), ('zhCN', 'zh')):
            for elsewhere, china in (('new', 'cn'), ('helper', 'cnhelper')):
                with self.subTest(locale=locale, state=china):
                    out = run(locale, china)
                    self.assertNotRegex(out, 'I lead the raid|团长|灭团')
                    pages = {page: (copy, body) for page, copy, body in rendered_bodies(out)}
                    wanted = {page: (copy, body) for page, copy, body in rendered_bodies(run(locale, elsewhere))}
                    wanted.pop('ask-wipe-en', None)
                    self.assertEqual(list(pages), list(wanted))
                    self.assertEqual(pages, wanted)

    def test_connection_tab_layout_is_preserved_and_scenarios_have_one_row(self):
        for locale, lang, apps in (
            ('enUS', 'en', ('ChatGPT', 'Claude', 'Gemini', 'Grok', 'Perplexity', 'Le Chat by Mistral')),
            ('zhCN', 'zh', ('ChatGPT', '豆包', '千问办公', 'Kimi 工作')),
        ):
            for state in ('new', 'mac'):
                with self.subTest(locale=locale, state=state):
                    tabs = [(head, name, *map(int, geometry))
                            for _, head, name, *geometry in (line.split('\t') for line in
                                run(locale, state).splitlines() if line.startswith('tab\t'))]
                    connection, scenarios = tabs[:len(apps)], tabs[len(apps):]
                    self.assertEqual([tab[1] for tab in connection], list(apps))
                    for i, tab in enumerate(connection):
                        self.assertEqual(tab[3], connection[0][3] - (i // 4) * 27)
                        self.assertGreaterEqual(tab[2], 10)
                        self.assertLessEqual(tab[2] + tab[4], 522)
                        if i % 4:
                            previous = connection[i - 1]
                            self.assertEqual(tab[2] - previous[2] - previous[4], 5)
                    self.assertEqual([tab[1] for tab in scenarios], list(QUESTION_ALLOWLIST[lang]))
                    self.assertEqual({tab[0] for tab in scenarios}, {SCENARIO_HEADING[lang]})
                    self.assertEqual({tab[3] for tab in scenarios}, {connection[0][3]})
                    for left, right in zip(scenarios, scenarios[1:]):
                        self.assertLessEqual(left[2] + left[4], right[2])
                    self.assertLessEqual(scenarios[-1][2] + scenarios[-1][4], 522)

    def test_every_example_question_is_on_the_allowlist(self):
        for locale, lang in (('enUS', 'en'), ('zhCN', 'zh'), ('zhTW', 'zh')):
            allowed = {question for questions in QUESTION_ALLOWLIST[lang].values() for question in questions} | {ASK_QUESTION[lang]}
            output = run(locale, 'new')
            headings = [line.removeprefix('head=') for line in output.splitlines() if line.startswith('head=')]
            examples = set()
            for head, (_, copy, body) in zip(headings, rendered_bodies(output)):
                examples.update(en or zh for en, zh in re.findall(r'“([^”]+)”|「([^」]+)」', body)
                                if re.search(r'[?？]', en or zh))
                if head == SCENARIO_HEADING[lang]:
                    examples.update([copy, *body.splitlines()])
            with self.subTest(locale=locale):
                self.assertTrue(examples)
                self.assertFalse(examples - allowed)

    def test_guide_does_not_create_an_art_prompt_overlay(self):
        source = GUIDE.read_text(encoding='utf-8')
        self.assertNotRegex(source, r'\b(?:artPrompt|promptBackground|ASK_PROMPT_BOUNDS|INTRO_PROMPT_BOUNDS)\b')

    def test_guide_command_without_guide_and_feedback_help(self):
        for locale in ('enUS', 'zhCN', 'zhTW'):
            with self.subTest(locale=locale):
                result = subprocess.run(
                    ['luajit', str(ROOT / 'tests/addon_harness.lua'), str(ADDON / 'ForeverLink.lua'),
                     'guide-command', locale], capture_output=True, encoding='utf-8', check=True)
                lang = 'zhCN' if locale == 'zhTW' else locale
                self.assertEqual(result.stdout.splitlines(), [f'restart={RESTART[lang]}', f'feedback={FEEDBACK[lang]}'])

    def test_tab_names_fit_their_buttons(self):
        for locale in ('enUS', 'zhCN'):
            for line in run(locale, 'new').splitlines():
                if line.startswith('tab\t'):
                    name, width = line.split('\t')[2], int(line.split('\t')[5])
                    pixels = sum(0.55 if ' ' <= char <= '~' else 1 for char in name) * 12
                    self.assertLessEqual(pixels, width - 12, name)

    def test_reload_stays_quiet(self):
        self.assertIn('shown=0 printed=0', run('enUS', 'reload'))

    def test_reload_after_helper_install_continues_at_step_3(self):
        out = run('zhCN', 'helperreload')
        self.assertIn('shown=1', out)
        self.assertIn('page=4', out)

    def test_every_picture_the_guide_names_is_shipped(self):
        names = {name for locale in ('enUS', 'zhCN') for state in ('new', 'mac')
                 for name, _, _ in rendered_bodies(run(locale, state))}
        for name in names:
            if name.startswith('intro-'):
                continue  # Live portrait, computer and portal, checked by the home suite.
            art = ADDON / 'Media' / f'{name}.tga'
            self.assertTrue(art.is_file(), art)
            header = art.read_bytes()
            width, height = int.from_bytes(header[12:14], 'little'), int.from_bytes(header[14:16], 'little')
            self.assertEqual((width, height), (1024, 512), art)
            if name.startswith(('ask', 'voice')):
                self.assertEqual(header[2], 10, art)  # RLE true color
                self.assertEqual(header[16:18], bytes((24, 0)), art)  # RGB, no alpha, bottom-left origin

    def test_toc_loads_helper_marker_before_guide(self):
        toc = (ROOT / 'addon/ForeverLink/ForeverLink.toc').read_text().split()
        self.assertLess(toc.index('Helper.lua'), toc.index('Guide.lua'))
        self.assertLess(toc.index('Guide.lua'), toc.index('Options.lua'))
        self.assertNotIn('installed', (ROOT / 'addon/ForeverLink/Helper.lua').read_text())

    def test_settings_registration_commands_and_localized_contents(self):
        url = 'https://mcp.wowforeverlink.com/mcp'
        for api, locale, lang, state, recording, helper in (
            ('modern', 'enUS', 'en', 'helper', 'Addon installed and recording', 'ForeverLink desktop app installed'),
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


HINT_ONLY = ('quests', 'stuck', 'level', 'craft', 'week')


def play(locale, scenario):
    result = subprocess.run(['luajit', str(ROOT / 'tests/hints_harness.lua'), str(ADDON), locale, scenario],
                            capture_output=True, encoding='utf-8', stdin=subprocess.DEVNULL)
    if result.returncode:
        raise AssertionError(f'{locale} {scenario}: {result.stderr}')
    return [line.split('\t') for line in result.stdout.splitlines()]


@unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
class HintTest(unittest.TestCase):
    def test_moments_limits_and_links(self):
        for scenario in ('combat', 'leader', 'assistant', 'party', 'kill', 'reset', 'release', 'limits', 'ignored',
                         'clicked', 'wipes', 'scan', 'told', 'use', 'names', 'inside', 'encounter', 'arrival', 'retired', 'quiet', 'quests', 'stuck', 'level', 'craft', 'week', 'links', 'no-client', 'no-registry', 'off', 'auction', 'improve', 'log-off',
                         'china', 'relog', 'ask'):
            for locale in ('enUS', 'zhCN'):
                with self.subTest(scenario=scenario, locale=locale):
                    play(locale, scenario)

    def test_the_box_holds_the_agreed_question_and_fits(self):
        for locale, lang in (('enUS', 'en'), ('zhCN', 'zh'), ('zhTW', 'zh')):
            for scenario, key in (('box', 'Ctrl+C'), ('mac', 'Command+C'), ('priest', 'Ctrl+C')):
                with self.subTest(locale=locale, scenario=scenario):
                    boxes = [row[1:] for row in play(locale, scenario) if row[0] == 'box']
                    self.assertEqual([row[0] for row in boxes], ['wipe'] * (lang == 'en') + ['lost', 'fight', 'sell', 'improve', 'quests', 'stuck', 'level', 'cap', 'craft', 'week'])
                    for kind, width, height, hint, question in boxes:
                        if kind in HINT_ONLY:
                            self.assertTrue(question)
                        else:
                            wanted = MAIN_QUESTIONS[lang][{'lost': 'fight', 'cap': 'improve'}.get(kind, kind)]
                            self.assertEqual(question, wanted)
                        self.assertIn(key, hint)
                        # 40 px above the question, 36 px below it for the copy key.
                        self.assertLessEqual(body_lines(question, int(width)) * LINE_HEIGHT, int(height) - 76, question)

    def test_every_hint_is_one_short_line_with_one_link(self):
        for locale, limit in (('enUS', 125), ('zhCN', 60)):
            seen = set()
            for scenario in ('leader', 'combat', 'kill', 'auction', 'improve', 'log-off', 'wipes', 'scan', 'quests', 'stuck', 'level', 'craft', 'week'):
                for row in play(locale, scenario):
                    kinds = re.findall(r'\|Haddon:ForeverLink:(\w+?)(?::\d+)?\|h', row[1]) if row[0] == 'chat' else []
                    if kinds:
                        self.assertEqual(len(kinds), 1)
                        seen.update(kinds)
                        plain = re.sub(r'\|H.*?\|h|\|h|\|c\w{8}|\|r', '', row[1])
                        self.assertNotIn('|', plain)
                        if locale == 'zhCN':  # the length of names in the Chinese client
                            plain = re.sub(r'Fixture Craft \d+', '工程学', plain)
                            plain = re.sub(r'Fixture [A-Z][a-z]+(?: \d+)?', '拉格纳罗斯', plain)
                        self.assertLessEqual(len(plain), limit, plain)
                        if kinds != ['log']:
                            self.assertRegex(plain, 'for ChatGPT or another AI|问 ChatGPT 等 AI')
            self.assertEqual(seen, {'lost', 'fight', 'sell', 'improve', 'log', 'cap', *HINT_ONLY} | ({'wipe'} if locale == 'enUS' else set()))

    def test_the_question_about_one_profession_fits_too(self):
        lines = re.findall(r'craftOf = "(.*)"', (ADDON / 'Guide.lua').read_text())
        self.assertEqual(len(lines), 2)
        for line, name in zip(lines, ('工程学', 'Leatherworking')):
            self.assertLessEqual(body_lines(line % name, 396) * LINE_HEIGHT, 74)

    def test_the_cloud_still_knows_every_kind_old_and_new(self):
        schema = (ROOT / 'server/live-schema.mjs').read_text()
        known = set(re.findall(r"'(\w+)'", re.search(r'hintKinds = \[(.*?)\]', schema, re.S)[1]))
        lua = (ADDON / 'Hints.lua').read_text()
        order = set(re.findall(r'"(\w+)"', re.search(r'local ORDER = \{(.*?)\}', lua)[1]))
        retired = {'reward', 'bags'}
        self.assertFalse(order & retired)
        self.assertEqual(known, order | retired | {'off'})

    def test_settings_name_both_switches_and_fit(self):
        for locale in ('enUS', 'zhCN'):
            options = [row[1] for row in play(locale, 'options') if row[0] == 'option']
            self.assertEqual(len(options), 2)
            self.assertLessEqual(body_lines(options[0], 480), 2)
            self.assertRegex(options[0], 'names and combat numbers|队友的名字和战斗数据')
            self.assertEqual(body_lines(options[1], 480), 1)
            self.assertEqual([row[1] for row in play(locale, 'china-options') if row[0] == 'option'], options[1:])

    def test_hints_load_after_the_box_and_the_questions(self):
        toc = (ADDON / 'ForeverLink.toc').read_text().split()
        self.assertLess(toc.index('Copy.lua'), toc.index('Hints.lua'))
        self.assertLess(toc.index('Guide.lua'), toc.index('Hints.lua'))
        self.assertLess(toc.index('Hints.lua'), toc.index('Options.lua'))


@unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
class AddonStateTest(unittest.TestCase):
    def test_combat_log_survives_the_client_call_limit(self):
        for args in (['combat-log'], ['combat-log', 'query']):
            with self.subTest(args=args):
                lua(*args)

    def test_a_manual_combat_log_off_is_remembered_everywhere(self):
        lua('combat-log-hand')
        lua('combat-log-hand', 'cn')

    def test_china_realms_never_log_combat_or_name_the_group(self):
        for client in ('us', 'us-zh', 'unread-en', 'cn', 'cn-region', 'cn-portal', 'cn-locale'):
            for saved in ('fresh', 'old', 'owned'):
                with self.subTest(client=client, saved=saved):
                    lua('fights', client, saved)

    def test_a_namesakes_battleground_score_is_never_the_players(self):
        lua('pvp-location')

    def test_owned_auction_prices_are_read_per_row(self):
        lua('owned-prices')


def lua(*args):
    result = subprocess.run(['luajit', str(ROOT / 'tests/addon_harness.lua'), str(ADDON / 'ForeverLink.lua'), *args],
                            capture_output=True, encoding='utf-8', stdin=subprocess.DEVNULL)
    if result.returncode:
        raise AssertionError(result.stderr)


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


if __name__ == '__main__':
    unittest.main()
