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
}

local stats = {
	coins   = 0,
	started = os.clock(),
}

--==================================================================
--  palette — sunset / beach vibe
--==================================================================
local C = {
	panel     = Color3.fromRGB(20, 28, 40),     -- cool dark base
	panelSoft = Color3.fromRGB(28, 38, 54),
	row       = Color3.fromRGB(38, 50, 70),
	sunA      = Color3.fromRGB(126, 200, 255),  -- light blue (gradient start)
	sunB      = Color3.fromRGB(240, 249, 255),  -- near white (gradient end)
	sea       = Color3.fromRGB(64, 156, 245),   -- blue accent (toggles/values)
	sand      = Color3.fromRGB(150, 210, 250),  -- sky blue (labels)
	ink       = Color3.fromRGB(18, 52, 92),     -- dark text for light header
	textHi    = Color3.fromRGB(240, 248, 255),
	textLo    = Color3.fromRGB(176, 190, 210),
	off       = Color3.fromRGB(60, 72, 92),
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

local function sunsetGradient(inst, rot)
	local g = Instance.new("UIGradient")
	g.Color = ColorSequence.new({
		ColorSequenceKeypoint.new(0, C.sunA),
		ColorSequenceKeypoint.new(1, C.sunB),
	})
	g.Rotation = rot or 25
	g.Parent = inst
	return g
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
local WIN_W, WIN_H = 288, 300   -- default size (compact); resizable at runtime

local win = Instance.new("Frame")
win.Name = "Window"
win.AnchorPoint = Vector2.new(0, 0)
win.Position = UDim2.new(0.5, -WIN_W / 2, 0.5, -WIN_H / 2)
win.Size = UDim2.new(0, WIN_W, 0, WIN_H)
win.BackgroundColor3 = C.panel
win.BorderSizePixel = 0
win.Active = true             -- absorb clicks so they don't reach the game behind
win.ClipsDescendants = true   -- so collapsing to the bar hides the body
win.Parent = gui
corner(win, 16)

local winStroke = Instance.new("UIStroke")
winStroke.Color = C.sunB
winStroke.Thickness = 1.4
winStroke.Transparency = 0.55
winStroke.Parent = win

--------------------------------------------------------------------
-- header (drag handle + minimize)
--------------------------------------------------------------------
local header = Instance.new("Frame")
header.Name = "Header"
header.Size = UDim2.new(1, 0, 0, 52)
header.BackgroundColor3 = C.sunA
header.BorderSizePixel = 0
header.Parent = win
corner(header, 16)
sunsetGradient(header, 20)

-- cover the bottom rounded corners of the header so it blends into the panel
local headerFix = Instance.new("Frame")
headerFix.Size = UDim2.new(1, 0, 0, 16)
headerFix.Position = UDim2.new(0, 0, 1, -16)
headerFix.BackgroundColor3 = C.sunB
headerFix.BorderSizePixel = 0
headerFix.ZIndex = 0
headerFix.Parent = header

local sun = Instance.new("TextLabel")
sun.Size = UDim2.new(0, 34, 1, 0)
sun.Position = UDim2.new(0, 12, 0, 0)
sun.BackgroundTransparency = 1
sun.Text = "☀"
sun.TextColor3 = Color3.fromRGB(255, 190, 70)  -- gold sun pops on the light header
sun.TextSize = 26
sun.Font = Enum.Font.GothamBold
sun.Parent = header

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

local subtitle = Instance.new("TextLabel")
subtitle.Size = UDim2.new(1, 0, 0, 14)
subtitle.Position = UDim2.new(0, 0, 0, 30)
subtitle.BackgroundTransparency = 1
subtitle.Text = "summer update · mm2"
subtitle.TextColor3 = C.ink
subtitle.TextTransparency = 0.35
subtitle.TextSize = 11
subtitle.Font = Enum.Font.GothamMedium
subtitle.TextXAlignment = Enum.TextXAlignment.Left
subtitle.Parent = titleWrap

local minBtn = Instance.new("TextButton")
minBtn.Name = "Min"
minBtn.AnchorPoint = Vector2.new(1, 0.5)
minBtn.Position = UDim2.new(1, -14, 0.5, 0)
minBtn.Size = UDim2.new(0, 30, 0, 30)
minBtn.BackgroundColor3 = C.ink
minBtn.BackgroundTransparency = 0.85
minBtn.Text = "–"
minBtn.TextColor3 = C.ink
minBtn.TextSize = 24
minBtn.Font = Enum.Font.GothamBold
minBtn.AutoButtonColor = false
minBtn.Parent = header
corner(minBtn, 9)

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
body.ScrollBarImageColor3 = C.sunB
body.ScrollBarImageTransparency = 0.4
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
	l.TextColor3 = C.sand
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
	f.BackgroundColor3 = C.panelSoft
	f.BorderSizePixel = 0
	f.LayoutOrder = nextOrder()
	f.Parent = body
	corner(f, 10)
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
	name.TextColor3 = C.textHi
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
		d.TextColor3 = C.textLo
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
	track.BackgroundColor3 = initial and C.sea or C.off
	track.Parent = f
	corner(track, 13)

	local knob = Instance.new("Frame")
	knob.Size = UDim2.new(0, 20, 0, 20)
	knob.Position = initial and UDim2.new(1, -23, 0.5, -10) or UDim2.new(0, 3, 0.5, -10)
	knob.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
	knob.BorderSizePixel = 0
	knob.Parent = track
	corner(knob, 10)

	local state = initial
	local ti = TweenInfo.new(0.16, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
	track.MouseButton1Click:Connect(function()
		state = not state
		TweenService:Create(track, ti, { BackgroundColor3 = state and C.sea or C.off }):Play()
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
	name.TextColor3 = C.textHi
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
	val.TextColor3 = C.sand
	val.TextSize = 14
	val.Font = Enum.Font.GothamBold
	val.TextXAlignment = Enum.TextXAlignment.Right
	val.Parent = f

	local track = Instance.new("Frame")
	track.Position = UDim2.new(0, 12, 0, 38)
	track.Size = UDim2.new(1, -24, 0, 8)
	track.BackgroundColor3 = C.row
	track.BorderSizePixel = 0
	track.Parent = f
	corner(track, 4)

	local fill = Instance.new("Frame")
	fill.Size = UDim2.new((initial - minV) / (maxV - minV), 0, 1, 0)
	fill.BackgroundColor3 = C.sunA
	fill.BorderSizePixel = 0
	fill.Parent = track
	corner(fill, 4)
	sunsetGradient(fill, 0)

	local knob = Instance.new("Frame")
	knob.AnchorPoint = Vector2.new(0.5, 0.5)
	knob.Position = UDim2.new((initial - minV) / (maxV - minV), 0, 0.5, 0)
	knob.Size = UDim2.new(0, 16, 0, 16)
	knob.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
	knob.BorderSizePixel = 0
	knob.ZIndex = 2
	knob.Parent = track
	corner(knob, 8)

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
	n.TextColor3 = C.textLo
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
	v.TextColor3 = C.sea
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
toggle("Auto Farm", "grab every coin on the map", cfg.autoFarm, function(s)
	cfg.autoFarm = s
end)
slider("Farm Speed", 5, 120, cfg.farmSpeed, "", function(v)
	cfg.farmSpeed = v
end)

sectionLabel("Utility")
toggle("Anti AFK", "never get kicked for idling", cfg.antiAFK, function(s)
	cfg.antiAFK = s
end)

sectionLabel("Session")
local coinStat = statRow("Coins collected", 0)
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
grip.Size = UDim2.new(0, 18, 0, 18)
grip.BackgroundColor3 = C.sunB
grip.BackgroundTransparency = 0.25
grip.Text = "⟋"
grip.TextColor3 = C.textHi
grip.TextSize = 13
grip.Font = Enum.Font.GothamBold
grip.AutoButtonColor = false
grip.ZIndex = 5
grip.Parent = win
corner(grip, 5)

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

do
	local gp = ReplicatedStorage:FindFirstChild("Remotes")
	gp = gp and gp:FindFirstChild("Gameplay")
	if gp then
		local coinEv  = gp:FindFirstChild("CoinCollected")
		local startEv = gp:FindFirstChild("RoundStart")
		local endEv   = gp:FindFirstChild("RoundEndFade")

		if coinEv then
			coinEv.OnClientEvent:Connect(function(_, current)
				if typeof(current) == "number" then
					stats.coins = current
					coinStat.Text = tostring(current)
				else
					stats.coins += 1
					coinStat.Text = tostring(stats.coins)
				end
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

local function nearestCoin()
	local hrp = root()
	local best, bestDist = nil, math.huge
	for _, m in ipairs(workspace:GetChildren()) do
		local container = m:FindFirstChild("CoinContainer")
		if container then
			for _, coin in ipairs(container:GetChildren()) do
				if coin:IsA("BasePart") and coin:FindFirstChild("TouchInterest") then
					local d = (hrp.Position - coin.Position).Magnitude
					if d < bestDist then
						best, bestDist = coin, d
					end
				end
			end
		end
	end
	return best, bestDist
end

task.spawn(function()
	while true do
		if cfg.autoFarm and roundActive then
			local coin, dist = nearestCoin()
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
