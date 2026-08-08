
local G = getfenv(0)

-- Coverage of the 2.29 MB layer-1 program: which byte ranges are ever read.
local realbuffer = buffer
local BUCKET = 65536
local cov, maxoff, nreads = {}, 0, 0
local RT, rti, RN2 = {}, 0, 64
local lastreadcall = 0
local callctr = 0
local mockbuf = {}
for k, v in realbuffer do
    if type(v) == "function" and k:sub(1, 4) == "read" then
        mockbuf[k] = function(b, off, ...)
            nreads = nreads + 1
            if type(off) == "number" then
                if off > maxoff then maxoff = off end
                local i = off // BUCKET
                cov[i] = (cov[i] or 0) + 1
                rti = rti % RN2 + 1
                RT[rti] = k .. "@" .. off
                lastreadcall = callctr
            end
            return v(b, off, ...)
        end
    else
        mockbuf[k] = v
    end
end
local function report()
    print("###LASTREADCALL " .. lastreadcall .. " of " .. callctr)
    local out = {}
    for k = 1, RN2 do
        local x = RT[(rti + k - 1) % RN2 + 1]
        if x then out[#out + 1] = x end
    end
    print("###TAILREADS " .. table.concat(out, " "))
    local total, touched = 0, 0
    for _ in cov do touched = touched + 1 end
    for _, c in cov do total = total + c end
    print(("###COVERAGE reads=%d maxoffset=%d buckets_touched=%d/%d bytes_span=%.2fMB"):format(
        nreads, maxoff, touched, math.ceil(#BCSTR / BUCKET), maxoff / 1048576))
    local keys = {}
    for i in cov do keys[#keys + 1] = i end
    table.sort(keys)
    local runs, prev = {}, nil
    for _, i in keys do
        if prev == nil or i ~= prev + 1 then runs[#runs + 1] = { i, i } else runs[#runs][2] = i end
        prev = i
    end
    for _, r in runs do
        print(("###RANGE %d..%d  (%.0f KB .. %.0f KB)"):format(
            r[1], r[2], r[1] * BUCKET / 1024, (r[2] + 1) * BUCKET / 1024))
    end
end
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
env.buffer = mockbuf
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

local covn = 0
env._WRAP = function(m, e)
    local w = mkwrap(e, check)
    return function(...)
        covn = covn + 1
        callctr = covn
        if covn == 4000000 then report() error("###CAP", 0) end
        return w(...)
    end
end

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    local ok, res = pcall(chunk, realbuffer.fromstring(BCSTR))
    print(("###SETUP ok=%s type=%s %s"):format(tostring(ok), type(res), tostring(res)))
    if ok and type(res) == "function" then
        print("###RUN " .. tostring(pcall(res)))
    end
end)
print("###RESUME " .. tostring(coroutine.resume(co)))
print("###BYPASSED " .. bypassed)
