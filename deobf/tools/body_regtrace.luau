
local G = getfenv(0)
local env = setmetatable({}, { __index = G })
for k, v in RBX do if k:sub(1, 1) ~= "_" then env[k] = v end end
do
    local u = {}
    for k, v in utf8 do u[k] = v end
    u.nfcnormalize = UTF8NORM.nfcnormalize
    u.nfdnormalize = UTF8NORM.nfdnormalize
    u.graphemes = UTF8NORM.graphemes
    env.utf8 = u
end
env._G = env
env.getgenv = function() return env end
env.shared = {}
env.script = RBX.Instance.new("LocalScript")

local function windowOf(t)
    local ks = {}
    for k in t do
        if type(k) ~= "number" then return nil end
        ks[#ks + 1] = k
        if #ks > 4 then return nil end
    end
    if #ks ~= 3 then return nil end
    table.sort(ks)
    if ks[2] ~= ks[1] + 1 or ks[3] ~= ks[2] + 1 then return nil end
    return ks
end

local bypassed = 0
local mkwrap = assert(loadstring([==[
local e, check = ...
return function(...)
    if select("#", ...) == 3 then
        local a, b, c = ...
        local r = check(a, b, c)
        if r ~= nil then return e(a, b, r) end
    end
    return e(...)
end
]==], "Luraph  "))
local function check(a, b, c)
    if type(b) ~= "table" or type(a) ~= "table" then return nil end
    local w = windowOf(b)
    if not w then return nil end
    if type(c) == "number" and (c == w[1] or c == w[2] or c == w[3]) then return nil end
    bypassed = bypassed + 1
    return w[2]
end
env._WRAP = function(m, e) return mkwrap(e, check) end

----------------------------------------------------------------
-- Instruction-level trace of the interpreted program.
----------------------------------------------------------------
local pids, npid = {}, 0
local RN = 260000
local ring = table.create(RN)
local ri, steps = 0, 0
local trigger = nil

-- Instruction trace with register snapshots for the protos around the trap.
local RN2 = 30000
local ring2 = table.create(RN2)
local ri2 = 0

local function snap(B)
    local p = {}
    for k = 1, 20 do
        local x = B[k]
        local t = type(x)
        p[k] = (t == "number") and string.format("%.10g", x)
            or (t == "nil") and "-"
            or (t == "boolean") and tostring(x)
            or (t == "string") and ("s:" .. #x)
            or t:sub(1, 3)
    end
    return table.concat(p, " ")
end

env._T = function(m, pc, B)
    steps = steps + 1
    local id = pids[m]
    if id == nil then
        npid = npid + 1; id = npid; pids[m] = id
        if id == 238 and trigger == nil then trigger = steps + 400 end
    end
    if id >= 230 then
        ri2 = ri2 % RN2 + 1
        ring2[ri2] = ("p%d pc=%d op=%s | %s"):format(id, pc, tostring(m[pc]), snap(B))
    end
    if trigger and steps > trigger then
        print("###DUMP2")
        for k = 1, RN2 do
            local x = ring2[(ri2 + k - 1) % RN2 + 1]
            if x then print("###X " .. x) end
        end
        error("###BAIL", 0)
    end
end

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    pcall(chunk, buffer.fromstring(BCSTR))
end)
coroutine.resume(co)
