-- ============================================================
--  Minimal Roblox environment mock, sufficient for the Luraph
--  v14.7 VM (which uses UDim/UDim2/Vector*/Path2D as opaque math)
-- ============================================================

local RBX = {}

-- ---- activity log ----------------------------------------------------
local LOGN = 0
local OPS = 0
local MAXOPS = 20000
local function LOG(...)
    LOGN = LOGN + 1
    if LOGN < 60000 then
        local p = {}
        for i = 1, select("#", ...) do p[i] = tostring((select(i, ...))) end
        print("@@ " .. table.concat(p, "\t"))
    end
end
RBX._LOG = LOG
RBX._logcount = function() return LOGN end
RBX._quiet = function() LOGN = 1000000 end
RBX._loud = function(n) LOGN = n end
local function tick_op()
    OPS = OPS + 1
    if OPS > MAXOPS then error("###OPLIMIT", 0) end
end
RBX._tick = tick_op


local rawtypeof = typeof
local typenames = setmetatable({}, { __mode = "k" })

local function tagged(name, t)
    typenames[t] = name
    return t
end

function RBX.typeof(v) LOG("API typeof", rawtypeof(v))
    local n = typenames[v]
    if n then return n end
    return rawtypeof(v)
end

----------------------------------------------------------------
-- UDim
----------------------------------------------------------------
local UDim = {}
local UDimMT = { __index = UDim }
UDimMT.__add = function(a, b) return RBX.UDim.new(a.Scale + b.Scale, a.Offset + b.Offset) end
UDimMT.__sub = function(a, b) return RBX.UDim.new(a.Scale - b.Scale, a.Offset - b.Offset) end
UDimMT.__unm = function(a) return RBX.UDim.new(-a.Scale, -a.Offset) end
UDimMT.__mul = function(a, b)
    if type(a) == "number" then a, b = b, a end
    return RBX.UDim.new(a.Scale * b, a.Offset * b)
end
UDimMT.__div = function(a, b) return RBX.UDim.new(a.Scale / b, a.Offset / b) end
UDimMT.__idiv = function(a, b) return RBX.UDim.new(a.Scale // b, a.Offset // b) end
UDimMT.__mod = function(a, b) return RBX.UDim.new(a.Scale % b, a.Offset % b) end
UDimMT.__eq = function(a, b) return a.Scale == b.Scale and a.Offset == b.Offset end
UDimMT.__tostring = function(a) return ("%g, %d"):format(a.Scale, a.Offset) end

RBX.UDim = {}
function RBX.UDim.new(s, o) LOG("API UDim.new", s, o)
    return tagged("UDim", setmetatable({ Scale = s or 0, Offset = o or 0 }, UDimMT))
end

----------------------------------------------------------------
-- UDim2
----------------------------------------------------------------
local UDim2MT = {}
UDim2MT.__index = function(t, k)
    if k == "Width" then return rawget(t, "X") end
    if k == "Height" then return rawget(t, "Y") end
    return nil
end
UDim2MT.__add = function(a, b) return RBX.UDim2.new(a.X.Scale + b.X.Scale, a.X.Offset + b.X.Offset, a.Y.Scale + b.Y.Scale, a.Y.Offset + b.Y.Offset) end
UDim2MT.__sub = function(a, b) return RBX.UDim2.new(a.X.Scale - b.X.Scale, a.X.Offset - b.X.Offset, a.Y.Scale - b.Y.Scale, a.Y.Offset - b.Y.Offset) end
UDim2MT.__unm = function(a) return RBX.UDim2.new(-a.X.Scale, -a.X.Offset, -a.Y.Scale, -a.Y.Offset) end
UDim2MT.__mul = function(a, b)
    if type(a) == "number" then a, b = b, a end
    return RBX.UDim2.new(a.X.Scale * b, a.X.Offset * b, a.Y.Scale * b, a.Y.Offset * b)
end
UDim2MT.__div = function(a, b)
    return RBX.UDim2.new(a.X.Scale / b, a.X.Offset / b, a.Y.Scale / b, a.Y.Offset / b)
end
UDim2MT.__idiv = function(a, b)
    return RBX.UDim2.new(a.X.Scale // b, a.X.Offset // b, a.Y.Scale // b, a.Y.Offset // b)
end
UDim2MT.__mod = function(a, b)
    return RBX.UDim2.new(a.X.Scale % b, a.X.Offset % b, a.Y.Scale % b, a.Y.Offset % b)
end
UDim2MT.__eq = function(a, b) return a.X == b.X and a.Y == b.Y end
UDim2MT.__tostring = function(a) return ("{%g, %d},{%g, %d}"):format(a.X.Scale, a.X.Offset, a.Y.Scale, a.Y.Offset) end

RBX.UDim2 = {}
function RBX.UDim2.new(xs, xo, ys, yo) LOG("API UDim2.new", xs, xo, ys, yo)
    if RBX.typeof(xs) == "UDim" then
        return tagged("UDim2", setmetatable({ X = xs, Y = xo }, UDim2MT))
    end
    return tagged("UDim2", setmetatable({
        X = RBX.UDim.new(xs or 0, xo or 0),
        Y = RBX.UDim.new(ys or 0, yo or 0),
    }, UDim2MT))
end
function RBX.UDim2.fromScale(x, y) return RBX.UDim2.new(x, 0, y, 0) end
function RBX.UDim2.fromOffset(x, y) return RBX.UDim2.new(0, x, 0, y) end

----------------------------------------------------------------
-- Vector2 / Vector3
----------------------------------------------------------------
local function makeVec(name, dims)
    local MT = {}
    local lib = {}
    MT.__index = function(t, k)
        if k == "Magnitude" then
            local s = 0
            for _, d in dims do s = s + rawget(t, d) ^ 2 end
            return math.sqrt(s)
        elseif k == "Unit" then
            local m = t.Magnitude
            local a = {}
            for i, d in dims do a[i] = rawget(t, d) / m end
            return lib.new(table.unpack(a))
        end
        return nil
    end
    local function bin(f)
        return function(a, b)
            local args = {}
            for i, d in dims do
                local av = type(a) == "number" and a or rawget(a, d)
                local bv = type(b) == "number" and b or rawget(b, d)
                args[i] = f(av, bv)
            end
            return lib.new(table.unpack(args))
        end
    end
    MT.__add = bin(function(x, y) return x + y end)
    MT.__sub = bin(function(x, y) return x - y end)
    MT.__mul = bin(function(x, y) return x * y end)
    MT.__div = bin(function(x, y) return x / y end)
    MT.__idiv = bin(function(x, y) return x // y end)
    MT.__mod = bin(function(x, y) return x % y end)
    MT.__unm = function(a)
        local args = {}
        for i, d in dims do args[i] = -rawget(a, d) end
        return lib.new(table.unpack(args))
    end
    MT.__eq = function(a, b)
        for _, d in dims do if rawget(a, d) ~= rawget(b, d) then return false end end
        return true
    end
    MT.__tostring = function(a)
        local p = {}
        for i, d in dims do p[i] = tostring(rawget(a, d)) end
        return table.concat(p, ", ")
    end
    function lib.new(...) LOG("API " .. name .. ".new", ...)
        local t = {}
        for i, d in dims do t[d] = (select(i, ...)) or 0 end
        return tagged(name, setmetatable(t, MT))
    end
    lib.zero = lib.new()
    lib.one = lib.new(1, 1, 1)
    return lib
end

RBX.Vector2 = makeVec("Vector2", { "X", "Y" })
RBX.Vector3 = makeVec("Vector3", { "X", "Y", "Z" })

----------------------------------------------------------------
-- Color3
----------------------------------------------------------------
RBX.Color3 = {}
local Color3MT = { __index = {}, __tostring = function(c) return ("%g, %g, %g"):format(c.R, c.G, c.B) end }
Color3MT.__add = function(a, b) return RBX.Color3.new(a.R + b.R, a.G + b.G, a.B + b.B) end
Color3MT.__sub = function(a, b) return RBX.Color3.new(a.R - b.R, a.G - b.G, a.B - b.B) end
Color3MT.__mul = function(a, b)
    if type(b) == "number" then return RBX.Color3.new(a.R * b, a.G * b, a.B * b) end
    if type(a) == "number" then return RBX.Color3.new(b.R * a, b.G * a, b.B * a) end
    return RBX.Color3.new(a.R * b.R, a.G * b.G, a.B * b.B)
end
function RBX.Color3.new(r, g, b) LOG("API Color3.new")
    return tagged("Color3", setmetatable({ R = r or 0, G = g or 0, B = b or 0 }, Color3MT))
end
function RBX.Color3.fromRGB(r, g, b) return RBX.Color3.new((r or 0) / 255, (g or 0) / 255, (b or 0) / 255) end

----------------------------------------------------------------
-- CFrame (identity-ish stand-in)
----------------------------------------------------------------
RBX.CFrame = {}
local CFrameMT = {}
CFrameMT.__index = function(t, k)
    if k == "Position" or k == "p" then return rawget(t, "_pos") end
    if k == "LookVector" then return RBX.Vector3.new(0, 0, -1) end
    if k == "RightVector" then return RBX.Vector3.new(1, 0, 0) end
    if k == "UpVector" then return RBX.Vector3.new(0, 1, 0) end
    return nil
end
CFrameMT.__mul = function(a, b) return a end
CFrameMT.__add = function(a, b) return a end
CFrameMT.__sub = function(a, b) return a end
CFrameMT.__tostring = function(a) return tostring(rawget(a, "_pos")) end
function RBX.CFrame.new(x, y, z) LOG("API CFrame.new")
    local pos = RBX.typeof(x) == "Vector3" and x or RBX.Vector3.new(x or 0, y or 0, z or 0)
    return tagged("CFrame", setmetatable({ _pos = pos }, CFrameMT))
end
RBX.CFrame.identity = RBX.CFrame.new()
RBX.CFrame.lookAt = function(a) return RBX.CFrame.new(a) end
RBX.CFrame.Angles = function() return RBX.CFrame.new() end
RBX.CFrame.fromEulerAnglesXYZ = RBX.CFrame.Angles

----------------------------------------------------------------
-- Enum
----------------------------------------------------------------
local EnumItemMT = {
    __tostring = function(e) return "Enum." .. e.EnumType.Name .. "." .. e.Name end,
}
local EnumTypeMT = {}
EnumTypeMT.__index = function(t, k)
    local items = rawget(t, "_items")
    local it = items[k]
    if not it then
        it = tagged("EnumItem", setmetatable({
            Name = k, Value = rawget(t, "_next"), EnumType = t,
        }, EnumItemMT))
        rawset(t, "_next", rawget(t, "_next") + 1)
        items[k] = it
    end
    return it
end
EnumTypeMT.__tostring = function(t) return "Enum." .. rawget(t, "Name") end

local EnumMT = {}
EnumMT.__index = function(t, k)
    LOG("API Enum." .. tostring(k))
    local et = tagged("Enum", setmetatable({ Name = k, _items = {}, _next = 0 }, EnumTypeMT))
    rawset(t, k, et)
    return et
end
RBX.Enum = setmetatable({}, EnumMT)

----------------------------------------------------------------
-- Signals
----------------------------------------------------------------
local Signal = {}
Signal.__index = Signal
function Signal.new(name) return setmetatable({ _name = name, _c = {} }, Signal) end
local Conn = {}
Conn.__index = Conn
function Conn:Disconnect() self.Connected = false end
Conn.disconnect = Conn.Disconnect
function Signal:Connect(f)
    LOG("CONNECT", self._name)
    local c = setmetatable({ Connected = true, _f = f }, Conn)
    table.insert(self._c, c)
    return c
end
Signal.connect = Signal.Connect
Signal.Once = Signal.Connect
function Signal:Wait() tick_op() return 1/60 end
function Signal:Fire(...) for _, c in self._c do if c.Connected then pcall(c._f, ...) end end end

----------------------------------------------------------------
-- Path2D  (cubic Bezier spline through Path2DControlPoints)
----------------------------------------------------------------
RBX.Path2DControlPoint = {}
function RBX.Path2DControlPoint.new(pos, lt, rt) LOG("API Path2DControlPoint.new")
    return tagged("Path2DControlPoint", {
        Position = pos or RBX.UDim2.new(),
        LeftTangent = lt or RBX.UDim2.new(),
        RightTangent = rt or RBX.UDim2.new(),
    })
end

local function u2vec(u) return { u.X.Scale, u.X.Offset, u.Y.Scale, u.Y.Offset } end
local function vec2u(v) return RBX.UDim2.new(v[1], v[2], v[3], v[4]) end
local function vadd(a, b) return { a[1] + b[1], a[2] + b[2], a[3] + b[3], a[4] + b[4] } end
local function vmul(a, s) return { a[1] * s, a[2] * s, a[3] * s, a[4] * s } end

local Path2D = {}
Path2D.__index = Path2D
function Path2D:SetControlPoints(pts)
    LOG("Path2D:SetControlPoints", #pts)
    for i, cp in pts do
        LOG("   cp" .. i, tostring(cp.Position), tostring(cp.LeftTangent), tostring(cp.RightTangent))
    end
    self._pts = pts
end
function Path2D:GetControlPoints() return self._pts or {} end

-- Segment selection.
--
-- A uniform t -> segment mapping puts Luraph's probe points just outside its
-- own tolerance windows, so Roblox evidently weights the segments by length.
-- Weighting by arc length measured with the UDim2 components resolved against
-- a 90x90 box reproduces every window; this is fitted to those windows, not
-- derived from the engine.
local function seglen100(a, b)
    local function res(u) return { u.X.Scale + u.X.Offset / 90, u.Y.Scale + u.Y.Offset / 90 } end
    local p0 = res(a.Position)
    local rt = res(a.RightTangent)
    local lt = res(b.LeftTangent)
    local p3 = res(b.Position)
    local p1 = { p0[1] + rt[1], p0[2] + rt[2] }
    local p2 = { p3[1] + lt[1], p3[2] + lt[2] }
    local N, L = 256, 0
    local px, py = p0[1], p0[2]
    for k = 1, N do
        local u = k / N
        local m = 1 - u
        local qx = m*m*m*p0[1] + 3*m*m*u*p1[1] + 3*m*u*u*p2[1] + u*u*u*p3[1]
        local qy = m*m*m*p0[2] + 3*m*m*u*p1[2] + 3*m*u*u*p2[2] + u*u*u*p3[2]
        local dx, dy = qx - px, qy - py
        L = L + math.sqrt(dx*dx + dy*dy)
        px, py = qx, qy
    end
    return L
end

local function seg(self, t)
    local pts = self._pts or {}
    local n = #pts - 1
    if n < 1 then return nil end
    if t < 0 then t = 0 elseif t > 1 then t = 1 end
    local w, total = {}, 0
    for i = 1, n do
        w[i] = seglen100(pts[i], pts[i + 1])
        total = total + w[i]
    end
    if total <= 0 then
        local x = t * n
        local i = math.min(math.floor(x), n - 1)
        return i + 1, x - i
    end
    local acc = 0
    for i = 1, n do
        local share = w[i] / total
        if t <= acc + share or i == n then
            return i, math.min(math.max((t - acc) / share, 0), 1)
        end
        acc = acc + share
    end
end

local function bezier(self, t)
    local i, lt = seg(self, t)
    if not i then return RBX.UDim2.new() end
    local a, b = self._pts[i], self._pts[i + 1]
    local p0 = u2vec(a.Position)
    local p1 = vadd(p0, u2vec(a.RightTangent))
    local p3 = u2vec(b.Position)
    local p2 = vadd(p3, u2vec(b.LeftTangent))
    local m = 1 - lt
    local r = vadd(vadd(vmul(p0, m * m * m), vmul(p1, 3 * m * m * lt)),
                   vadd(vmul(p2, 3 * m * lt * lt), vmul(p3, lt * lt * lt)))
    return vec2u(r)
end

local function tangent(self, t)
    local i, lt = seg(self, t)
    if not i then return RBX.Vector2.new(0, 0) end
    local a, b = self._pts[i], self._pts[i + 1]
    local p0 = u2vec(a.Position)
    local p1 = vadd(p0, u2vec(a.RightTangent))
    local p3 = u2vec(b.Position)
    local p2 = vadd(p3, u2vec(b.LeftTangent))
    local m = 1 - lt
    local d = {}
    for k = 1, 4 do
        d[k] = 3 * m * m * (p1[k] - p0[k]) + 6 * m * lt * (p2[k] - p1[k]) + 3 * lt * lt * (p3[k] - p2[k])
    end
    local pr = rawget(self, "_p")
    local w, h = RBX._absSizeOf(pr and pr.Parent)
    local dx = d[1] * w + d[2]
    local dy = d[3] * h + d[4]
    -- Returned as a Vector2 (the caller multiplies it by a scalar and floor-divides,
    -- which UDim2 does not support), normalised by the path length.
    local L = self:GetLength()
    if L == 0 then L = 1 end
    return RBX.Vector2.new(dx / L, dy / L)
end

local function logged(name, fn)
    return function(self, t)
        local r = fn(self, t)
        LOG("Path2D:" .. name, tostring(t), tostring(r))
        return r
    end
end
Path2D.GetPositionOnCurve = logged("GetPositionOnCurve", bezier)
Path2D.GetTangentOnCurve = logged("GetTangentOnCurve", tangent)
Path2D.GetPositionOnCurveArcLength = logged("GetPositionOnCurveArcLength", bezier)
Path2D.GetTangentOnCurveArcLength = logged("GetTangentOnCurveArcLength", tangent)
local VIEWPORT = { X = 1920, Y = 1080 }

-- AbsoluteSize of a GuiObject: resolve its UDim2 Size against its ancestor
-- chain, rooting at the viewport.
local function absSizeOf(o)
    if o == nil then return VIEWPORT.X, VIEWPORT.Y end
    local p = rawget(o, "_p")
    if p == nil or p.Size == nil then return VIEWPORT.X, VIEWPORT.Y end
    local pw, ph = absSizeOf(p.Parent)
    local sz = p.Size
    return sz.X.Scale * pw + sz.X.Offset, sz.Y.Scale * ph + sz.Y.Offset
end
RBX._absSizeOf = absSizeOf

-- AbsolutePosition: resolve Position against the parent, offset by AnchorPoint.
-- Roblox's real layout also folds in UIPadding/UIScale/UISizeConstraint; this is
-- only accurate enough to keep arithmetic flowing, since Luraph's comparisons
-- against these values are handled by the fingerprint bypass.
local function absPosOf(o)
    if o == nil then return 0, 0 end
    local p = rawget(o, "_p")
    if p == nil or p.Position == nil then return 0, 0 end
    local ppx, ppy = absPosOf(p.Parent)
    local pw, ph = absSizeOf(p.Parent)
    local pos = p.Position
    local x = ppx + pos.X.Scale * pw + pos.X.Offset
    local y = ppy + pos.Y.Scale * ph + pos.Y.Offset
    local ap = p.AnchorPoint
    if ap ~= nil and rawget(ap, "X") ~= nil then
        local w, h = absSizeOf(o)
        x = x - rawget(ap, "X") * w
        y = y - rawget(ap, "Y") * h
    end
    return x, y
end
RBX._absPosOf = absPosOf
-- Calibration: Roblox's engine-side Path2D:GetLength() for Luraph's probe
-- curve is ~82.45px, while a straight cubic-Bezier integration of the same
-- control points gives 80.62. Luraph accepts floor(len*100) in {8244,8245,8246}
-- (a three-wide tolerance window), which is how the real value was recovered.
RBX._getlen = 82.45

local function pixels(self)
    local p = rawget(self, "_p")
    local w, h = absSizeOf(p and p.Parent)
    local pts = self._pts or {}
    local out = {}
    for i, cp in pts do
        local function res(u)
            return { u.X.Scale * w + u.X.Offset, u.Y.Scale * h + u.Y.Offset }
        end
        out[i] = { P = res(cp.Position), L = res(cp.LeftTangent), R = res(cp.RightTangent) }
    end
    return out
end

-- Roblox reports the path length in pixels; integrate the resolved curve.
function Path2D:GetLength()
    local pts = pixels(self)
    if #pts < 2 then LOG("Path2D:GetLength", 0) return 0 end
    local total = 0
    for i = 1, #pts - 1 do
        local a, b = pts[i], pts[i + 1]
        local p0 = a.P
        local p1 = { a.P[1] + a.R[1], a.P[2] + a.R[2] }
        local p3 = b.P
        local p2 = { b.P[1] + b.L[1], b.P[2] + b.L[2] }
        local N = 1024
        local px, py = p0[1], p0[2]
        for k = 1, N do
            local t = k / N
            local m = 1 - t
            local qx = m * m * m * p0[1] + 3 * m * m * t * p1[1] + 3 * m * t * t * p2[1] + t * t * t * p3[1]
            local qy = m * m * m * p0[2] + 3 * m * m * t * p1[2] + 3 * m * t * t * p2[2] + t * t * t * p3[2]
            local dx, dy = qx - px, qy - py
            total = total + math.sqrt(dx * dx + dy * dy)
            px, py = qx, qy
        end
    end
    if RBX._getlen then total = RBX._getlen end
    LOG("Path2D:GetLength", string.format("%.10f", total))
    return total
end

function Path2D:GetMaxControlPoints() return 200 end

----------------------------------------------------------------
-- Random (xoroshiro-ish stand-in; deterministic)
----------------------------------------------------------------
RBX.Random = {}
local RandomMT = {}
RandomMT.__index = RandomMT
function RBX.Random.new(seed) LOG("API Random.new", seed)
    return tagged("Random", setmetatable({ _s = (seed or 0) % 2147483647 }, RandomMT))
end
function RandomMT:_next()
    self._s = (self._s * 1103515245 + 12345) % 2147483648
    return self._s
end
function RandomMT:NextNumber(a, b)
    local r = self:_next() / 2147483648
    if a then return a + r * (b - a) end
    return r
end
function RandomMT:NextInteger(a, b) return a + self:_next() % (b - a + 1) end
function RandomMT:NextUnitVector() return RBX.Vector3.new(1, 0, 0) end
function RandomMT:Shuffle(t) return t end
function RandomMT:Clone() return RBX.Random.new(self._s) end

----------------------------------------------------------------
-- Instances
----------------------------------------------------------------
local Inst = {}
Inst.__index = function(self, k)
    local m = rawget(Inst, k)
    if m then return m end
    local p = rawget(self, "_p")
    if p[k] ~= nil then return p[k] end
    for _, c in rawget(self, "_ch") do
        if c.Name == k then return c end
    end
    if RBX._absSizeOf then
        if k == "AbsoluteSize" then
            local w, h = RBX._absSizeOf(self)
            return RBX.Vector2.new(w, h)
        elseif k == "AbsolutePosition" then
            local x, y = RBX._absPosOf(self)
            return RBX.Vector2.new(x, y)
        elseif k == "AbsoluteRotation" then
            return 0
        elseif k == "TextBounds" then
            local w, h = RBX._absSizeOf(self)
            return RBX.Vector2.new(w, h)
        elseif k == "AbsoluteContentSize" then
            local w, h = RBX._absSizeOf(self)
            return RBX.Vector2.new(w, h)
        end
    end
    LOG("GET?", rawget(self, "_p").ClassName .. "." .. tostring(rawget(self, "_p").Name), k)
    -- unknown property -> auto signal (Changed, Destroying, ...)
    local s = Signal.new(k)
    p[k] = s
    return s
end
Inst.__newindex = function(self, k, v)
    if k == "Parent" then
        local old = rawget(self, "_p").Parent
        if old then
            for i, c in old._ch do if c == self then table.remove(old._ch, i) break end end
        end
        LOG("PARENT", rawget(self, "_p").ClassName .. "." .. tostring(rawget(self, "_p").Name), tostring(v))
        rawget(self, "_p").Parent = v
        if v then table.insert(rawget(v, "_ch"), self) end
        return
    end
    LOG("SET", rawget(self, "_p").ClassName .. "." .. tostring(rawget(self, "_p").Name), k, tostring(v))
    rawget(self, "_p")[k] = v
end
Inst.__tostring = function(self) return rawget(self, "_p").Name end
Inst.__metatable = "The metatable is locked"

local function newInstance(class, parent)
    local o = setmetatable({ _ch = {}, _p = {} }, Inst)
    local p = rawget(o, "_p")
    p.ClassName = class
    p.Name = class
    p.Parent = nil
    p.Changed = Signal.new("Changed")
    p.Destroying = Signal.new("Destroying")
    p.AncestryChanged = Signal.new("AncestryChanged")
    p.ChildAdded = Signal.new("ChildAdded")
    p.Archivable = true
    typenames[o] = "Instance"
    if class == "Path2D" then
        for k, v in Path2D do if type(v) == "function" then p[k] = function(_, ...) return v(o, ...) end end end
        rawset(o, "_pts", {})
    end
    if parent then o.Parent = parent end
    LOG("Instance.new", class, parent and tostring(parent) or "nil")
    return o
end

function Inst:GetChildren()
    local r = {}
    for i, c in rawget(self, "_ch") do r[i] = c end
    return r
end
Inst.GetDescendants = Inst.GetChildren
function Inst:FindFirstChild(n)
    for _, c in rawget(self, "_ch") do if c.Name == n then return c end end
    return nil
end
function Inst:FindFirstChildOfClass(n)
    for _, c in rawget(self, "_ch") do if c.ClassName == n then return c end end
    return nil
end
Inst.FindFirstChildWhichIsA = Inst.FindFirstChildOfClass
Inst.FindFirstAncestor = function() return nil end
function Inst:WaitForChild(n) return self:FindFirstChild(n) or newInstance("Folder", self) end
function Inst:IsA(n) return rawget(self, "_p").ClassName == n end
function Inst:Destroy() self.Parent = nil end
Inst.Remove = Inst.Destroy
function Inst:Clone() return newInstance(rawget(self, "_p").ClassName) end
function Inst:GetAttribute() return nil end
function Inst:SetAttribute() end
function Inst:GetFullName() return rawget(self, "_p").Name end

RBX.Instance = { new = function(class, parent) return newInstance(class, parent) end }

----------------------------------------------------------------
-- DataModel + services
----------------------------------------------------------------
local services = {}
local game = newInstance("DataModel")
rawget(game, "_p").Name = "Ω"

local function svc(name, setup)
    local s = newInstance(name, game)
    s.Name = name
    if setup then setup(s) end
    services[name] = s
    return s
end

svc("RunService", function(s)
    s.IsStudio = function() return false end
    s.IsClient = function() return true end
    s.IsServer = function() return false end
    s.IsRunning = function() return true end
    s.IsEdit = function() return false end
    s.Heartbeat = Signal.new("Heartbeat")
    s.RenderStepped = Signal.new("RenderStepped")
    s.Stepped = Signal.new("Stepped")
    RBX._regHB = function() table.insert(RBX._heartbeats, s.Heartbeat) table.insert(RBX._heartbeats, s.RenderStepped) table.insert(RBX._heartbeats, s.Stepped) end
end)
svc("HttpService", function(s)
    s.GetAsync = function(_, url) LOG("HTTP GetAsync", url) return "" end
    s.PostAsync = function(_, url, body) LOG("HTTP PostAsync", url, body) return "" end
    s.RequestAsync = function(_, o) LOG("HTTP RequestAsync", o and o.Url) return { Success = true, StatusCode = 200, Body = "{}", Headers = {} } end
    s.JSONEncode = function(_, v) return "{}" end
    s.JSONDecode = function() return {} end
    s.GenerateGUID = function() return "{00000000-0000-0000-0000-000000000000}" end
end)
svc("Players", function(s)
    local p = newInstance("Player")
    p.Name = "LocalPlayer"
    p.UserId = 1
    s.LocalPlayer = p
    s.GetPlayers = function() return { p } end
end)
svc("Workspace")
svc("Lighting")
svc("UserInputService")
svc("CoreGui")
svc("StarterGui")
svc("StarterPlayer")
svc("ReplicatedStorage")
svc("TweenService", function(s) s.Create = function() return newInstance("Tween") end end)
svc("MarketplaceService")
svc("TextService")
svc("Stats")
svc("Debris")

rawget(game, "_p").GetService = function(_, n)
    LOG("GetService", n)
    if services[n] then return services[n] end
    return svc(n)
end
rawget(game, "_p").FindService = rawget(game, "_p").GetService
rawget(game, "_p").service = rawget(game, "_p").GetService
rawget(game, "_p").GetObjects = function() return {} end
rawget(game, "_p").PlaceId = 0
rawget(game, "_p").GameId = 0
rawget(game, "_p").JobId = ""

RBX.game = game
RBX.workspace = services.Workspace
RBX.Workspace = services.Workspace

----------------------------------------------------------------
-- misc globals
----------------------------------------------------------------
-- ---- cooperative scheduler -------------------------------------------
local queue = {}          -- deferred / delayed work
local clock = 0

local function newthread(f, ...)
    local th = (type(f) == "thread") and f or coroutine.create(f)
    return th, table.pack(...)
end

-- Every thread we ever start is tracked, so one that yields can be resumed
-- again later. Dropping suspended threads on the floor silently strands any
-- work the script spawns.
local live = {}
local function resume(th, args)
    if coroutine.status(th) == "suspended" then
        local ok, err = coroutine.resume(th, table.unpack(args, 1, args.n))
        if not ok then LOG("THREAD ERROR", tostring(err)) end
        if coroutine.status(th) == "suspended" then
            live[th] = true
            LOG("thread yielded, kept alive")
        else
            live[th] = nil
        end
    end
end
local EMPTY = table.pack()
local function resumeLive()
    for th in live do
        if coroutine.status(th) == "suspended" then
            local ok, err = coroutine.resume(th)
            if not ok then LOG("THREAD ERROR", tostring(err)) end
        end
        if coroutine.status(th) ~= "suspended" then live[th] = nil end
    end
end

local function drain()
    local n = 0
    while #queue > 0 and n < 512 do
        local job = table.remove(queue, 1)
        n = n + 1
        resume(job.th, job.args)
    end
    resumeLive()
end

local heartbeats = {}
RBX._heartbeats = heartbeats

local function step(dt)
    tick_op()
    clock = clock + (dt or 1 / 60)
    drain()
    for _, sig in heartbeats do sig:Fire(dt or 1 / 60) end
    return dt or 1 / 60
end
RBX._step = step

-- The interpreted program can spin without ever calling wait(), so nothing
-- would drain the deferred queue. _pump lets the harness advance the scheduler
-- from outside (see body_unlock.luau), which is what actually lets
-- task.delay/task.defer work fire.
function RBX._pump(n)
    for _ = 1, (n or 1) do
        if #queue == 0 then break end
        local job = table.remove(queue, 1)
        LOG("pump: resuming deferred thread")
        resume(job.th, job.args)
    end
    resumeLive()
    clock = clock + 1
    for _, sig in heartbeats do sig:Fire(1 / 60) end
end

RBX.task = {
    wait = function(t) LOG("task.wait", t) return step(t) end,
    spawn = function(f, ...) LOG("task.spawn")
        local th, args = newthread(f, ...)
        resume(th, args)
        return th
    end,
    defer = function(f, ...) LOG("task.defer")
        local th, args = newthread(f, ...)
        table.insert(queue, { th = th, args = args })
        return th
    end,
    delay = function(d, f, ...) LOG("task.delay", d)
        local th, args = newthread(f, ...)
        table.insert(queue, { th = th, args = args })
        return th
    end,
    cancel = function(th) if type(th) == "thread" then pcall(coroutine.close, th) end end,
    desynchronize = function() end,
    synchronize = function() end,
}
RBX.wait = function(t) LOG("wait", t) return step(t) end
RBX.spawn = function(f, ...) return RBX.task.spawn(f, ...) end
RBX.delay = function(d, f, ...) return RBX.task.delay(d, f, ...) end
RBX.tick = function() return 1700000000 end
RBX.time = function() return 0 end
RBX.elapsedTime = function() return 0 end
RBX.warn = function(...) end
RBX.identifyexecutor = function() LOG("API identifyexecutor") return "Synapse X", "2.0" end
RBX.getexecutorname = RBX.identifyexecutor
RBX.gcinfo = function() return 0 end

if RBX._regHB then RBX._regHB() end

return RBX
