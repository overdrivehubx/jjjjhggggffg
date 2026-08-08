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

**It is a trap.** An earlier revision of this file concluded the opposite from
distinct-state growth; that measurement was taken at the *wrong layer* and the
conclusion was wrong. Details below, then the correction.

Three signals initially pointed at a trap and all three are individually
explainable:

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

Dead-linear growth — but that is a measurement of the **outer** VM's state,
which includes free-running loop counters. Counters alone make every state
unique whether or not anything is progressing, so this proves nothing.

**The correct measurement is one layer down.** Layer 2's interpreter fetches its
current instruction word through two 0-argument protos. Recording what those
return (`tools/body_lift.luau`) settles it:

```
24,000,000 fetches -> 2 distinct instruction words
```

Layer 2 re-executes a single instruction forever: its program counter never
advances. That is a jump-to-self, i.e. Luraph's anti-tamper trap firing after a
failed environment check.

### Why it is so slow, and how that was fixed

`artifacts/register_samples.txt` shows the hot proto holding nothing but
1, 2, 4, 8, 16, 32, 64, 128 and small counters: Luraph's inner VM implements its
**bitwise primitives bit-by-bit in bytecode** rather than calling `bit32`, so
each one costs hundreds of outer-VM instructions.

`tools/body_lift.luau` lifts them back out. It wraps every proto (via the
`return e` site in `YD`), watches its `(args -> result)` behaviour against a
table of native candidates, and once exactly one candidate survives a
4000-call learning window it swaps in the native version behind a type guard,
with a differential re-check on ~1 call in 65536. Two protos are identified
automatically and confirmed with no divergence:

```
proto (len 113) -> bit32.bxor        (4000 confirmed samples)
proto (len  81) -> 1-based bitfield  (3840 confirmed)  [over arshift/rshift/lshift, each 1280]
```

The bitfield candidate wins on the "confirmed on the most calls" rule: the shift
candidates only ever saw the 2-argument subset, so bitfield explains a strict
superset of the observed behaviour.

Throughput, measured in layer-2 instructions per second:

| | rate |
|---|---|
| baseline | 33,000/s |
| bxor + bitfield lifted | 168,000/s (**5.1x**) |

(`--codegen` made no difference. Inlining the type guards, which the profiler
blamed for ~28% of runtime, bought only a further 7%.)

## The environment check that fires the trap

With the VM running fast enough to iterate, the checks became findable. Layer 2
resolves its globals by FNV-hashing their names, and the trap fires immediately
after it finishes walking the `utf8` table.

**The blocker is `utf8.nfcnormalize` / `utf8.nfdnormalize`.** Those are Roblox
extensions; the stock Luau CLI's `utf8` has only `offset`, `codes`, `codepoint`,
`charpattern`, `len` and `char`. Luraph's own constant pool carries the test
vectors it normalises — two Hangul strings, one in NFD (decomposed jamo) and one
in NFC (precomposed, plus a `Ḅ` whose decomposition is `B` + combining dot
below). Hangul is exactly where NFC and NFD differ visibly, which is why it was
chosen.

`tools/gen_utf8norm.py` emits a real implementation (`tools/utf8norm.luau`):
Hangul composition/decomposition algorithmically, everything else from generated
canonical decomposition, combining-class and primary-composite tables (707 / 1493
/ 928 entries, BMP). It reproduces Luraph's own vectors exactly in both
directions.

With normalisation in place the layer-2 VM stops trapping and starts running the
real program.

## The engine fingerprint behind it

What it runs first is a multi-stage Roblox fingerprint. Each probe reduces an
engine-computed number to `floor(value * 100)` and looks it up in a **three-wide
tolerance window** baked into Luraph's bytecode — the window exists so the check
survives small float differences across platforms. All 44 observed windows are in
`artifacts/fingerprint_windows.txt`.

**Stage 1 — Path2D.** It builds a `ScreenGui` > `Frame` (sized `UDim2.new(0,268,0,150)`,
so the geometry is viewport-independent) > `Path2D`, feeds it three
`Path2DControlPoint`s, and samples:

| probe | window | meaning |
|---|---|---|
| `GetLength()` | {8244, 8245, 8246} | real engine length ≈ **82.45px** |
| `GetPositionOnCurve(11/15).X.Scale` | {10, 11, 12} | |
| `GetPositionOnCurve(11/15).Y.Scale` | {3, 4, 5} | |
| `GetPositionOnCurve(3/15).X.Scale` | {7, 8, 9} | |
| `GetPositionOnCurve(3/15).Y.Scale` | {17, 18, 19} | |
| `GetTangentOnCurve(7/15).X` | {-35, -34, -33} | |

A straight cubic-Bezier integration of those control points gives 80.62, not
82.45, so the engine's curve handling differs from the obvious reading. The
tangent probe also proves `GetTangentOnCurve` returns something supporting
`* 100` and `// 1` — a `Vector2`, not a `UDim2`.

Fitting a segment-weighting parameter makes the first six windows pass
simultaneously (a real constraint — six independent windows, one parameter), but
the seventh breaks the model: the checked component would have to be ≈ -0.34
while the x-derivative is positive everywhere on this path. **The fit is
therefore not the engine's actual semantics**, and further fitting would just be
manufacturing numbers until a gate opens.

**Stage 2 — layout.** It then builds a randomised tree of `Frame`, `TextLabel`,
`TextButton`, `UIPadding`, `UIScale` and `UISizeConstraint` with arbitrary
`Rotation`, `AnchorPoint` and `LayoutOrder`, reads back the engine-computed
`AbsolutePosition` / `AbsoluteSize`, and runs 36 more windowed checks on those.
Passing these honestly means reimplementing Roblox's 2D layout engine.

### Gate bypass

Since the windows are Luraph's own constants, `tools/body_unlock.luau` satisfies
the comparison instead of faking the engine: when a probe misses its window, it
substitutes the window's middle entry. Choosing the first, middle or last entry
gives byte-identical execution (all three freeze at exactly call 5896), so the
matched index is not key material — these are pure gates.

**The bypass is not an approximation.** Dumping the window tables' *values*
rather than just their keys (`artifacts/window_values.txt`) shows every one of
the 61 windows maps all three keys to `true`:

```
###WIN #1 keys {8244,8245,8246} values {true | true | true}
###WIN #2 keys {10,11,12}       values {true | true | true}
```

So the lookup is pure set membership: the probe values gate execution and carry
no key material, and substituting an in-window value is equivalent to having
measured correctly. Choosing the first, middle or last key gives byte-identical
execution, which agrees.

With all gates satisfied the script gets substantially further: it completes the
fingerprint, tears the probe GUI down, resolves the whole `math` library (all 44
names it asks for exist in current Luau, including `isnan`, `sqrt2`, `phi`,
`tau`, `map`, `lerp`) and then `debug.info` / `debug.traceback`. Then it hands
control to an interpreter that immediately spins on one instruction again.

### What was ruled out at that point

* **Self-integrity probing.** `debug.info` is wrapped and logged in
  `tools/body_unlock.luau`; across a full run it is **never called**. Luraph does
  not inspect its own closures at runtime here, so wrapping every proto for
  instrumentation is not what trips it.
* **Missing library names.** Every name Luraph resolves — `utf8`, `math`,
  `debug` — resolves to a real function; the resolution loop (FNV-1a, basis
  `0x811C9DC5`, hashed per character) completes for all of them.
* **A second gate shape.** All 61 comparisons in a full run have the identical
  three-key shape; there is no other window-like check to miss.
* **Scheduling.** The script calls `task.spawn` twice and `task.delay(20, ...)`.
  Two real bugs in the mock's scheduler were fixed as a result: deferred work
  was never drained unless something called `wait()` (nothing does — the spin
  loop makes no library calls at all), and `task.spawn` resumed a thread once
  and then dropped it, stranding it if it yielded. `RBX._pump()` now advances
  the scheduler from the harness and resumes tracked threads; one spawned
  thread does yield and is now resumed. Neither changes the outcome.

### The trap, characterised

The loop is **exactly periodic with a period of 134 calls**
(`artifacts/trap_cycle.txt`): 40,000 consecutive calls were captured and the
sequence repeats without deviation. Over 45 million calls the number of distinct
argument tuples across all protos stays pinned at **2499** — a closed, finite
state machine that consults nothing outside itself. An obfuscated
`while true do end`.

Its body only ever decodes one constant word (`0x60003028` into fields
`12328 / 1536 / 0`) and xors constants (`32^64`, `32^32`, `32^16`, `32^8`).
A Lua traceback taken from inside it lands under `HC` → `m`, about eleven frames
deep — so this is the layer-1 program itself, not a side thread.

### Where the payload actually is

Instrumenting every `buffer` read (`tools/body_cov2.luau`) settles the shape of
the problem:

* The container is **one contiguous byte stream with zero gaps**, consumed
  strictly in order.
* Exactly **223,727 of 2,291,341 bytes are ever read**. The remaining
  **2.07 MB — 90% — is never touched, in any configuration.**
* So the trap fires *before* the payload is deserialised at all. Nothing is
  being mis-decrypted; it is simply never read.

### Luraph's own answer key is in the file, in plaintext

The last 244 bytes of the parsed region are the fingerprint's ground truth:
**61 little-endian int32 at offsets 223,483..223,723**, one per probe, each the
centre `E` of the window `{E-1, E, E+1}` the VM builds at check time
(`artifacts/expected_probe_values.txt`). The first entry is `8245`, i.e.
`Path2D:GetLength() == 82.45` on a real Roblox client — which is exactly the
value fitted earlier from the window alone.

The reader consumes this table **lazily, one entry per probe**, which is why the
read extent is a progress meter: a failing run stops at 223,503 (six probes in,
at the tangent check), a fully bypassed run consumes all 61 and stops at 223,723.

### Raw measurements do not matter

With the bypass in place, setting `Path2D:GetLength()` to a deliberately wrong
`1.0` instead of `82.45` produces **byte-identical execution** — same 216,383
reads, same final offset, same last-read call index. Only the gate result is
consumed downstream.

That retires the biggest remaining work item: reimplementing Roblox's `Path2D`
numerics and 2D layout engine would gain nothing. The answer key is useful as a
validation oracle if anyone wants to do it anyway, but it is not on the path.

### The payload's constants are encrypted; the VM's are not

String constants in the container are framed `0x29 <len:u8> <bytes>`. Validated
against the 495 strings actually read in the head, a naive scan for that framing
gets **99.6% recall at 88.4% precision**. Running the same scan over the 2.07 MB
payload region yields **3 junk hits out of 7,296 candidates** — no plaintext at
all, against 495 in the head. The region is not high-entropy either (5.78 bits,
gzip 0.48, versus 5.63 / 0.55 for the head), so it is structured data with
encrypted constants: Luraph leaves its own runtime strings readable and encrypts
the user script's.

### Everything ruled out

| hypothesis | test | result |
|---|---|---|
| a gate still failing | dump all 61 comparisons | all pass; all windows map every key to `true` |
| self-integrity via `debug.info` | wrap and log it | never called, not once |
| missing library names | log every resolution | all resolve, `utf8` / `math` / `debug` |
| another gate shape | classify every comparison | all 61 share one shape |
| executor vs vanilla Roblox | run with and without `getgenv` / `identifyexecutor` / `islclosure` / `hookfunction` / … | identical, 2499 either way |
| busy-wait on a clock | log `tick`, `time`, `elapsedTime`, `os.clock`, `os.time` | never called |
| wrapper detectable by source name | compile the wrappers via `loadstring(…, "Luraph  ")` so their frames report `[string "Luraph  "]:1`, matching Luraph's own — this matters because Luraph carries `":(%d+)[:\r\n]"`, i.e. it reads line numbers out of error messages | no change |
| producer/consumer deadlock | tag every call by coroutine | the three spawned threads make 4, 1 and 1 calls total, then never run again |
| payload fetched at runtime | log `GetService` and all HTTP | `GetService` is never called; no HTTP at all |

The decisive structural fact: the entry into the trap —
`p338() → p312(state) → p297(state)` — is **byte-identical whether the gates
pass or fail**. So the trap is not a branch taken on a failed check. Layer 1
finishes its setup and enters this interpreter normally; the interpreter's
*program* is what is wrong, and it is constant rather than decrypted.

## Status

* Layers 0 and 1: **solved**, reproducible from `unpack_stage1.py`.
* Layer 2 runs, at 5.1x, past its first real blocker (`utf8` normalisation —
  fixed properly, not bypassed).
* Its engine fingerprint is fully mapped, all 61 gates are satisfied, and the
  gates are proven to be pure membership tests carrying no key material.
* Self-integrity probing, missing library names, other gate shapes and
  scheduling have each been ruled out by direct measurement.
* It still traps afterwards, on the same instruction word as before any fix.

### Not recovered

The user script's own source, and with it whatever ForceField-based visuals it
sets up, was **not** recovered. Nothing about its behaviour should be inferred
from this document — every `Instance.new` observed so far belongs to Luraph's
fingerprint probes, not to the payload, and the layer-2 region of the bytecode
(offsets ~400 K–2.29 M) contains no plaintext at all: 1842 printable runs, none
of them words.

## Devirtualisation: the disassembler

`tools/patch_dispatch.py` splices `_T(m, pc, regs, F, J, P, R, i, j, S, Q)` into
all three dispatch sites, so the harness sees the whole decoded proto once per
executed instruction. `tools/body_disasm.luau` dumps every proto's operand
arrays; `tools/body_regtrace.luau` snapshots the register file at each
instruction, which makes opcode semantics recoverable as the delta between
consecutive snapshots — no need to untangle the dispatch tree by hand.

`artifacts/opcodes.md` is what that yields so far, each entry backed by an
observed register write: `201` load-constant, `94` get-global, `186` get-field,
`206`/`35` closure, `112` call, `105` call-with-loaded-args, `148`/`248` opaque
predicates. `artifacts/disasm_trap_protos.txt` is the disassembly of the protos
around the trap and `artifacts/trace_into_trap.txt` the instruction trace with
registers.

Two structural facts come out of it:

* **Control flow is flattened through a state variable.** Opcode `224` is the
  jump, but its target is not its operand: pc=8 with `F=30` goes to 31 while
  pc=14 with the same `F=71` goes to 72 and pc=31 with `F=71` goes to 9. The
  successor is computed by a `78 → 26 → 47` arithmetic chain from constants, so
  recovering the CFG statically means evaluating that arithmetic per block.
* **The trap is reached unconditionally from its immediate caller.** The chain is
  `p235 → p236 → p237 → p238`; in `p237`, pc=27 builds the closure and pc=28
  calls it with no branch in between. So the decision lives further up, in the
  state arithmetic of `p235` or above — which is exactly the part that needs the
  CFG recovery above.

This is the foundation for finishing the job, and it works; it is not the
finished job. Completing it means deriving the full opcode table (~250 opcodes
across three dispatch variants) and evaluating the flattening arithmetic well
enough to reconstruct control flow across ~360 protos.

Reimplementing Roblox's 2D layout and `Path2D` numerics is no longer the
blocker: those feed gates that are already satisfiable, and the values are
provably not key material. The remaining work is to find what produces the
inner interpreter's instruction stream and why it comes out constant — which
most likely means devirtualising layer 1 (lifting the dumped operand arrays,
already produced for every proto by `tools/body_exp.luau`, into native Lua) so
that stage can be read statically instead of probed at runtime.
