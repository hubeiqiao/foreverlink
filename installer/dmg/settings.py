# The window that asks the player to drag ForeverLink into Applications. dmgbuild adds background@2x.png by itself.
format = 'UDZO'
files = ['dist/ForeverLink.app']
symlinks = {'Applications': '/Applications'}
background = 'installer/dmg/background.png'
window_rect = ((240, 200), (660, 452))  # The title bar takes 32 of it.
default_view = 'icon-view'
show_status_bar = show_tab_view = show_toolbar = show_pathbar = show_sidebar = False
icon_size = 128
text_size = 14
icon_locations = {'ForeverLink.app': (165, 190), 'Applications': (495, 190)}
