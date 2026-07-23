--// Summer Autofarm — MM2 helper
--// coins autofarm + anti afk. drag/minimize works on pc and mobile
--// light blue / white theme

local Players            = game:GetService("Players")
local TweenService       = game:GetService("TweenService")
local UserInputService   = game:GetService("UserInputService")
local RunService         = game:GetService("RunService")
local ReplicatedStorage  = game:GetService("ReplicatedStorage")
local VirtualUser        = game:GetService("VirtualUser")

local LocalPlayer = Players.LocalPlayer
local PlayerGui   = LocalPlayer:WaitForChild("PlayerGui")

-- everything lives here so the farm loop and the ui read the same values
local cfg = {
	autoFarm   = false,
	antiAFK    = true,
	farmSpeed  = 30,    -- studs/sec-ish, higher = snappier tweens
	loopDelay  = 0.18,
	-- what the collectible is called in-game. the summer event renamed
	-- coins to "beach balls"; we match any of these (lowercase substrings)
	-- against container/part names, so exact casing/spelling doesn't matter.
	targetNames = { "beachball", "beach", "ball", "coin", "collect" },
}

local stats = {
	coins   = 0,
	started = os.clock(),
}

--==================================================================
--  palette — soft light-blue -> white
--==================================================================
local C = {
	bgTop    = Color3.fromRGB(170, 212, 247),  -- window gradient: light blue (top)
	bgBot    = Color3.fromRGB(247, 251, 255),  -- window gradient: near white (bottom)
	card     = Color3.fromRGB(255, 255, 255),  -- card surface
	glass    = Color3.fromRGB(223, 229, 238),  -- frosted, faintly grey card
	glassTop = Color3.fromRGB(244, 247, 251),  -- lighter sheen at the top
	accent   = Color3.fromRGB(56, 138, 230),   -- primary blue
	accent2  = Color3.fromRGB(104, 182, 246),  -- lighter blue (gradient partner)
	trackOff = Color3.fromRGB(205, 219, 233),  -- toggle-off / slider track
	ink      = Color3.fromRGB(30, 52, 80),     -- primary text
	inkSoft  = Color3.fromRGB(104, 124, 150),  -- secondary text
}

local function corner(inst, r)
	local u = Instance.new("UICorner")
	u.CornerRadius = UDim.new(0, r or 8)
	u.Parent = inst
	return u
end

local function pad(inst, p)
	local u = Instance.new("UIPadding")
	u.PaddingLeft   = UDim.new(0, p)
	u.PaddingRight  = UDim.new(0, p)
	u.PaddingTop    = UDim.new(0, p)
	u.PaddingBottom = UDim.new(0, p)
	u.Parent = inst
	return u
end

-- smooth two-stop gradient; default flows top -> bottom
local function gradient(inst, c1, c2, rot)
	local g = Instance.new("UIGradient")
	g.Color = ColorSequence.new(c1, c2)
	g.Rotation = rot or 90
	g.Parent = inst
	return g
end

local function stroke(inst, col, thick, trans)
	local s = Instance.new("UIStroke")
	s.Color = col
	s.Thickness = thick or 1
	s.Transparency = trans or 0
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	s.Parent = inst
	return s
end

-- tiny tactile press feedback via UIScale
local function addPop(btn, down)
	local sc = Instance.new("UIScale")
	sc.Parent = btn
	local target = down or 0.9
	local function to(v)
		TweenService:Create(sc, TweenInfo.new(0.1, Enum.EasingStyle.Quad), { Scale = v }):Play()
	end
	btn.MouseButton1Down:Connect(function() to(target) end)
	btn.MouseButton1Up:Connect(function() to(1) end)
	btn.MouseLeave:Connect(function() to(1) end)
end

--==================================================================
--  root gui
--==================================================================
-- pick the highest layer we can reach so we draw over the game ui.
-- gethui() (protected) > CoreGui > PlayerGui, whatever the executor allows.
local guiParent = PlayerGui
do
	local ok, hui = pcall(function() return gethui and gethui() end)
	if ok and hui then
		guiParent = hui
	else
		local ok2, cg = pcall(function() return game:GetService("CoreGui") end)
		if ok2 and cg then guiParent = cg end
	end
end

-- wipe any leftover copy (old "Heatwave" build included) from every place it could live
for _, where in ipairs({ guiParent, PlayerGui, game:GetService("CoreGui") }) do
	pcall(function()
		for _, name in ipairs({ "SummerAutofarm", "Heatwave", "XHub" }) do
			local old = where:FindFirstChild(name)
			if old then old:Destroy() end
		end
	end)
end

local gui = Instance.new("ScreenGui")
gui.Name = "SummerAutofarm"
gui.ResetOnSpawn = false
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.IgnoreGuiInset = true
gui.DisplayOrder = 999999          -- sit on top of the game's own guis
if not pcall(function() gui.Parent = guiParent end) then
	gui.Parent = PlayerGui
end

-- main window
local WIN_W, WIN_H = 292, 340   -- default size (compact); resizable at runtime

local win = Instance.new("Frame")
win.Name = "Window"
win.AnchorPoint = Vector2.new(0, 0)
win.Position = UDim2.new(0.5, -WIN_W / 2, 0.5, -WIN_H / 2)
win.Size = UDim2.new(0, WIN_W, 0, WIN_H)
win.BackgroundColor3 = C.card
win.BorderSizePixel = 0
win.ZIndex = 2
win.Active = true             -- absorb clicks so they don't reach the game behind
win.ClipsDescendants = true   -- so collapsing to the bar hides the body
win.Parent = gui
corner(win, 16)

-- soft drop shadow so the panel feels like it floats (tracks drag + resize)
local shadow = Instance.new("ImageLabel")
shadow.Name = "Shadow"
shadow.BackgroundTransparency = 1
shadow.Image = "rbxassetid://6014261993"
shadow.ImageColor3 = Color3.fromRGB(24, 44, 76)
shadow.ImageTransparency = 0.45
shadow.ScaleType = Enum.ScaleType.Slice
shadow.SliceCenter = Rect.new(49, 49, 450, 450)
shadow.ZIndex = 1
shadow.Parent = gui
local function syncShadow()
	local p, s = win.Position, win.Size
	shadow.Position = UDim2.new(p.X.Scale, p.X.Offset - 22, p.Y.Scale, p.Y.Offset - 18)
	shadow.Size = UDim2.new(s.X.Scale, s.X.Offset + 44, s.Y.Scale, s.Y.Offset + 46)
end
win:GetPropertyChangedSignal("Position"):Connect(syncShadow)
win:GetPropertyChangedSignal("Size"):Connect(syncShadow)
syncShadow()

-- the whole window is one smooth light-blue -> white wash (no hard seams)
gradient(win, C.bgTop, C.bgBot, 90)
stroke(win, Color3.fromRGB(255, 255, 255), 1, 0.4)

--------------------------------------------------------------------
-- header (drag handle + minimize)
--------------------------------------------------------------------
local header = Instance.new("Frame")
header.Name = "Header"
header.Size = UDim2.new(1, 0, 0, 52)
header.BackgroundTransparency = 1     -- let the window gradient show through
header.BorderSizePixel = 0
header.Parent = win

-- soft hairline under the header instead of a hard color block
local divider = Instance.new("Frame")
divider.Size = UDim2.new(1, -24, 0, 1)
divider.Position = UDim2.new(0, 12, 1, -1)
divider.BackgroundColor3 = C.ink
divider.BackgroundTransparency = 0.9
divider.BorderSizePixel = 0
divider.Parent = header

-- rounded gradient badge as a little logo
local badge = Instance.new("Frame")
badge.Size = UDim2.new(0, 30, 0, 30)
badge.AnchorPoint = Vector2.new(0, 0.5)
badge.Position = UDim2.new(0, 12, 0.5, 0)
badge.BackgroundColor3 = C.accent
badge.BorderSizePixel = 0
badge.Parent = header
corner(badge, 9)
gradient(badge, C.accent2, C.accent, 115)
stroke(badge, Color3.fromRGB(255, 255, 255), 1, 0.55)

local sun = Instance.new("TextLabel")
sun.Size = UDim2.new(1, 0, 1, 0)
sun.BackgroundTransparency = 1
sun.Text = "☀"
sun.TextColor3 = Color3.fromRGB(255, 255, 255)
sun.TextSize = 18
sun.Font = Enum.Font.GothamBold
sun.Parent = badge

local titleWrap = Instance.new("Frame")
titleWrap.Size = UDim2.new(1, -110, 1, 0)
titleWrap.Position = UDim2.new(0, 50, 0, 0)
titleWrap.BackgroundTransparency = 1
titleWrap.Parent = header

local title = Instance.new("TextLabel")
title.Size = UDim2.new(1, 0, 0, 22)
title.Position = UDim2.new(0, 0, 0, 8)
title.BackgroundTransparency = 1
title.Text = "Summer Autofarm"
title.TextColor3 = C.ink
title.TextSize = 16
title.Font = Enum.Font.GothamBlack
title.TextXAlignment = Enum.TextXAlignment.Left
title.Parent = titleWrap
gradient(title, Color3.fromRGB(38, 66, 100), Color3.fromRGB(24, 44, 72), 90)

-- small status dot: green while the farm is running, grey when idle
local statusDot = Instance.new("Frame")
statusDot.Size = UDim2.new(0, 7, 0, 7)
statusDot.AnchorPoint = Vector2.new(0, 0.5)
statusDot.Position = UDim2.new(0, 1, 0, 37)
statusDot.BackgroundColor3 = C.inkSoft
statusDot.BorderSizePixel = 0
statusDot.Parent = titleWrap
corner(statusDot, 4)

local subtitle = Instance.new("TextLabel")
subtitle.Size = UDim2.new(1, -14, 0, 14)
subtitle.Position = UDim2.new(0, 14, 0, 30)
subtitle.BackgroundTransparency = 1
subtitle.Text = "summer update · mm2"
subtitle.TextColor3 = C.inkSoft
subtitle.TextTransparency = 0
subtitle.TextSize = 11
subtitle.Font = Enum.Font.GothamMedium
subtitle.TextXAlignment = Enum.TextXAlignment.Left
subtitle.Parent = titleWrap

local minBtn = Instance.new("TextButton")
minBtn.Name = "Min"
minBtn.AnchorPoint = Vector2.new(1, 0.5)
minBtn.Position = UDim2.new(1, -14, 0.5, 0)
minBtn.Size = UDim2.new(0, 28, 0, 28)
minBtn.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
minBtn.BackgroundTransparency = 0.35
minBtn.Text = "–"
minBtn.TextColor3 = C.ink
minBtn.TextSize = 22
minBtn.Font = Enum.Font.GothamBold
minBtn.AutoButtonColor = false
minBtn.Parent = header
corner(minBtn, 8)
stroke(minBtn, C.accent, 1, 0.75)
addPop(minBtn)

--------------------------------------------------------------------
-- body (scrolling so it survives tiny phone screens)
--------------------------------------------------------------------
local body = Instance.new("ScrollingFrame")
body.Name = "Body"
body.Active = true
body.Position = UDim2.new(0, 0, 0, 52)
body.Size = UDim2.new(1, 0, 1, -52)
body.BackgroundTransparency = 1
body.BorderSizePixel = 0
body.ScrollBarThickness = 3
body.ScrollBarImageColor3 = C.accent
body.ScrollBarImageTransparency = 0.55
body.CanvasSize = UDim2.new(0, 0, 0, 0)
body.Parent = win
pad(body, 12)

local list = Instance.new("UIListLayout")
list.Padding = UDim.new(0, 10)
list.SortOrder = Enum.SortOrder.LayoutOrder
list.Parent = body

-- grow the scroll canvas by hand (older executors choke on AutomaticCanvasSize)
list:GetPropertyChangedSignal("AbsoluteContentSize"):Connect(function()
	body.CanvasSize = UDim2.new(0, 0, 0, list.AbsoluteContentSize.Y + 24)
end)

local order = 0
local function nextOrder()
	order = order + 1
	return order
end

--------------------------------------------------------------------
-- widgets
--------------------------------------------------------------------
local function sectionLabel(text)
	local l = Instance.new("TextLabel")
	l.Size = UDim2.new(1, 0, 0, 16)
	l.BackgroundTransparency = 1
	l.Text = string.upper(text)
	l.TextColor3 = C.inkSoft
	l.TextSize = 11
	l.Font = Enum.Font.GothamBold
	l.TextXAlignment = Enum.TextXAlignment.Left
	l.LayoutOrder = nextOrder()
	l.Parent = body
	return l
end

local function card(height)
	local f = Instance.new("Frame")
	f.Size = UDim2.new(1, 0, 0, height)
	f.BackgroundColor3 = C.glass
	f.BackgroundTransparency = 0.12
	f.BorderSizePixel = 0
	f.LayoutOrder = nextOrder()
	f.Parent = body
	corner(f, 10)

	-- frosted-glass look: brighter/denser at the top, fading softer to the bottom
	local g = Instance.new("UIGradient")
	g.Rotation = 90
	g.Color = ColorSequence.new(C.glassTop, C.glass)
	g.Transparency = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 0.0),
		NumberSequenceKeypoint.new(1, 0.28),
	})
	g.Parent = f

	stroke(f, Color3.fromRGB(255, 255, 255), 1, 0.5)
	return f
end

-- toggle switch, returns the frame so caller can hook state via callback
local function toggle(label, sub, initial, onChange)
	local f = card(sub and 54 or 44)

	local name = Instance.new("TextLabel")
	name.Position = UDim2.new(0, 12, 0, sub and 8 or 0)
	name.Size = UDim2.new(1, -80, 0, sub and 20 or 44)
	name.BackgroundTransparency = 1
	name.Text = label
	name.TextColor3 = C.ink
	name.TextSize = 14
	name.Font = Enum.Font.GothamSemibold
	name.TextXAlignment = Enum.TextXAlignment.Left
	name.TextYAlignment = sub and Enum.TextYAlignment.Bottom or Enum.TextYAlignment.Center
	name.Parent = f

	if sub then
		local d = Instance.new("TextLabel")
		d.Position = UDim2.new(0, 12, 0, 28)
		d.Size = UDim2.new(1, -80, 0, 16)
		d.BackgroundTransparency = 1
		d.Text = sub
		d.TextColor3 = C.inkSoft
		d.TextSize = 11
		d.Font = Enum.Font.Gotham
		d.TextXAlignment = Enum.TextXAlignment.Left
		d.Parent = f
	end

	local track = Instance.new("TextButton")
	track.AnchorPoint = Vector2.new(1, 0.5)
	track.Position = UDim2.new(1, -12, 0.5, 0)
	track.Size = UDim2.new(0, 50, 0, 26)
	track.AutoButtonColor = false
	track.Text = ""
	track.BackgroundColor3 = initial and C.accent or C.trackOff
	track.Parent = f
	corner(track, 13)
	addPop(track, 0.94)

	local knob = Instance.new("Frame")
	knob.Size = UDim2.new(0, 20, 0, 20)
	knob.Position = initial and UDim2.new(1, -23, 0.5, -10) or UDim2.new(0, 3, 0.5, -10)
	knob.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
	knob.BorderSizePixel = 0
	knob.Parent = track
	corner(knob, 10)
	stroke(knob, Color3.fromRGB(70, 100, 140), 1, 0.85)

	local state = initial
	local ti = TweenInfo.new(0.18, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
	track.MouseButton1Click:Connect(function()
		state = not state
		TweenService:Create(track, ti, { BackgroundColor3 = state and C.accent or C.trackOff }):Play()
		TweenService:Create(knob, ti, {
			Position = state and UDim2.new(1, -23, 0.5, -10) or UDim2.new(0, 3, 0.5, -10),
		}):Play()
		onChange(state)
	end)

	return f
end

-- slider with live value, works with mouse drag and touch drag
local function slider(label, minV, maxV, initial, suffix, onChange)
	local f = card(58)

	local name = Instance.new("TextLabel")
	name.Position = UDim2.new(0, 12, 0, 8)
	name.Size = UDim2.new(1, -80, 0, 18)
	name.BackgroundTransparency = 1
	name.Text = label
	name.TextColor3 = C.ink
	name.TextSize = 14
	name.Font = Enum.Font.GothamSemibold
	name.TextXAlignment = Enum.TextXAlignment.Left
	name.Parent = f

	local val = Instance.new("TextLabel")
	val.AnchorPoint = Vector2.new(1, 0)
	val.Position = UDim2.new(1, -12, 0, 8)
	val.Size = UDim2.new(0, 70, 0, 18)
	val.BackgroundTransparency = 1
	val.Text = tostring(initial) .. (suffix or "")
	val.TextColor3 = C.accent
	val.TextSize = 14
	val.Font = Enum.Font.GothamBold
	val.TextXAlignment = Enum.TextXAlignment.Right
	val.Parent = f

	local track = Instance.new("Frame")
	track.Position = UDim2.new(0, 12, 0, 38)
	track.Size = UDim2.new(1, -24, 0, 8)
	track.BackgroundColor3 = C.trackOff
	track.BorderSizePixel = 0
	track.Parent = f
	corner(track, 4)

	local fill = Instance.new("Frame")
	fill.Size = UDim2.new((initial - minV) / (maxV - minV), 0, 1, 0)
	fill.BackgroundColor3 = C.accent
	fill.BorderSizePixel = 0
	fill.Parent = track
	corner(fill, 4)
	gradient(fill, C.accent2, C.accent, 0)

	local knob = Instance.new("Frame")
	knob.AnchorPoint = Vector2.new(0.5, 0.5)
	knob.Position = UDim2.new((initial - minV) / (maxV - minV), 0, 0.5, 0)
	knob.Size = UDim2.new(0, 16, 0, 16)
	knob.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
	knob.BorderSizePixel = 0
	knob.ZIndex = 2
	knob.Parent = track
	corner(knob, 8)
	stroke(knob, C.accent, 1.4, 0.15)

	-- oversized invisible hit area so it's easy to grab on a phone
	local hit = Instance.new("TextButton")
	hit.BackgroundTransparency = 1
	hit.Text = ""
	hit.Position = UDim2.new(0, 0, 0, -12)
	hit.Size = UDim2.new(1, 0, 0, 32)
	hit.ZIndex = 3
	hit.Parent = track

	local dragging = false

	local function setFromX(px)
		local a = math.clamp((px - track.AbsolutePosition.X) / track.AbsoluteSize.X, 0, 1)
		local v = math.floor(minV + a * (maxV - minV) + 0.5)
		fill.Size = UDim2.new(a, 0, 1, 0)
		knob.Position = UDim2.new(a, 0, 0.5, 0)
		val.Text = tostring(v) .. (suffix or "")
		onChange(v)
	end

	hit.InputBegan:Connect(function(input)
		if input.UserInputType == Enum.UserInputType.MouseButton1
			or input.UserInputType == Enum.UserInputType.Touch then
			dragging = true
			setFromX(input.Position.X)
		end
	end)
	UserInputService.InputChanged:Connect(function(input)
		if dragging and (input.UserInputType == Enum.UserInputType.MouseMovement
			or input.UserInputType == Enum.UserInputType.Touch) then
			setFromX(input.Position.X)
		end
	end)
	UserInputService.InputEnded:Connect(function(input)
		if input.UserInputType == Enum.UserInputType.MouseButton1
			or input.UserInputType == Enum.UserInputType.Touch then
			dragging = false
		end
	end)

	return f
end

local function statRow(label, initial)
	local f = card(38)
	local n = Instance.new("TextLabel")
	n.Position = UDim2.new(0, 12, 0, 0)
	n.Size = UDim2.new(0.6, 0, 1, 0)
	n.BackgroundTransparency = 1
	n.Text = label
	n.TextColor3 = C.inkSoft
	n.TextSize = 13
	n.Font = Enum.Font.GothamMedium
	n.TextXAlignment = Enum.TextXAlignment.Left
	n.Parent = f

	local v = Instance.new("TextLabel")
	v.AnchorPoint = Vector2.new(1, 0)
	v.Position = UDim2.new(1, -12, 0, 0)
	v.Size = UDim2.new(0.4, 0, 1, 0)
	v.BackgroundTransparency = 1
	v.Text = tostring(initial)
	v.TextColor3 = C.accent
	v.TextSize = 15
	v.Font = Enum.Font.GothamBold
	v.TextXAlignment = Enum.TextXAlignment.Right
	v.Parent = f
	return v
end

--------------------------------------------------------------------
-- build the panel
--------------------------------------------------------------------
sectionLabel("Farming")
toggle("Auto Farm", "grab every beach ball on the map", cfg.autoFarm, function(s)
	cfg.autoFarm = s
	TweenService:Create(statusDot, TweenInfo.new(0.2), {
		BackgroundColor3 = s and Color3.fromRGB(70, 200, 120) or C.inkSoft,
	}):Play()
end)
slider("Farm Speed", 5, 120, cfg.farmSpeed, "", function(v)
	cfg.farmSpeed = v
end)

sectionLabel("Utility")
toggle("Anti AFK", "never get kicked for idling", cfg.antiAFK, function(s)
	cfg.antiAFK = s
end)

sectionLabel("Session")
local coinStat = statRow("Beach balls", 0)
local timeStat = statRow("Time active", "0m 0s")

--==================================================================
--  drag — pointer based so it works with mouse AND touch
--==================================================================
local function makeDraggable(frame, handle)
	local dragging, startPos, startInput
	handle.InputBegan:Connect(function(input)
		if input.UserInputType == Enum.UserInputType.MouseButton1
			or input.UserInputType == Enum.UserInputType.Touch then
			dragging = true
			startPos = frame.Position
			startInput = input.Position
			input.Changed:Connect(function()
				if input.UserInputState == Enum.UserInputState.End then
					dragging = false
				end
			end)
		end
	end)
	UserInputService.InputChanged:Connect(function(input)
		if not dragging then return end
		if input.UserInputType == Enum.UserInputType.MouseMovement
			or input.UserInputType == Enum.UserInputType.Touch then
			local delta = input.Position - startInput
			frame.Position = UDim2.new(
				startPos.X.Scale, startPos.X.Offset + delta.X,
				startPos.Y.Scale, startPos.Y.Offset + delta.Y
			)
		end
	end)
end
makeDraggable(win, header)

-- shared window state (used by both resize and collapse below)
local collapsed = false
local expandedH = WIN_H           -- remembers height so resize + collapse play nice

--==================================================================
--  resize grip (bottom-right) — mouse and touch
--==================================================================
local grip = Instance.new("TextButton")
grip.Name = "Grip"
grip.AnchorPoint = Vector2.new(1, 1)
grip.Position = UDim2.new(1, -4, 1, -4)
grip.Size = UDim2.new(0, 16, 0, 16)
grip.BackgroundColor3 = C.card
grip.BackgroundTransparency = 0.25
grip.Text = "⟋"
grip.TextColor3 = C.accent
grip.TextSize = 12
grip.Font = Enum.Font.GothamBold
grip.AutoButtonColor = false
grip.ZIndex = 5
grip.Parent = win
corner(grip, 5)
stroke(grip, C.accent, 1, 0.6)
addPop(grip, 0.85)

local MIN_W, MIN_H = 236, 190
local MAX_W, MAX_H = 460, 520
local resizing = false

grip.InputBegan:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.MouseButton1
		or input.UserInputType == Enum.UserInputType.Touch then
		resizing = true
	end
end)
UserInputService.InputChanged:Connect(function(input)
	if not resizing or collapsed then return end
	if input.UserInputType == Enum.UserInputType.MouseMovement
		or input.UserInputType == Enum.UserInputType.Touch then
		local newW = math.clamp(input.Position.X - win.AbsolutePosition.X, MIN_W, MAX_W)
		local newH = math.clamp(input.Position.Y - win.AbsolutePosition.Y, MIN_H, MAX_H)
		expandedH = newH
		win.Size = UDim2.new(0, newW, 0, newH)
	end
end)
UserInputService.InputEnded:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.MouseButton1
		or input.UserInputType == Enum.UserInputType.Touch then
		resizing = false
	end
end)

--==================================================================
--  collapse into the title bar (not a close, just rolls up)
--==================================================================
local HEADER_H = 52
local barTween = TweenInfo.new(0.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)

minBtn.MouseButton1Click:Connect(function()
	collapsed = not collapsed
	grip.Visible = not collapsed
	minBtn.Text = collapsed and "+" or "–"
	local targetH = collapsed and HEADER_H or expandedH
	TweenService:Create(win, barTween, {
		Size = UDim2.new(0, win.Size.X.Offset, 0, targetH),
	}):Play()
end)

-- intro pop
local popIn = TweenInfo.new(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out)
win.Size = UDim2.new(0, WIN_W, 0, 0)
TweenService:Create(win, popIn, { Size = UDim2.new(0, WIN_W, 0, WIN_H) }):Play()

--==================================================================
--  ANTI AFK
--==================================================================
LocalPlayer.Idled:Connect(function()
	if cfg.antiAFK then
		VirtualUser:CaptureController()
		VirtualUser:ClickButton2(Vector2.new())
	end
end)

--==================================================================
--  AUTO FARM
--==================================================================
local function character()
	return LocalPlayer.Character or LocalPlayer.CharacterAdded:Wait()
end
local function root()
	return character():WaitForChild("HumanoidRootPart")
end

local roundActive = false

-- does a name look like our collectible? (case/spelling independent)
local function matchesTarget(nm)
	nm = string.lower(nm)
	for _, pat in ipairs(cfg.targetNames) do
		if string.find(nm, pat, 1, true) then return true end
	end
	return false
end

do
	local gp = ReplicatedStorage:FindFirstChild("Remotes")
	gp = gp and gp:FindFirstChild("Gameplay")
	if gp then
		-- counter remote: prefer the old name, else any RemoteEvent that
		-- looks like a "...Collected" event (BeachBallCollected, etc.)
		local collectEv = gp:FindFirstChild("CoinCollected")
		if not collectEv then
			for _, r in ipairs(gp:GetChildren()) do
				if r:IsA("RemoteEvent") and string.find(string.lower(r.Name), "collect") then
					collectEv = r
					break
				end
			end
		end
		local startEv = gp:FindFirstChild("RoundStart")
		local endEv   = gp:FindFirstChild("RoundEndFade") or gp:FindFirstChild("RoundEnd")

		if collectEv then
			collectEv.OnClientEvent:Connect(function(_, current)
				if typeof(current) == "number" then
					stats.coins = current
				else
					stats.coins += 1
				end
				coinStat.Text = tostring(stats.coins)
			end)
		end
		if startEv then
			startEv.OnClientEvent:Connect(function() roundActive = true end)
		end
		if endEv then
			endEv.OnClientEvent:Connect(function() roundActive = false end)
		end
	end
end

local function nearestTarget()
	local hrp = root()
	local best, bestDist = nil, math.huge
	local function consider(part)
		if part:IsA("BasePart") and part:FindFirstChild("TouchInterest") then
			local d = (hrp.Position - part.Position).Magnitude
			if d < bestDist then best, bestDist = part, d end
		end
	end

	-- 1) look inside containers whose name matches (Map.CoinContainer,
	--    Map.BeachBallContainer, a top-level Balls folder, ...)
	for _, m in ipairs(workspace:GetChildren()) do
		if matchesTarget(m.Name) then
			for _, p in ipairs(m:GetChildren()) do consider(p) end
		end
		for _, c in ipairs(m:GetChildren()) do
			if (c:IsA("Folder") or c:IsA("Model")) and matchesTarget(c.Name) then
				for _, p in ipairs(c:GetChildren()) do consider(p) end
			end
		end
	end

	-- 2) fallback: any touchable part named like the target anywhere on the map
	if not best then
		for _, p in ipairs(workspace:GetDescendants()) do
			if p:IsA("BasePart") and p:FindFirstChild("TouchInterest") and matchesTarget(p.Name) then
				local d = (hrp.Position - p.Position).Magnitude
				if d < bestDist then best, bestDist = p, d end
			end
		end
	end

	return best, bestDist
end

task.spawn(function()
	while true do
		if cfg.autoFarm and roundActive then
			local coin, dist = nearestTarget()
			if coin then
				local hrp = root()
				-- always glide with a tween (no instant teleport -> no anti-cheat kick)
				local t = TweenService:Create(
					hrp,
					TweenInfo.new(dist / math.max(cfg.farmSpeed, 1), Enum.EasingStyle.Linear),
					{ CFrame = coin.CFrame }
				)
				t:Play()
				repeat task.wait()
				until not coin:FindFirstChild("TouchInterest")
					or not roundActive
					or not cfg.autoFarm
				t:Cancel()
			end
		end
		task.wait(cfg.loopDelay)
	end
end)

--==================================================================
--  session timer
--==================================================================
task.spawn(function()
	while true do
		local secs = math.floor(os.clock() - stats.started)
		timeStat.Text = string.format("%dm %ds", math.floor(secs / 60), secs % 60)
		task.wait(1)
	end
end)
