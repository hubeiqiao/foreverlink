import sys
SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace"
GOLD = "#c9a45c"; TEAL = "#4fd1c5"; TEXT = "#ece5d3"; MUTED = "#9aa4b4"; BOX = "#1a2230"; RED = "#c98172"
o = []
a = o.append
W, H = 1200, 624
a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-labelledby="t d">')
a('<title id="t">How ForeverLink works</title>')
a('<desc id="d">The ForeverLink addon in the WoW Forever client writes records to the game log and SavedVariables files. A local Python companion reads those files and serves eight read-only MCP tools, either over stdio to a local AI client or through a Cloudflare Worker in your own account to ChatGPT. It never reads memory, injects code, sends input or changes game files.</desc>')
a(f'''<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121822"/><stop offset="1" stop-color="#0c1017"/></linearGradient>
<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="{TEAL}" stop-opacity="0.16"/><stop offset="1" stop-color="{TEAL}" stop-opacity="0"/></radialGradient>
<marker id="ag" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="{GOLD}"/></marker>
<marker id="at" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="{TEAL}"/></marker>
</defs>''')
a(f'<rect width="{W}" height="{H}" rx="22" fill="url(#bg)"/>')
a(f'<rect x="6" y="6" width="{W-12}" height="{H-12}" rx="18" fill="none" stroke="{GOLD}" stroke-opacity="0.35"/>')
# zone
a(f'<rect x="24" y="44" width="1152" height="384" rx="16" fill="#ffffff" fill-opacity="0.015" stroke="{GOLD}" stroke-opacity="0.45" stroke-dasharray="6 6"/>')
a(f'<text x="44" y="74" font-family="{SANS}" font-size="13" font-weight="600" letter-spacing="2" fill="{GOLD}">YOUR COMPUTER</text>')
xs = [48, 278, 508, 738, 968]; BW = 184; TOP = 96; BH = 242
def box(x, y, w, h, accent=GOLD, op=0.7):
    a(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="{BOX}" stroke="{accent}" stroke-opacity="{op}" stroke-width="1.5"/>')
def t(x, y, s, size=14, fill=TEXT, weight=400, mono=False, anchor="middle", extra=""):
    s = s.replace("&", "&amp;").replace("<", "&lt;")
    a(f'<text x="{x}" y="{y}" font-family="{MONO if mono else SANS}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}"{extra}>{s}</text>')
def chip(x, y, w, h, accent, op=0.55):
    a(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="#0f141c" stroke="{accent}" stroke-opacity="{op}"/>')
# A game client
x = xs[0]; cx = x + BW/2
box(x, TOP, BW, BH)
t(cx, TOP+34, "WoW Forever", 18, weight=700)
t(cx, TOP+56, "_forever_ client", 12, MUTED, mono=True)
a(f'<ellipse cx="{cx}" cy="{TOP+118}" rx="96" ry="44" fill="url(#glow)"/>')
chip(x+16, TOP+80, BW-32, 64, TEAL, 0.9)
t(cx, TOP+107, "ForeverLink addon", 14, weight=700)
t(cx, TOP+128, "records your character", 12, MUTED)
chip(x+16, TOP+158, BW-32, 64, GOLD, 0.35)
t(cx, TOP+185, "Optional addons", 14, weight=600)
t(cx, TOP+206, "Questie, Auctionator…", 12, MUTED)
# B files
x = xs[1]; cx = x + BW/2
box(x, TOP, BW, BH)
t(cx, TOP+34, "Game files", 18, weight=700)
t(cx, TOP+56, "written by the game", 12, MUTED)
rows = [("Logs/General.log", "live, within seconds", TEAL), ("WoWCombatLog*.txt", "boss encounters", TEAL), ("SavedVariables", "on /reload or logout", GOLD)]
for i, (f, s, c) in enumerate(rows):
    y = TOP + 76 + i*54
    chip(x+14, y, BW-28, 46, c, 0.5)
    t(cx, y+20, f, 12.5, TEXT, mono=True)
    t(cx, y+37, s, 11.5, MUTED)
# C companion
x = xs[2]; cx = x + BW/2
box(x, TOP, BW, BH, TEAL, 0.8)
t(cx, TOP+34, "Companion", 18, weight=700)
t(cx, TOP+56, "companion.py · live.py", 11.5, MUTED, mono=True)
t(cx, TOP+72, "snapshot.py", 11.5, MUTED, mono=True)
for i, s in enumerate(["Selects one character", "Filters other players", "Raw logs stay local", "Read-only"]):
    y = TOP + 112 + i*30
    a(f'<path d="M{x+22},{y-5} l4,4 l8,-8" fill="none" stroke="{TEAL}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>')
    t(x+42, y, s, 13.5, TEXT, anchor="start")
# D local MCP
x = xs[3]; cx = x + BW/2
box(x, TOP, BW, BH)
t(cx, TOP+34, "MCP server", 18, weight=700)
t(cx, TOP+56, "local-mcp.mjs · stdio", 11.5, MUTED, mono=True)
tools = ["character", "journal", "equipment", "economy", "activity", "readiness", "combat", "professions"]
for i, s in enumerate(tools):
    col, row = i % 2, i // 2
    tx = x + 16 + col*78; ty = TOP + 80 + row*38
    chip(tx, ty, 74, 28, GOLD, 0.35)
    t(tx+37, ty+18.5, s, 10.5 if len(s) > 9 else 11.5, TEXT, mono=True)
# E AI clients
x = xs[4]; cx = x + BW/2
box(x, TOP, BW, BH, TEAL, 0.8)
t(cx, TOP+34, "AI assistant", 18, weight=700)
t(cx, TOP+56, "stdio MCP clients", 12, MUTED)
for i, s in enumerate(["Claude Desktop", "Claude Code", "Codex", "Gemini CLI", "Cursor"]):
    t(cx, TOP+96 + i*28, s, 14.5, TEXT)
# arrows top row
MID = TOP + 121
for i in range(4):
    x1 = xs[i] + BW + 4; x2 = xs[i+1] - 4
    col = TEAL if i >= 2 else GOLD
    a(f'<line x1="{x1}" y1="{MID}" x2="{x2}" y2="{MID}" stroke="{col}" stroke-width="2" marker-end="url(#{"at" if i>=2 else "ag"})"/>')
# never row
ny = 392
a(f'<line x1="48" y1="{ny-30}" x2="1152" y2="{ny-30}" stroke="{GOLD}" stroke-opacity="0.18"/>')
nevers = ["No memory reading", "No code injection", "No input automation", "No game file changes", "No trades or auction posts"]
def place(items, x0, x1):
    ws = [len(v)*6.6 + 24 for v in items]
    g = (x1 - x0 - sum(ws)) / max(1, len(items) - 1)
    px = x0
    for v, w in zip(items, ws):
        a(f'<g stroke="{RED}" stroke-width="1.6" stroke-linecap="round" stroke-opacity="0.85"><circle cx="{px+7}" cy="{ny-4}" r="7" fill="none"/><path d="M{px+4},{ny-7} l6,6 M{px+10},{ny-7} l-6,6"/></g>')
        t(px+22, ny+1, v, 13, MUTED, anchor="start")
        px += w + g
place(nevers[:3], 48, 560)
place(nevers[3:], 660, 1152)
# bottom row: worker & chatgpt
BY = 470; BH2 = 124
x = xs[3]; cx = x + BW/2
box(x, BY, BW, BH2, GOLD, 0.7)
t(cx, BY+32, "Cloudflare Worker", 17, weight=700)
t(cx, BY+52, "worker.mjs", 11.5, MUTED, mono=True)
t(cx, BY+80, "in your own account", 13, TEXT)
t(cx, BY+101, "OAuth · PKCE S256", 12.5, MUTED)
x = xs[4]; cx = x + BW/2
box(x, BY, BW, BH2, TEAL, 0.8)
t(cx, BY+32, "ChatGPT", 17, weight=700)
t(cx, BY+52, "and remote MCP clients", 12, MUTED)
t(cx, BY+80, "custom MCP connector", 13, TEXT)
t(cx, BY+101, "same eight tools", 12.5, MUTED)
# companion -> worker elbow
cx = xs[2] + BW/2; wy = BY + BH2/2
a(f'<path d="M{cx},{TOP+BH+4} V{wy} H{xs[3]-4}" fill="none" stroke="{GOLD}" stroke-width="2" stroke-dasharray="7 5" marker-end="url(#ag)"/>')
t(cx-14, wy - 50, "optional HTTPS upload", 13, GOLD, weight=600, anchor="end")
t(cx-14, wy - 30, "normalized snapshots,", 12.5, MUTED, anchor="end")
t(cx-14, wy - 12, "live observations, bounded history", 12.5, MUTED, anchor="end")
a(f'<line x1="{xs[3]+BW+4}" y1="{wy}" x2="{xs[4]-4}" y2="{wy}" stroke="{TEAL}" stroke-width="2" marker-end="url(#at)"/>')
a('</svg>')
open(sys.argv[1], "w").write("\n".join(o) + "\n")
