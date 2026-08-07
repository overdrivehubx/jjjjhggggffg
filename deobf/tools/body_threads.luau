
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

----------------------------------------------------------------
-- Luraph fingerprints the Roblox engine by sampling Path2D and comparing
-- floor(value * 100) against a three-wide tolerance window baked into its
-- own bytecode. Reproducing those engine numerics exactly from outside
-- Roblox is not tractable, so instead of faking the engine we satisfy the
-- comparison itself: when a probe value misses its window, substitute the
-- window's middle entry. The window is Luraph's own constant, so this is
-- equivalent to having answered correctly.
----------------------------------------------------------------
local bypassed = 0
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

-- Luraph carries the pattern ":(%d+)[:\r\n]", i.e. it pulls a line number out
-- of an error message. A wrapper closure defined in the harness file would make
-- error(msg, 2) blame "./harness.luau:1179" instead of "[string \"Luraph  \"]:1",
-- which is exactly the kind of thing that check exists to catch. Compiling the
-- wrapper through loadstring under the bootstrap's own chunk name makes every
-- wrapper frame report as [string "Luraph  "]:1, like the frames it replaces.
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

-- Tag every proto call with the coroutine it runs on, so the work the spawned
-- threads do (and where they stop) is separable from the main thread's.
local thids, nth = {}, 0
local curth, calls2 = nil, 0
local perth = {}
local ids2, nid2 = {}, 0
env._WRAP = function(m, e)
    local id = ids2[m]
    if id == nil then nid2 = nid2 + 1; id = nid2; ids2[m] = id end
    local w = mkwrap(e, check)
    return function(...)
        calls2 = calls2 + 1
        local th = coroutine.running()
        local tid = thids[th]
        if tid == nil then nth = nth + 1; tid = nth; thids[th] = tid; perth[tid] = 0
            print(("###NEWTHREAD t%d first call at %d"):format(tid, calls2)) end
        perth[tid] = perth[tid] + 1
        if curth ~= tid then
            print(("###SWITCH -> t%d at call %d (proto %d)"):format(tid, calls2, id))
            curth = tid
        end
        if calls2 % 4000000 == 0 then
            local p = {}
            for k, v in perth do p[#p + 1] = "t" .. k .. "=" .. v end
            print(("###THREADS calls=%dM %s"):format(calls2 / 1000000, table.concat(p, " ")))
        end
        if calls2 > 12000000 then error("###CAP", 0) end
        return w(...)
    end
end

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    local ok, res = pcall(chunk, buffer.fromstring(BCSTR))
    print(("###SETUP ok=%s type=%s %s"):format(tostring(ok), type(res), tostring(res)))
    if ok and type(res) == "function" then
        print("###RUN " .. tostring(pcall(res)))
    end
end)
print("###RESUME " .. tostring(coroutine.resume(co)))
print("###BYPASSED " .. bypassed)
