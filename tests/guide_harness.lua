-- Runs addon/ForeverLink/Guide.lua against stubbed WoW UI APIs.
-- Usage: luajit tests/guide_harness.lua <Guide.lua> <locale> <state>
-- State: new | seen | oldseen | mac | helper | helperdone | reload | helperreload
local path, locale, state = arg[1], arg[2] or "enUS", arg[3] or "new"
local printed, shown, timers = {}, {}, {}
local function frame(name)
  local f = { scripts = {}, events = {}, text = "" }
  setmetatable(f, { __index = function(_, k) return function() end end })
  function f:RegisterEvent(e) self.events[e] = true end
  function f:UnregisterEvent(e) self.events[e] = nil end
  function f:SetScript(k, fn) self.scripts[k] = fn end
  function f:SetText(t) self.text = t end
  function f:GetText() return self.text end
  function f:SetPoint(_, _, y) self.y = y end
  function f:SetShown(visible) self.visible = visible end
  function f:SetTexture(texture) self.texture = texture end
  function f:Show() shown[#shown + 1] = name or "?" end
  function f:CreateFontString() return frame() end
  function f:CreateTexture() return frame() end
  if name then _G[name] = f end
  return f
end
function CreateFrame(_, name) return frame(name) end
UIParent, UISpecialFrames = {}, {}
function GetLocale() return locale end
function print(s) printed[#printed + 1] = s end
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
if state == "seen" or state == "helperdone" then ForeverLinkDB = { guideDone = true } end
if state == "oldseen" then ForeverLinkDB = { guideSeen = true } end
if state == "mac" then function IsMacClient() return true end end
if state == "helper" or state == "helperdone" or state == "helperreload" then ForeverLinkHelper = { installed = true } end
local watcher
local real = CreateFrame
function CreateFrame(kind, name, ...) local f = real(kind, name, ...); watcher = watcher or f; return f end
dofile(path)
assert(watcher.events.PLAYER_ENTERING_WORLD, "guide does not watch login")
watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", state ~= "reload" and state ~= "helperreload")
for _, fn in ipairs(timers) do fn() end
io.write("shown=", #shown, " printed=", #printed, "\n")
for _, line in ipairs(printed) do io.write(line, "\n") end
local guide = _G.ForeverLinkGuide
if guide then
  io.write("page=", tostring(guide.page), "\n")
  assert(type(ForeverLinkGuideShow) == "function")
  local function capture()
    local id = assert(guide.art.texture:match("([^\\]+)$"))
    local copy = guide.box.visible and guide.box:GetText() or ""
    assert(guide.box.visible == (rawget(guide.box, "value") ~= nil))
    assert(guide.hint.visible == guide.box.visible)
    if guide.box.visible then assert(copy == guide.box.value) end
    io.write("body\t", id, "\t", copy, "\t", (guide.body.text:gsub("\n", "\\n")), "\n")
  end
  for page = guide.page, #guide.dots do
    assert(guide.page == page)
    if page == 2 then
      io.write("head2=", guide.head.text, " copy2=", tostring(rawget(guide.box, "value")), "\n")
    end
    local otherAssistant = rawget(guide, "otherAssistant")
    if otherAssistant and otherAssistant.visible then
      assert(guide.tabs[1].visible)
      io.write("otherAssistant=", otherAssistant.text, "\n")
    end
    if guide.tabs[1].visible then
      for _, tab in ipairs(guide.tabs) do
        if tab.visible then
          assert(tab.y - 22 > guide.art.y, "assistant tab overlaps artwork")
          tab.scripts.OnClick(); capture()
        end
      end
    else
      capture()
    end
    guide.next.scripts.OnClick()
  end
  io.write("done=", tostring(ForeverLinkDB and ForeverLinkDB.guideDone), "\n")
end
