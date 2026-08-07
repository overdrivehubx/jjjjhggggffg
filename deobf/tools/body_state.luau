
local G = getfenv(0)
local env = setmetatable({}, { __index = G })
for k, v in RBX do if k:sub(1, 1) ~= "_" then env[k] = v end end
env._G = env
env.getgenv = function() return env end
env.shared = {}
env.script = RBX.Instance.new("LocalScript")

local ids, n = {}, 0
local steps = 0
local t0 = os.clock()
local states = {}      -- distinct (proto, pc, registers) states seen
local nstates = 0
local marks = {}

env._EXP = function(m, pc, reg)
    steps = steps + 1
    local id = ids[m]
    if id == nil then n = n + 1 id = n ids[m] = id end
    -- fingerprint the interpreter state
    local k = id .. "|" .. pc
    for r = 1, 16 do
        local x = reg[r]
        local t = type(x)
        if t == "number" then k = k .. "|" .. string.format("%.17g", x)
        elseif t == "nil" then k = k .. "|z"
        elseif t == "string" then k = k .. "|s" .. #x
        elseif t == "boolean" then k = k .. "|b" .. tostring(x)
        else k = k .. "|" .. t end
    end
    if states[k] == nil then
        states[k] = true
        nstates = nstates + 1
    end
    if steps % 20000000 == 0 then
        marks[#marks + 1] = nstates
        print(("###STATE step=%dM distinct_states=%d t=%.0fs"):format(steps / 1000000, nstates, os.clock() - t0))
    end
    if steps > 300000000 then error("###STOP", 0) end
end

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    pcall(chunk, buffer.fromstring(BCSTR))
end)
coroutine.resume(co)
print("###END steps=" .. steps .. " distinct_states=" .. nstates)
