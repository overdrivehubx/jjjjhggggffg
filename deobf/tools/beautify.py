#!/usr/bin/env python3
"""Very small Lua/Luau pretty printer: enough to make the Luraph stage-2 VM readable."""
import re, sys

OPEN = {'function', 'if', 'for', 'while', 'do', 'repeat', 'then', 'else', 'elseif'}


def tokenize(src):
    """Yield ('code', text) and ('str', text) chunks so we never reformat string bodies."""
    i, n = 0, len(src)
    buf = []
    while i < n:
        c = src[i]
        if c in '"\'':
            if buf:
                yield ('code', ''.join(buf)); buf = []
            q = c; j = i + 1
            while j < n:
                if src[j] == '\\':
                    j += 2; continue
                if src[j] == q:
                    j += 1; break
                j += 1
            yield ('str', src[i:j]); i = j; continue
        m = re.match(r'\[(=*)\[', src[i:])
        if m:
            if buf:
                yield ('code', ''.join(buf)); buf = []
            close = ']' + m.group(1) + ']'
            j = src.find(close, i + m.end())
            j = n if j < 0 else j + len(close)
            yield ('str', src[i:j]); i = j; continue
        if src.startswith('--', i):
            if buf:
                yield ('code', ''.join(buf)); buf = []
            j = src.find('\n', i)
            j = n if j < 0 else j
            yield ('str', src[i:j]); i = j; continue
        buf.append(c); i += 1
    if buf:
        yield ('code', ''.join(buf))


def beautify(src):
    out, indent = [], 0
    line = []

    def flush():
        nonlocal line
        if line:
            text = ''.join(line).strip()
            if text:
                out.append('  ' * max(indent, 0) + text)
            line = []

    for kind, text in tokenize(src):
        if kind == 'str':
            line.append(text)
            continue
        # split code on word boundaries and ';'
        for tok in re.split(r'(\b\w+\b|;)', text):
            if not tok:
                continue
            if tok == ';':
                line.append(';')
                flush()
            elif tok in ('end', 'until', 'elseif', 'else'):
                flush()
                indent -= 1
                line.append(tok)
                if tok in ('elseif', 'else'):
                    flush()
                    indent += 1
                else:
                    flush()
            elif tok == 'function':
                line.append(tok)
                indent += 1
            elif tok in ('then', 'do'):
                line.append(tok)
                flush()
            elif tok == 'repeat':
                line.append(tok)
                flush()
                indent += 1
            elif tok == 'if' or tok == 'while' or tok == 'for':
                line.append(tok)
                indent += 1
            else:
                line.append(tok)
    flush()
    return '\n'.join(out)


if __name__ == '__main__':
    src = open(sys.argv[1], encoding='latin1').read()
    open(sys.argv[2], 'w', encoding='latin1').write(beautify(src))
    print('wrote', sys.argv[2])
