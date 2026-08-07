
local LIFT_ENABLED = (LIFTMODE ~= "off")
local G = getfenv(0)
local env = setmetatable({}, { __index = G })
for k, v in RBX do if k:sub(1, 1) ~= "_" then env[k] = v end end
env._G = env
env.getgenv = function() return env end
env.shared = {}
env.script = RBX.Instance.new("LocalScript")

-- Roblox extends utf8 with Unicode normalisation; the stock Luau CLI does not
-- have it, and Luraph's inner VM will not proceed without it.
do
    local u = {}
    for k, v in utf8 do u[k] = v end
    u.nfcnormalize = UTF8NORM.nfcnormalize
    u.nfdnormalize = UTF8NORM.nfdnormalize
    u.graphemes = UTF8NORM.graphemes
    env.utf8 = u
end


----------------------------------------------------------------
-- Layer-2 primitive lifting.
--
-- Luraph's inner VM implements its bitwise primitives bit-by-bit in
-- bytecode, so each one costs hundreds of outer-VM steps. We watch every
-- proto's (args -> result) behaviour; once a proto has behaved exactly
-- like a native operation across a learning window -- and exactly one
-- candidate survives with enough confirmed tests -- we swap in the native
-- version, guarded, with periodic differential re-verification.
----------------------------------------------------------------
local bxor, band, bor, extract = bit32.bxor, bit32.band, bit32.bor, bit32.extract
local bnot, lshift, rshift, arshift = bit32.bnot, bit32.lshift, bit32.rshift, bit32.arshift
local lrotate, rrotate, countlz, countrz = bit32.lrotate, bit32.rrotate, bit32.countlz, bit32.countrz
local floor = math.floor
local U32 = 4294967296

local function isu32(x) return type(x) == "number" and x >= 0 and x < U32 and x % 1 == 0 end
local function isbit(x) return type(x) == "number" and x >= 1 and x <= 32 and x % 1 == 0 end

local g1 = function(n, a) return n == 1 and isu32(a) end
local g2 = function(n, a, b) return n == 2 and isu32(a) and isu32(b) end
local gshift = function(n, a, b)
    return n == 2 and isu32(a) and type(b) == "number" and b % 1 == 0 and b >= 0 and b <= 32
end
local gdiv = function(n, a, b) return g2(n, a, b) and b ~= 0 end

local CANDIDATES = {
    { name = "bnot",     guard = g1, f = function(a) return bnot(a) end },
    { name = "countlz",  guard = g1, f = function(a) return countlz(a) end },
    { name = "countrz",  guard = g1, f = function(a) return countrz(a) end },

    { name = "bxor",     guard = g2, f = function(a, b) return bxor(a, b) end },
    { name = "band",     guard = g2, f = function(a, b) return band(a, b) end },
    { name = "bor",      guard = g2, f = function(a, b) return bor(a, b) end },
    { name = "add",      guard = g2, f = function(a, b) return a + b end },
    { name = "sub",      guard = g2, f = function(a, b) return a - b end },
    { name = "mul",      guard = g2, f = function(a, b) return a * b end },
    { name = "addmod32", guard = g2, f = function(a, b) return (a + b) % U32 end },
    { name = "submod32", guard = g2, f = function(a, b) return (a - b) % U32 end },
    { name = "mulmod32", guard = g2, f = function(a, b) return (a * b) % U32 end },
    { name = "mod",      guard = gdiv, f = function(a, b) return a % b end },
    { name = "idiv",     guard = gdiv, f = function(a, b) return floor(a / b) end },

    { name = "lshift",   guard = gshift, f = function(a, b) return lshift(a, b) end },
    { name = "rshift",   guard = gshift, f = function(a, b) return rshift(a, b) end },
    { name = "arshift",  guard = gshift, f = function(a, b) return arshift(a, b) end },
    { name = "lrotate",  guard = gshift, f = function(a, b) return lrotate(a, b) end },
    { name = "rrotate",  guard = gshift, f = function(a, b) return rrotate(a, b) end },

    {   -- 1-based inclusive bit range: (n, lo) -> bit lo ; (n, lo, hi) -> bits lo..hi
        name = "bitfield",
        guard = function(n, a, b, c)
            if not (isu32(a) and isbit(b)) then return false end
            if n == 2 then return true end
            return n == 3 and isbit(c) and c >= b
        end,
        f = function(a, b, c)
            if c == nil then return extract(a, b - 1, 1) end
            return extract(a, b - 1, c - b + 1)
        end,
    },
}

local LEARN = LIFT_ENABLED and 4000 or 0   -- calls spent observing before deciding
local MINTEST = 300                        -- confirmed matches a candidate needs
local RECHECK = 0xFFFF                     -- differential re-check ~1 call in 65536

local liftedcalls, totalcalls, fetches = 0, 0, 0
local ids, nid = {}, 0
local pcalls, plen, pnative, psample = {}, {}, {}, {}
local tstart, nextreport = os.clock(), 10

env._WRAP = function(m, e)
    local id = ids[m]
    if id == nil then
        nid = nid + 1; id = nid; ids[m] = id; pcalls[id] = 0; plen[id] = #m
    end

    local seen = 0
    local live = {}
    for _, c in CANDIDATES do live[#live + 1] = { c = c, tested = 0 } end
    local native, guard, nname
    local kind = 0          -- 0 = not lifted, 1 = bxor, 2 = bitfield, 3 = other native

    return function(...)
        -- Hot paths are written out inline: routing through guard()/isu32()
        -- cost ~28% of total runtime when it was three nested calls.
        if kind == 1 then                                   -- bxor(a, b)
            local a, b = ...
            if type(a) == "number" and type(b) == "number"
               and a >= 0 and a < U32 and a % 1 == 0
               and b >= 0 and b < U32 and b % 1 == 0
               and select("#", ...) == 2 then
                liftedcalls = liftedcalls + 1
                if band(liftedcalls, RECHECK) ~= 0 then return bxor(a, b) end
                local fast, real = bxor(a, b), e(...)
                if fast ~= real then
                    print(("###DIVERGED proto=%d bxor: %s vs %s"):format(id, tostring(fast), tostring(real)))
                    kind = 0
                end
                return real
            end
            return e(...)

        elseif kind == 2 then                               -- bitfield(a, lo [, hi])
            local a, b, c = ...
            if type(a) == "number" and type(b) == "number"
               and a >= 0 and a < U32 and a % 1 == 0
               and b >= 1 and b <= 32 and b % 1 == 0 then
                local n = select("#", ...)
                local v
                if n == 2 then
                    v = extract(a, b - 1, 1)
                elseif n == 3 and type(c) == "number" and c >= b and c <= 32 and c % 1 == 0 then
                    v = extract(a, b - 1, c - b + 1)
                end
                if v ~= nil then
                    liftedcalls = liftedcalls + 1
                    if band(liftedcalls, RECHECK) ~= 0 then return v end
                    local real = e(...)
                    if v ~= real then
                        print(("###DIVERGED proto=%d bitfield: %s vs %s"):format(id, tostring(v), tostring(real)))
                        kind = 0
                    end
                    return real
                end
            end
            return e(...)

        elseif kind == 3 then                               -- any other lifted primitive
            local a, b, c = ...
            local n = select("#", ...)
            if guard(n, a, b, c) then
                liftedcalls = liftedcalls + 1
                if band(liftedcalls, RECHECK) ~= 0 then return native(a, b, c) end
                local fast, real = native(a, b, c), e(...)
                if fast ~= real then
                    print(("###DIVERGED proto=%d %s: %s vs %s"):format(id, nname, tostring(fast), tostring(real)))
                    kind = 0
                end
                return real
            end
            return e(...)
        end

        ------------------------------------------------------------------
        -- cold path: statistics + candidate learning
        ------------------------------------------------------------------
        totalcalls = totalcalls + 1
        pcalls[id] = pcalls[id] + 1
        local n = select("#", ...)

        if n == 0 then
            fetches = fetches + 1
            local el = os.clock() - tstart
            if el > nextreport then
                nextreport = el + 10
                print(("###RATE t=%.0fs layer2_instr=%d (%.0f/s) calls=%d lifted=%d"):format(
                    el, fetches, fetches / el, totalcalls, liftedcalls))
                local arr = {}
                for pid, cc in pcalls do arr[#arr + 1] = { pid, cc } end
                table.sort(arr, function(x, y) return x[2] > y[2] end)
                for k = 1, math.min(#arr, 8) do
                    local pid = arr[k][1]
                    print(("###TOP %d len=%d calls=%d native=%s sample=%s"):format(
                        pid, plen[pid], arr[k][2], tostring(pnative[pid]), tostring(psample[pid])))
                end
            end
        end

        if seen >= LEARN then return e(...) end
        seen = seen + 1

        local r = table.pack(e(...))

        if psample[id] == nil then
            local ps = {}
            for k = 1, math.min(n, 4) do
                local x = (select(k, ...))
                ps[k] = (type(x) == "number") and string.format("%.17g", x) or type(x)
            end
            psample[id] = table.concat(ps, ",") .. "->" ..
                ((r.n >= 1 and type(r[1]) == "number") and string.format("%.17g", r[1])
                 or (r.n == 0 and "void" or type(r[1])))
        end

        if r.n ~= 1 or type(r[1]) ~= "number" or n < 1 or n > 3 then
            live = {}
        else
            local a, b, c = ...
            local keep = {}
            for _, ent in live do
                if ent.c.guard(n, a, b, c) then
                    local ok, v = pcall(ent.c.f, a, b, c)
                    if ok and v == r[1] then
                        ent.tested = ent.tested + 1
                        keep[#keep + 1] = ent
                    end
                else
                    keep[#keep + 1] = ent
                end
            end
            live = keep
        end

        if seen >= LEARN then
            local proven = {}
            for _, ent in live do
                if ent.tested >= MINTEST then proven[#proven + 1] = ent end
            end
            -- Several candidates can survive when one only ever saw a subset of
            -- the calls; the one confirmed on the most calls explains a strict
            -- superset of the others, so it wins. A tie stays ambiguous.
            table.sort(proven, function(x, y) return x.tested > y.tested end)
            if #proven >= 1 and (#proven == 1 or proven[1].tested > proven[2].tested) then
                native, guard, nname = proven[1].c.f, proven[1].c.guard, proven[1].c.name
                pnative[id] = nname
                kind = (nname == "bxor" and 1) or (nname == "bitfield" and 2) or 3
                local also = {}
                for k = 2, #proven do also[#also + 1] = proven[k].c.name .. "/" .. proven[k].tested end
                print(("###LIFT proto %d (len %d) -> %s (%d confirmed)%s"):format(
                    id, #m, nname, proven[1].tested,
                    #also > 0 and ("  [over " .. table.concat(also, " ") .. "]") or ""))
            elseif #proven > 1 then
                local names = {}
                for _, ent in proven do names[#names + 1] = ent.c.name .. "/" .. ent.tested end
                print(("###AMBIGUOUS proto %d (len %d): %s"):format(id, #m, table.concat(names, " ")))
            end
        end
        return table.unpack(r, 1, r.n)
    end
end

----------------------------------------------------------------
local t0 = os.clock()
print("###START")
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
print(("###DONE t=%.0fs calls=%d lifted=%d protos=%d"):format(os.clock() - t0, totalcalls, liftedcalls, nid))
