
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

local arrs = {}
env._T = function(m, pc, B, F, J, P, R, i, j, S, Q)
    steps = steps + 1
    local id = pids[m]
    if id == nil then
        npid = npid + 1; id = npid; pids[m] = id
        if id == 238 and trigger == nil then trigger = steps + 400 end
    end
    if arrs[id] == nil and id >= 225 then
        arrs[id] = { m = m, F = F, J = J, P = P, R = R, i = i, j = j, S = S }
    end
    if id >= 230 then
        ri2 = ri2 % RN2 + 1
        ring2[ri2] = ("p%d pc=%d op=%s | %s"):format(id, pc, tostring(m[pc]), snap(B))
    end
    if trigger and steps > trigger then
        local function enc(x)
            local t = type(x)
            if t == "number" then
                return (x % 1 == 0 and math.abs(x) < 1e15) and string.format("%d", x) or string.format("%.14g", x)
            elseif t == "string" then return '"' .. x:gsub('[^ -~]', function(c) return ("\\%d"):format(c:byte()) end) .. '"'
            elseif t == "nil" then return "-"
            elseif t == "boolean" then return tostring(x)
            elseif t == "table" then return "T"
            elseif t == "function" then return "F" end
            return t
        end
        for id2 = 225, 245 do
            local a = arrs[id2]
            if a then
                local n = 0
                for _, arr in { a.m, a.F, a.J, a.P, a.R, a.i, a.j } do
                    if type(arr) == "table" then
                        for k in arr do if type(k) == "number" and k > n then n = k end end
                    end
                end
                print(("###PROTO %d len=%d"):format(id2, n))
                local function at(t, k) if type(t) == "table" then return t[k] end return nil end
                for k = 1, n do
                    print(("###A %d %d | op=%s F=%s J=%s P=%s R=%s i=%s j=%s"):format(
                        id2, k, enc(at(a.m, k)), enc(at(a.F, k)), enc(at(a.J, k)),
                        enc(at(a.P, k)), enc(at(a.R, k)), enc(at(a.i, k)), enc(at(a.j, k))))
                end
            end
        end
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
