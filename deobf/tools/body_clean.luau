
local G = getfenv(0)

-- clean env: real libraries, untouched (Luraph verifies they are C closures)
local env = setmetatable({}, { __index = G })
for k, v in RBX do if k:sub(1, 1) ~= "_" then env[k] = v end end
env._G = env
env.getgenv = function() return env end
env.shared = {}
env.script = RBX.Instance.new("LocalScript")

local pcs, steps, t0 = {}, 0, os.clock()
local distinct = 0
env._PC = function(v)
    steps = steps + 1
    if pcs[v] == nil then pcs[v] = true distinct = distinct + 1 end
    if steps % 20000000 == 0 then
        print(("###PROG steps=%dM distinct=%d t=%.0fs"):format(steps / 1000000, distinct, os.clock() - t0))
    end
    if steps > 2000000000 then error("###PCLIMIT", 0) end
end
env._C = function() end

local co = coroutine.create(function()
    local chunk = assert(loadstring(VMSRC, "Luraph  "))
    setfenv(chunk, env)
    local ok, res = pcall(chunk, buffer.fromstring(BCSTR))
    print("###SETUP ok=" .. tostring(ok) .. " type=" .. type(res))
    if not ok then print("###ERR " .. tostring(res)) end
    if ok and type(res) == "function" then
        local ok2, err = pcall(res)
        print("###RUN ok=" .. tostring(ok2) .. " err=" .. tostring(err))
    end
end)
local ok, err = coroutine.resume(co)
print("###RESUME ok=" .. tostring(ok) .. " err=" .. tostring(err))
print("###STEPS " .. steps .. " distinct=" .. distinct)
