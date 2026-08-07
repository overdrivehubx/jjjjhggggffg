# Luraph v14.7 deobfuscation toolkit

Working notes and tooling for unwrapping the protected Luau script
(`-- This file was protected using Luraph Obfuscator v14.7`).

Everything here was derived by unwrapping the sample; nothing is guessed.

---

## What the protected file actually is

The 1.2 MB source file is **three** nested layers:

```
layer 0   plain Luau bootstrap (~3.5 KB of real code + 2 huge string literals)
layer 1   Luau source of a register VM  (90 KB)  + 2.29 MB of VM bytecode
layer 2   that bytecode builds *another* VM, which runs the real script
```

### Layer 0 — the bootstrap

`return(function() ... end)()(...)` at the top of the file. Stripped of its two
long-bracket string literals it is only ~3.5 KB. It does three things:

1. **Anti-tamper probe.** Iterates `{63006, {0x1B,0x4C,0x75,0x61,0x50}, tostring(loadstring)}`
   (`\27LuaP` is the Lua 5.1 bytecode signature) through `pcall(loadstring, …)`.
   If a hooked `loadstring` behaves differently than the real one it flips
   `H = 5` to `H = 15`, which silently corrupts the payload offset later.
2. **Payload decode** — `t()` is an ASCII85 variant:
   drop the 4-char `LPH:` / `LPH}` tag, expand `z` → `!!!!!`, then every 5 chars
   become one 32-bit word (base-85, most-significant char first) packed
   **little-endian** via `string.pack("<I4", …)`.
3. **Decompression** — `W()` is a hand-rolled **LZMA decoder** with
   `lc=3, lp=0, pb=0`, no props byte, no size field, 5 header bytes of range-coder
   init and an end-of-stream marker. (Confirmed by the probability-array shapes:
   `o(8,0x300)` literals, `o(12,1)` isMatch, `o(4,64)` posSlot, `e(115)` specPos,
   `e(16)` align, and the `{0,0,0,0,1,2,3,4,5,6,4,5}` literal state table.)

A second tamper check sits between decompression and use:
`pcall(loadstring, setmetatable({}, {__tostring = function() P = nil end}))`.
A `loadstring` hook that stringifies its argument nils the output buffer.

`tools/unpack_stage1.py` reimplements all of this in Python (Python's
`lzma.FORMAT_RAW` accepts the stream as-is), producing:

| file | size | what |
|---|---|---|
| `stage2/stage2_source.lua` | 90 KB | Luau source of the layer-1 VM |
| `stage2/stage2_bytecode.bin.gz` | 2.29 MB raw | the layer-1 VM's program |

```
python3 tools/unpack_stage1.py protected.lua ./out
```

### Layer 1 — the VM

`stage2_source.lua` is one line: `local D=...; return({ …116 functions… }):m()`.
`stage2_source.pretty.lua` is the same thing run through `tools/beautify.py`.

Shape of it:

* Control flow is flattened — every function is a `while true do … end` over a
  numeric state variable, and the state transitions are computed with
  `bit32` arithmetic over a table of magic constants (`o={36671,135463382,…}`),
  so the successor of each block is not statically obvious.
* Library access is indirect and string-obfuscated, e.g.
  `O='re\97dstr\105n\z \103'` → `"readstring"`, so `K[U.O]` is `buffer.readstring`.
* Its program is read out of the `buffer` passed as `...` (`local D=...`).
* Dispatch happens at three sites (`local A=(m[r])`, `local h=(m[y])`,
  `local I=(m[v])`), each a specialised interpreter over parallel operand
  arrays `m` (opcode) and `F, J, P, R, i, j` (operands), with `Q` = the
  environment table and `S` = upvalue cells.

### Layer 2 — the nested VM

The bytecode does **not** decode straight to the user script. Its first ~126
protos build *another* VM environment. Its string table
(`artifacts/vm_strings_runtime.txt`) is unmistakably Luraph runtime, not user code:

```
loadstring  getfenv  setfenv  islclosure  iscclosure  [C]  =[C]
debug getinfo info source short_src currentline linedefined lastlinedefined
what namewhat nparams isvararg  :(%d+)[:\r\n]
Path2D  Path2DControlPoint  SetControlPoints  GetLength
GetPositionOnCurve  GetTangentOnCurve  GetPositionOnCurveArcLength
Random  NextInteger  NextNumber  NextUnitVector  Shuffle
"The debug library is required on Luau platforms. Please open a support ticket."
"Your Lua environment does not support load or loadstring, therefore you are
 unable to use Luraph's 'LPH_NO_UPVALUES' macro."
" --[[%s]] return setfenv(function(...) return %s(...) end,
   setmetatable({ [\"%s\"] = ... }, { __index = getfenv((...)) })) "
```

Two things worth calling out:

* **`Path2D` is used as opaque math.** Luraph creates Roblox `Path2D` instances,
  feeds them `Path2DControlPoint`s built from `UDim2` values, and reads
  `GetPositionOnCurve` / `GetTangentOnCurve` / `GetLength` back. Those are
  engine-side cubic-Bezier evaluations — a cheap way to bind the payload to a
  real Roblox runtime, since reproducing them bit-exactly outside Roblox means
  reimplementing the engine's float math.
* The `debug.*` field names plus the `:(%d+)[:\r\n]` pattern are a
  line-number-from-traceback check — classic Luraph integrity probing.

---

## Emulation harness

Because Luau isn't on this machine, `luau-lang/luau` is built from source
(`cmake --build build --target Luau.Repl.CLI`). The CLI is sandboxed with no
`io`, so `tools/gen_harness.py` inlines the VM source and bytecode as base64
into a single self-contained `.luau` file together with one of the `body_*.luau`
drivers and `tools/roblox_mock.luau`.

```
python3 tools/gen_harness.py body_exp.luau harness.luau   # needs stage2_* next to it
./luau harness.luau
```

`roblox_mock.luau` implements enough Roblox to get the VM running:
`UDim`/`UDim2`/`Vector2`/`Vector3`/`Color3`/`CFrame` with metamethods, a lazy
`Enum`, instances with signals/`GetService`/`WaitForChild`, a cooperative
`task` scheduler that returns real threads and drives `Heartbeat`/`RenderStepped`,
`Random`, and a cubic-Bezier `Path2D`. Every `Instance.new`, property write,
reparent, `GetService` and HTTP call is logged.

Drivers:

| driver | purpose |
|---|---|
| `body_clean.luau` | run with completely untouched standard libraries |
| `body_exp.luau` | dump each executed proto's decoded operand arrays |
| `body_loop.luau` | per-proto program-counter histogram (loop finding) |

### Things that were required to get this far

* The chunk must be loaded as `loadstring(src, "Luraph" .. (" "):rep(2))` —
  the bootstrap's exact chunk name.
* It must run **inside a coroutine**, as Roblox scripts do.
* `coroutine.close` is called once with `nil` and must tolerate it.
* Global lookups must not go through a Lua `__index` *function* — that alone
  cost ~50x. Use `setmetatable(env, {__index = G})` (table form, C fast path)
  or a pre-populated table.

---

## Status

* Layers 0 and 1 are **fully** unwrapped and reproducible from
  `unpack_stage1.py` — the VM source and its 2.29 MB program are in `stage2/`.
* The layer-1 VM runs under the harness and executes 126 layer-2 protos,
  which is Luraph's inner VM setting up its environment.
* Execution then settles into a cycle across protos 122–126 and stays there:
  8.4 **billion** interpreter steps were executed without it finishing.

### Is that a trap or real work?

Real work. Three signals initially pointed at an anti-emulation trap and all
three turned out to be explainable:

| signal | why it is not evidence of a trap |
|---|---|
| RSS byte-for-byte flat for 6 min | the loop mutates preallocated tables; it allocates nothing |
| proto count frozen at 126 | new inner-VM work reuses the same outer closures |
| no `bit32`/`string` calls in the loop | `for k,v in getfenv(0)` enumerates nothing in the sandboxed Luau CLI, so the wrappers meant to detect those calls were never installed — the measurement was void |

The decisive measurement is `artifacts/state_growth.txt`
(`tools/body_state.luau`): fingerprint `(proto, pc, registers[1..16])` at every
dispatch and count distinct states.

```
step= 20M  distinct_states=118923
step= 40M  distinct_states=215707      +96784
step= 60M  distinct_states=312486      +96779
step= 80M  distinct_states=409267      +96781
step=100M  distinct_states=506047      +96780
```

Dead-linear growth at a constant rate — the interpreter never revisits a state,
so it is not looping. It is computing.

Why it is so slow: `artifacts/register_samples.txt` shows proto 124 (67 M of the
first 80 M steps) holding nothing but 1, 2, 4, 8, 16, 32, 64, 128 and small
counters. That is a **bit-by-bit software implementation of the bitwise
primitives** — Luraph's inner VM does not call `bit32`, it walks bits in a loop.
So every inner arithmetic op costs hundreds of outer-VM instructions, which
themselves cost tens of Luau instructions. Three multiplied interpretation
layers put the real script far out of reach of a plain emulation run; no upper
bound on the runtime could be established.

Attacking it properly means devirtualising layer 1 — lifting the dumped operand
arrays (`tools/body_exp.luau` already produces them for all 126 protos) into
native Lua so layer 2 executes at native speed, instead of interpreting it.

### Not recovered

The user script's own source, and with it whatever ForceField-based visuals it
sets up, sits behind the layer-2 VM and was **not** recovered. Nothing about its
behaviour should be inferred from this document: every string recovered so far
(`artifacts/vm_strings_runtime.txt`) belongs to Luraph's own runtime, and the
layer-2 region of the bytecode (offsets ~400 K–2.29 M) contains no plaintext at
all — 1842 printable runs, none of them words.
