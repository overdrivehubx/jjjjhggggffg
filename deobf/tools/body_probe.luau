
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

local ids, nid = {}, 0
local RN = 30000
local ring, ri = table.create(RN), 0
local lastword, samecount = {}, {}
local calls = 0

local function keysof(t)
    local n, nums = 0, {}
    for k in t do
        n = n + 1
        if type(k) == "number" then nums[#nums + 1] = k end
        if n > 40000 then break end
    end
    table.sort(nums)
    if n == 0 then return "{}" end
    if #nums > 24 or #nums == 0 then return "{#" .. n .. "}" end
    local s = {}
    for i, v in nums do s[i] = string.format("%.14g", v) end
    return "{" .. table.concat(s, ",") .. "}"
end

env._WRAP = function(m, e)
    local id = ids[m]
    if id == nil then nid = nid + 1; id = nid; ids[m] = id end
    return function(...)
        calls = calls + 1
        local n = select("#", ...)
        local parts = { "p" .. id .. "(" }
        for k = 1, n do
            local x = (select(k, ...))
            local t = type(x)
            parts[#parts + 1] = (t == "number" and string.format("%.14g", x))
                or (t == "string" and ('%q'):format(#x > 30 and x:sub(1, 30) or x))
                or (t == "table" and keysof(x)) or t
            parts[#parts + 1] = ","
        end
        ri = ri % RN + 1
        ring[ri] = table.concat(parts) .. ")"

        if n == 0 then
            local v = e()
            if lastword[id] == v then
                samecount[id] = (samecount[id] or 0) + 1
                if samecount[id] > 40 then
                    print("###FROZEN calls=" .. calls)
                    for k = 1, RN do
                        local x = ring[(ri + k - 1) % RN + 1]
                        if x then print("###C " .. x) end
                    end
                    error("###BAIL", 0)
                end
            else
                samecount[id] = 0; lastword[id] = v
            end
            return v
        end
        return e(...)
    end
end

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    local ok, res = pcall(chunk, buffer.fromstring(BCSTR))
    if ok and type(res) == "function" then pcall(res) end
end)
coroutine.resume(co)
print("###NOFREEZE calls=" .. calls)
