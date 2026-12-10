"""Tells the addon that the ForeverLink helper runs on this PC, so its first-login guide stays hidden.

The addon ships an empty Helper.lua; addon managers restore that copy on every update, so the
companion rewrites it whenever it differs. The game reads it at the next login or /reload.
"""
from pathlib import Path

MARK = 'ForeverLinkHelper = { installed = true }\n'


def mark_helper(game):
    target = Path(game) / 'Interface' / 'AddOns' / 'ForeverLink' / 'Helper.lua'
    if not target.parent.is_dir():
        return False
    try:
        if target.read_text(encoding='utf-8') == MARK:
            return False
    except OSError:
        pass
    target.write_text(MARK, encoding='utf-8')
    return True
