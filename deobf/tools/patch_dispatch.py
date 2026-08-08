#!/usr/bin/env python3
"""Insert instrumentation into the layer-1 VM's three dispatch sites.

Each site reads the next opcode as `local <var> = (m[<pc>])`; we splice a call
to `_T(m, pc, regs, F, J, P, R, i, j, S, Q)` immediately before it, which hands
the harness the whole decoded proto (opcode array + parallel operand arrays +
register file) once per executed instruction. Also wraps the proto-closure
factory so protos can be identified by their opcode-array identity.
"""
import sys, re

SITES = [(30068, 'r', 'v'), (35520, 'y', 'v'), (37631, 'v', 'B')]


def main():
    src = open(sys.argv[1], encoding='latin1').read()
    out = src
    for off, pc, reg in reversed(SITES):
        out = out[:off] + '_T(m,%s,%s,F,J,P,R,i,j,S,Q);' % (pc, reg) + out[off:]
    j = out.index('return e;', 24518)          # tail of YD, the closure factory
    out = out[:j] + 'return _WRAP(m,e);' + out[j + len('return e;'):]
    open(sys.argv[2], 'w', encoding='latin1').write(out)
    print('patched %s -> %s (+%d bytes)' % (sys.argv[1], sys.argv[2], len(out) - len(src)))


main()
