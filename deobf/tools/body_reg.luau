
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
env._EXP = function(m, pc, reg)
    steps = steps + 1
    local id = ids[m]
    if id == nil then n = n + 1 id = n ids[m] = id end
    if steps % 20000000 == 0 then
        local p = {}
        for k = 1, 12 do
            local x = reg[k]
            p[k] = (type(x) == "number") and string.format("%.6g", x) or type(x)
        end
        print(("###REG step=%dM t=%.0fs proto=%d pc=%d | %s"):format(
            steps / 1000000, os.clock() - t0, id, pc, table.concat(p, " ")))
    end
    if steps > 600000000 then error("###STOP", 0) end
end

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    print("###SETUP " .. tostring(pcall(chunk, buffer.fromstring(BCSTR))))
end)
coroutine.resume(co)
print("###END steps=" .. steps .. " protos=" .. n)
