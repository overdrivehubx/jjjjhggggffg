#!/usr/bin/env python3
"""Luraph v14.7 stage-1 unpacker: ASCII85-variant decode + raw LZMA1 decompress."""
import re, struct, lzma, sys, os

SCRATCH = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.getcwd()

def a85(s: str) -> bytes:
    s = s[4:]                    # string.sub(w, 5) -> drop "LPH:" / "LPH}"
    s = s.replace('z', '!!!!!')  # zero run expansion
    out = bytearray()
    n = len(s) - len(s) % 5
    for i in range(0, n, 5):
        r = 0
        for ch in s[i:i+5]:
            r = r * 85 + (ord(ch) - 33)
        out += struct.pack('<I', r & 0xFFFFFFFF)
    if n != len(s):
        print('  [!] %d trailing chars ignored' % (len(s) - n), file=sys.stderr)
    return bytes(out)

def lzma_raw(data: bytes) -> bytes:
    d = lzma.LZMADecompressor(
        format=lzma.FORMAT_RAW,
        filters=[{"id": lzma.FILTER_LZMA1, "lc": 3, "lp": 0, "pb": 0,
                  "dict_size": 1 << 26}])
    return d.decompress(data)

def main():
    if len(sys.argv) < 2:
        print('usage: unpack_stage1.py <protected.lua> [outdir]', file=sys.stderr)
        raise SystemExit(2)
    src = open(sys.argv[1], 'rb').read().decode('latin1')
    spans, i = [], 0
    while True:
        m = re.compile(r'\[(=+)\[').search(src, i)
        if not m:
            break
        close = ']' + m.group(1) + ']'
        s = m.end(); e = src.find(close, s)
        spans.append(src[s:e]); i = e + len(close)

    names = ['stage2_source.lua', 'stage2_bytecode.bin']
    for k, payload in enumerate(spans):
        raw = a85(payload)
        print('payload %d: %d chars -> %d packed bytes' % (k, len(payload), len(raw)))
        out = lzma_raw(raw)
        print('  decompressed -> %d bytes' % len(out))
        p = os.path.join(SCRATCH, names[k])
        open(p, 'wb').write(out)
        print('  wrote', p)

main()
