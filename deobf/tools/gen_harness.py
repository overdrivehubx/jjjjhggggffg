#!/usr/bin/env python3
"""Generate a self-contained .luau harness with the stage-2 VM + bytecode embedded."""
import base64, os, sys

DIR = os.path.dirname(os.path.abspath(__file__))

PRELUDE = r'''
-- base64 decode (Luau)
local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local REV = {}
for i = 1, #B64 do REV[string.byte(B64, i)] = i - 1 end
local function b64(s)
    local out, n = {}, 0
    local acc, bits = 0, 0
    for i = 1, #s do
        local c = REV[string.byte(s, i)]
        if c then
            acc = acc * 64 + c
            bits = bits + 6
            if bits >= 8 then
                bits = bits - 8
                local by = math.floor(acc / (2 ^ bits))
                acc = acc - by * (2 ^ bits)
                n = n + 1
                out[n] = string.char(by)
            end
        end
    end
    -- chunk the concat to avoid huge table.concat spikes
    local parts, p = {}, 0
    for i = 1, n, 4096 do
        p = p + 1
        parts[p] = table.concat(out, "", i, math.min(i + 4095, n))
    end
    return table.concat(parts)
end
'''


def main():
    vm = open(os.path.join(DIR, os.environ.get('VMFILE','stage2_source.lua')), 'rb').read()
    bc = open(os.path.join(DIR, 'stage2_bytecode.bin'), 'rb').read()
    body = open(os.path.join(DIR, sys.argv[1]), 'r').read()
    out = os.path.join(DIR, sys.argv[2])

    def emit(name, data):
        b = base64.b64encode(data).decode()
        chunks = [b[i:i+60000] for i in range(0, len(b), 60000)]
        lines = ['local %s_parts = {' % name]
        for c in chunks:
            lines.append('"%s",' % c)
        lines.append('}')
        lines.append('local %s = b64(table.concat(%s_parts))' % (name, name))
        lines.append('%s_parts = nil' % name)
        return '\n'.join(lines)

    mock = open(os.path.join(DIR, 'roblox_mock.luau'), 'r').read()
    norm = open(os.path.join(DIR, 'utf8norm.luau'), 'r').read()

    with open(out, 'w') as f:
        f.write(PRELUDE)
        f.write('local _G_GETLENGTH_OVERRIDE = %s\n' % os.environ.get('GETLEN', 'nil'))
        f.write('local UTF8NORM = (function()\n' + norm + '\nend)()\n')
        f.write('local GETLENGTH_OVERRIDE = _G_GETLENGTH_OVERRIDE\n')
        f.write('local RBX = (function()\n' + mock + '\nend)()\n')
        f.write(emit('VMSRC', vm) + '\n')
        f.write(emit('BCSTR', bc) + '\n')
        f.write(body)
    print('wrote', out, os.path.getsize(out), 'bytes')


main()
