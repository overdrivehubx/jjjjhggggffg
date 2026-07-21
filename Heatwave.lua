--// Heatwave — MM2 summer helper
--// coins autofarm + anti afk. drag/minimize works on pc and mobile
--// keep it simple, keep it warm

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
	tpRange    = 160,   -- coins farther than this get instant teleport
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
	panel     = Color3.fromRGB(30, 24, 38),
	panelSoft = Color3.fromRGB(41, 33, 52),
	row       = Color3.fromRGB(48, 39, 60),
	sunA      = Color3.fromRGB(255, 148, 74),   -- orange
	sunB      = Color3.fromRGB(255, 92, 128),   -- pink
	sea       = Color3.fromRGB(52, 208, 186),   -- teal
	sand      = Color3.fromRGB(255, 216, 138),  -- warm yellow
	textHi    = Color3.fromRGB(255, 246, 238),
	textLo    = Color3.fromRGB(190, 176, 196),
	off       = Color3.fromRGB(70, 60, 82),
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
if PlayerGui:FindFirstChild("Heatwave") then
	PlayerGui.Heatwave:Destroy()
end

local gui = Instance.new("ScreenGui")
gui.Name = "Heatwave"
gui.ResetOnSpawn = false
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.IgnoreGuiInset = true
gui.Parent = PlayerGui

-- main window
local win = Instance.new("Frame")
win.Name = "Window"
win.AnchorPoint = Vector2.new(0.5, 0.5)
win.Position = UDim2.new(0.5, 0, 0.5, 0)
win.Size = UDim2.new(0, 340, 0, 372)
win.BackgroundColor3 = C.panel
win.BorderSizePixel = 0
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
sun.TextColor3 = C.sand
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
title.Text = "Heatwave"
title.TextColor3 = C.textHi
title.TextSize = 19
title.Font = Enum.Font.GothamBlack
title.TextXAlignment = Enum.TextXAlignment.Left
title.Parent = titleWrap

local subtitle = Instance.new("TextLabel")
subtitle.Size = UDim2.new(1, 0, 0, 14)
subtitle.Position = UDim2.new(0, 0, 0, 30)
subtitle.BackgroundTransparency = 1
subtitle.Text = "summer update · mm2"
subtitle.TextColor3 = Color3.fromRGB(255, 236, 220)
subtitle.TextTransparency = 0.15
subtitle.TextSize = 11
subtitle.Font = Enum.Font.GothamMedium
subtitle.TextXAlignment = Enum.TextXAlignment.Left
subtitle.Parent = titleWrap

local minBtn = Instance.new("TextButton")
minBtn.Name = "Min"
minBtn.AnchorPoint = Vector2.new(1, 0.5)
minBtn.Position = UDim2.new(1, -14, 0.5, 0)
minBtn.Size = UDim2.new(0, 30, 0, 30)
minBtn.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
minBtn.BackgroundTransparency = 0.78
minBtn.Text = "–"
minBtn.TextColor3 = C.textHi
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
slider("Teleport Range", 0, 500, cfg.tpRange, "st", function(v)
	cfg.tpRange = v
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

--==================================================================
--  minimize -> floating sun bubble (tap to reopen), works everywhere
--==================================================================
local bubble = Instance.new("TextButton")
bubble.Name = "Bubble"
bubble.AnchorPoint = Vector2.new(0.5, 0.5)
bubble.Position = UDim2.new(0, 60, 0, 120)
bubble.Size = UDim2.new(0, 54, 0, 54)
bubble.BackgroundColor3 = C.sunA
bubble.Text = "☀"
bubble.TextColor3 = C.sand
bubble.TextSize = 30
bubble.Font = Enum.Font.GothamBold
bubble.AutoButtonColor = false
bubble.Visible = false
bubble.Parent = gui
corner(bubble, 27)
sunsetGradient(bubble, 45)

local bStroke = Instance.new("UIStroke")
bStroke.Color = C.sand
bStroke.Thickness = 1.5
bStroke.Transparency = 0.3
bStroke.Parent = bubble

makeDraggable(bubble, bubble)

local popIn  = TweenInfo.new(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out)
local popOut = TweenInfo.new(0.16, Enum.EasingStyle.Quad, Enum.EasingDirection.In)

-- track whether the bubble tap is a real tap or the tail of a drag
local function distanceMoved(a, b)
	return (Vector2.new(a.X.Offset, a.Y.Offset) - Vector2.new(b.X.Offset, b.Y.Offset)).Magnitude
end

minBtn.MouseButton1Click:Connect(function()
	bubble.Position = UDim2.new(
		0, win.AbsolutePosition.X + 27,
		0, win.AbsolutePosition.Y + 27
	)
	bubble.Visible = true
	bubble.Size = UDim2.new(0, 0, 0, 0)
	TweenService:Create(bubble, popIn, { Size = UDim2.new(0, 54, 0, 54) }):Play()
	TweenService:Create(win, popOut, { Size = UDim2.new(0, 0, 0, 0) }):Play()
	task.delay(0.16, function() win.Visible = false; win.Size = UDim2.new(0, 340, 0, 372) end)
end)

-- only reopen if the press didn't turn into a drag
local pressStart
bubble.InputBegan:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.MouseButton1
		or input.UserInputType == Enum.UserInputType.Touch then
		pressStart = bubble.Position
	end
end)
bubble.MouseButton1Click:Connect(function()
	if pressStart and distanceMoved(bubble.Position, pressStart) > 6 then return end
	win.Visible = true
	win.Size = UDim2.new(0, 0, 0, 0)
	win.AnchorPoint = Vector2.new(0.5, 0.5)
	-- drop the window right where the bubble sits (bubble center = corner + 27)
	win.Position = UDim2.new(
		0, bubble.AbsolutePosition.X + 27,
		0, bubble.AbsolutePosition.Y + 27
	)
	TweenService:Create(win, popIn, { Size = UDim2.new(0, 340, 0, 372) }):Play()
	TweenService:Create(bubble, popOut, { Size = UDim2.new(0, 0, 0, 0) }):Play()
	task.delay(0.16, function() bubble.Visible = false end)
end)

-- intro pop
win.Size = UDim2.new(0, 0, 0, 0)
TweenService:Create(win, popIn, { Size = UDim2.new(0, 340, 0, 372) }):Play()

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
				if dist > cfg.tpRange then
					hrp.CFrame = coin.CFrame
				else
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
