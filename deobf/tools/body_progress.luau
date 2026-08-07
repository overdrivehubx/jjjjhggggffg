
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

local ids, nid = {}, 0
local seenargs, ndistinct, calls = {}, 0, 0
local t0 = os.clock()

env._WRAP = function(m, e)
    local id = ids[m]
    if id == nil then nid = nid + 1; id = nid; ids[m] = id end
    return function(...)
        calls = calls + 1
        do
            local n = select("#", ...)
            local k = id .. "|" .. n
            for j = 1, math.min(n, 4) do
                local x = (select(j, ...))
                local t = type(x)
                k = k .. "|" .. ((t == "number") and string.format("%.17g", x)
                    or (t == "string") and ("s" .. #x) or t)
            end
            if seenargs[k] == nil then seenargs[k] = true; ndistinct = ndistinct + 1 end
            if calls % 3000000 == 0 then
                print(("###PROGRESS calls=%dM distinct_arg_tuples=%d t=%.0fs"):format(
                    calls / 1000000, ndistinct, os.clock() - t0))
            end
            if calls > 45000000 then error("###CAP", 0) end
        end
        if select("#", ...) == 3 then
            local a, b, c = ...
            if type(b) == "table" and type(a) == "table" then
                local w = windowOf(b)
                if w and (type(c) ~= "number" or (c ~= w[1] and c ~= w[2] and c ~= w[3])) then
                    bypassed = bypassed + 1
                    print(("###BYPASS #%d window {%d,%d,%d} got %s -> %d")
                        :format(bypassed, w[1], w[2], w[3], tostring(c), w[2]))
                    return e(a, b, w[2])
                end
            end
        end
        return e(...)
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
