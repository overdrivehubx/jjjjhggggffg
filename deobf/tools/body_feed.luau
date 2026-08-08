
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
local e, check, probe = ...
return function(...)
    local n = select("#", ...)
    if n == 1 then
        local a = ...
        if type(a) == "number" then
            local r = probe(a)
            if r ~= nil then return e(r) end
        end
    elseif n == 3 then
        local a, b, c = ...
        local r = check(a, b, c)
        if r ~= nil then return e(a, b, r) end
    end
    return e(...)
end
]==], "Luraph  "))

-- Luraph stores its own ground truth: 61 int32s at offsets 223483..223723 of
-- the decompressed blob, each the centre of the window it later builds
-- ({E-1, E, E+1}). Feeding those back at the *start* of each probe means every
-- downstream consumer sees a self-consistent measurement, not just the final
-- comparison.
local EXPECTED = { 8245, 11, 4, 8, 18, -34, -5560, 700, 2175, 13, 11, 11, 4, 4893, -2605, 5333, -2340, -57600, 91800, 101100, 161100, -246100, 137892, 12230, 50573, -289791, 183595, 11345, 25746, -270189, 169579, 18613, 44112, -267296, 208187, 22888, 39818, -266813, 178047, 12813, 5184, -256882, 184735, 31046, 56207, -109896, 328867, 40700, 17168, -302099, 169418, 2231, 11392, -263088, 180728, 7018, 2416, -288826, 148443, 1706, 8728 }
local eidx = 0

local function check(a, b, c)
    if type(b) ~= "table" or type(a) ~= "table" then return nil end
    local w = windowOf(b)
    if not w then return nil end
    if type(c) == "number" and (c == w[1] or c == w[2] or c == w[3]) then return nil end
    bypassed = bypassed + 1
    return w[2]
end

local function probe(v)
    if eidx >= #EXPECTED then return nil end
    eidx = eidx + 1
    local want = (EXPECTED[eidx] + 0.5) / 100
    print(("###FEED probe %d: measured %.6g -> %.6g (floor*100 = %d)")
        :format(eidx, v, want, EXPECTED[eidx]))
    return want
end

env._WRAP = function(m, e) return mkwrap(e, check, probe) end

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
