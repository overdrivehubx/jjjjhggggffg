
local G = getfenv(0)
local env
env = setmetatable({}, {
    __index = function(t, k)
        local v = RBX[k]
        if v == nil then v = G[k] end
        rawset(t, k, v)
        return v
    end,
})
rawset(env, "_G", env)
rawset(env, "shared", {})
rawset(env, "getgenv", function() return env end)
rawset(env, "script", RBX.Instance.new("LocalScript"))
rawset(env, "_C", function() end)
rawset(env, "_PC", function() end)

----------------------------------------------------------------
-- capture each proto's decoded instruction arrays
----------------------------------------------------------------
local protos, nprotos = {}, 0
local steps = 0
rawset(env, "_EXP", function(m, F, J, P, R, i, j, S, Q)
    steps = steps + 1
    if steps > 60000000 then error("###STOP", 0) end
    if protos[m] == nil then
        nprotos = nprotos + 1
        protos[m] = { id = nprotos, m = m, F = F, J = J, P = P, R = R, i = i, j = j, S = S, Q = Q }
        print("###PROTO " .. nprotos .. " len=" .. #m)
    end
end)

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    local ok, res = pcall(chunk, buffer.fromstring(BCSTR))
    print("###SETUP ok=" .. tostring(ok) .. " " .. tostring(res))
end)
print("###RESUME " .. tostring(select(1, coroutine.resume(co))))
print("###NPROTOS " .. nprotos)

----------------------------------------------------------------
-- serialise
----------------------------------------------------------------
local function enc(x)
    local t = type(x)
    if t == "number" then
        if x % 1 == 0 and math.abs(x) < 1e15 then return "n:" .. string.format("%d", x) end
        return "n:" .. string.format("%.17g", x)
    elseif t == "string" then return "s:" .. x:gsub("[\\\n\r\t\1-\31\127-\255]", function(c) return ("\\%03d"):format(c:byte()) end)
    elseif t == "boolean" then return "b:" .. tostring(x)
    elseif t == "nil" then return "z:"
    elseif t == "table" then return "t:" .. tostring(x)
    elseif t == "function" then return "f:" .. tostring(x)
    else return t .. ":" .. tostring(x) end
end

for _, p in protos do
    print("###BEGIN " .. p.id)
    local n = 0
    for _, arr in { p.m, p.F, p.J, p.P, p.R, p.i, p.j } do
        if type(arr) == "table" then
            for k in arr do if type(k) == "number" and k > n then n = k end end
        end
    end
    local function at(a, k) if type(a) == "table" then return a[k] end return nil end
    print("###LEN " .. n)
    for idx = 1, n do
        print(("###I %d|%s|%s|%s|%s|%s|%s|%s"):format(idx,
            enc(at(p.m, idx)), enc(at(p.F, idx)), enc(at(p.J, idx)), enc(at(p.P, idx)),
            enc(at(p.R, idx)), enc(at(p.i, idx)), enc(at(p.j, idx))))
    end
    -- upvalue / constant table S
    local sn = 0
    if type(p.S) == "table" then
        for k in p.S do if type(k) == "number" and k > sn then sn = k end end
    end
    print("###SLEN " .. sn)
    for idx = 1, sn do print(("###SV %d|%s"):format(idx, enc(p.S[idx]))) end
    print("###END " .. p.id)
end
