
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

local ids, nprotos = {}, 0
local info = {}
local steps = 0
local LIMIT = 200000000000
local t0 = os.clock()
-- ring of the most recent (proto, pc) pairs
local RN = 512
local ring, ri = table.create(RN), 0

rawset(env, "_EXP", function(m, F, J, P, R, i, j, S, Q, pc)
    steps = steps + 1
    local id = ids[m]
    if id == nil then
        nprotos = nprotos + 1
        id = nprotos
        ids[m] = id
        info[id] = { m = m, F = F, J = J, P = P, R = R, i = i, j = j, S = S, hist = {}, n = 0 }
        if id > 126 then print(("###NEWPROTO %d len=%d atstep=%d"):format(id, #m, steps)) end
    end
    local d = info[id]
    d.n = d.n + 1
    d.hist[pc] = (d.hist[pc] or 0) + 1
    ri = ri % RN + 1
    ring[ri] = id * 100000 + pc
    if steps % 200000000 == 0 then
        print(("###PROG steps=%dM protos=%d t=%.0fs"):format(steps / 1000000, nprotos, os.clock() - t0))
    end
    if steps > LIMIT then error("###STOP", 0) end
end)

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    local ok, res = pcall(chunk, buffer.fromstring(BCSTR))
    print("###SETUP ok=" .. tostring(ok) .. " " .. tostring(res))
end)
coroutine.resume(co)
print("###STEPS " .. steps .. " protos=" .. nprotos)

-- which protos burn the steps
local arr = {}
for id, d in info do arr[#arr + 1] = { id, d.n } end
table.sort(arr, function(a, b) return a[2] > b[2] end)
for k = 1, math.min(#arr, 6) do
    local id, n = arr[k][1], arr[k][2]
    print(("###HOTPROTO %d steps=%d len=%d"):format(id, n, #info[id].m))
end

local hot = arr[1][1]
local d = info[hot]
local ha = {}
for pc, n in d.hist do ha[#ha + 1] = { pc, n } end
table.sort(ha, function(a, b) return a[1] < b[1] end)
print("###LOOPPROTO " .. hot .. " distinctpc=" .. #ha)
local cyc = {}
for _, x in ha do if x[2] > 1000 then cyc[#cyc + 1] = x[1] end end
table.sort(cyc)
print("###CYCLEPCS " .. table.concat(cyc, ","))

print("###RINGTAIL")
local out = {}
for k = 1, RN do
    local x = ring[(ri + k - 1) % RN + 1]
    if x then out[#out + 1] = math.floor(x / 100000) .. ":" .. (x % 100000) end
end
print(table.concat(out, " "))
