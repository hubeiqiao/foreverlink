import sys
SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif"
GOLD = "#c9a45c"; TEXT = "#ece5d3"; MUTED = "#8f99a9"; BOX = "#1a2230"
C = {"L": "#4fd1c5", "S": "#e0b860", "A": "#a98bf5"}
cats = [
 ("Character & gear", [
  ("Equipped items & enchants", "LSA"), ("Gear upgrades & BiS rank", "LA"), ("Durability & repair quote", "LS"),
  ("Combat stats & resistances", "LS"), ("Buffs", "LS"), ("Talents & legacy tree", "L"),
  ("Hunter pet", "LS"), ("Action bars, macros, spells", "LS"), ("Honor & PvP rank", "LSA"),
  ("Played time, bind, riding", "LS"), ("Achievement & collection counts", "LS")]),
 ("Inventory & bank", [
  ("Bags & money", "LA"), ("Personal bank", "LSA"), ("Ammo & quiver stock", "LS"),
  ("Reagent counts for crafting", "LSA"), ("Mail & binding counts", "A"), ("Currencies", "LS")]),
 ("Quests & progression", [
  ("Quest log & objectives", "L"), ("Completed quest history", "A"), ("Quest chains & givers", "LA"),
  ("Quests NPCs actually offer", "L"), ("Next steps & rewards", "LA"), ("Reputation standing", "L"),
  ("Reputation plan", "LA"), ("Attunements", "A"), ("Raid lockouts", "L")]),
 ("Professions & crafting", [
  ("Profession ranks", "L"), ("Known recipes & reagents", "LA"), ("Full-scan market depth", "LA"),
  ("Craft plans", "LA"), ("Vendor price & binding", "LA")]),
 ("Economy & auction house", [
  ("Scanned AH prices", "LA"), ("60-day price history", "LA"), ("Own auction listings", "LS"),
  ("Sales, expiries & deposits", "LS"), ("Gold ledger & income", "LA"), ("Net worth estimate", "LA"),
  ("Vendor flips", "LA")]),
 ("Combat & dungeons", [
  ("Boss encounters", "L"), ("Personal & pet damage", "L"), ("Own loot", "L"),
  ("Farm gold per hour", "LA"), ("Instance runs", "A"), ("Raid readiness", "LS")]),
]
for _, items in cats:
    for n, _ in items: assert len(n) <= 31, n
W = 1200; M = 28; G = 18; CW = (W - 2*M - 2*G) / 3
RH = 27; HEAD = 54; PAD = 14
LEG_H = 64
rows = [cats[:3], cats[3:]]
rh = [HEAD + max(len(c[1]) for c in r)*RH + PAD for r in rows]
H = M + LEG_H + rh[0] + G + rh[1] + M
o = []; a = o.append
def esc(s): return s.replace("&", "&amp;")
a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H:.0f}" width="{W}" height="{H:.0f}" role="img" aria-labelledby="t d">')
a('<title id="t">What ForeverLink can see</title>')
desc = "; ".join(f"{c}: " + ", ".join(f"{n} ({'/'.join({'L':'live','S':'saved','A':'addon'}[k] for k in s)})" for n, s in items) for c, items in cats)
a(f'<desc id="d">{esc(desc)}</desc>')
a(f'<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121822"/><stop offset="1" stop-color="#0c1017"/></linearGradient></defs>')
a(f'<rect width="{W}" height="{H:.0f}" rx="22" fill="url(#bg)"/>')
a(f'<rect x="6" y="6" width="{W-12}" height="{H-12:.0f}" rx="18" fill="none" stroke="{GOLD}" stroke-opacity="0.35"/>')
# legend
leg = [("L", "Live", "ForeverLink addon events and game logs"), ("S", "Saved", "ForeverLink SavedVariables or last capture"), ("A", "Addon", "Questie, Auctionator, Journalator and others")]
lx = M + 8; ly = M + 30
for k, name, sub in leg:
    a(f'<circle cx="{lx+7}" cy="{ly-5}" r="7" fill="{C[k]}"/>')
    a(f'<text x="{lx+22}" y="{ly}" font-family="{SANS}" font-size="15" font-weight="700" fill="{TEXT}">{name}</text>')
    a(f'<text x="{lx+22 + len(name)*9 + 8}" y="{ly}" font-family="{SANS}" font-size="13" fill="{MUTED}">{esc(sub)}</text>')
    lx += 22 + len(name)*9 + 8 + len(sub)*6.4 + 40
y0 = M + LEG_H
for ri, r in enumerate(rows):
    for ci, (title, items) in enumerate(r):
        x = M + ci*(CW + G)
        a(f'<rect x="{x:.1f}" y="{y0}" width="{CW:.1f}" height="{rh[ri]}" rx="12" fill="{BOX}" stroke="{GOLD}" stroke-opacity="0.45" stroke-width="1.2"/>')
        a(f'<text x="{x+20:.1f}" y="{y0+34}" font-family="{SANS}" font-size="17" font-weight="700" fill="{GOLD}">{esc(title)}</text>')
        a(f'<line x1="{x+20:.1f}" y1="{y0+HEAD-8}" x2="{x+CW-20:.1f}" y2="{y0+HEAD-8}" stroke="{GOLD}" stroke-opacity="0.18"/>')
        for i, (name, src) in enumerate(items):
            yy = y0 + HEAD + i*RH + 17
            if i % 2 == 1:
                a(f'<rect x="{x+10:.1f}" y="{yy-18}" width="{CW-20:.1f}" height="{RH}" rx="6" fill="#ffffff" fill-opacity="0.025"/>')
            a(f'<text x="{x+20:.1f}" y="{yy}" font-family="{SANS}" font-size="14" fill="{TEXT}">{esc(name)}</text>')
            for j, k in enumerate("LSA"):
                dx = x + CW - 76 + j*24; dy = yy - 5
                if k in src:
                    a(f'<circle cx="{dx:.1f}" cy="{dy}" r="6.5" fill="{C[k]}"/>')
                else:
                    a(f'<circle cx="{dx:.1f}" cy="{dy}" r="6" fill="none" stroke="{MUTED}" stroke-opacity="0.35" stroke-width="1.2"/>')
    y0 += rh[ri] + G
a('</svg>')
open(sys.argv[1], "w").write("\n".join(o) + "\n")
