# Layer-1 opcode semantics recovered so far

Derived empirically, not by reading the dispatch tree: `tools/body_regtrace.luau`
snapshots the register file at every instruction, so each opcode's effect is the
delta between consecutive snapshots. Every entry below is backed by an observed
write in `trace_into_trap.txt`, cross-referenced with the operand arrays in
`disasm_trap_protos.txt`.

Operand columns are the parallel arrays `F, J, P, R, i, j` indexed by pc.

| op  | meaning | evidence |
|-----|---------|----------|
| 201 | `R[F] = J` (load constant) | p237 pc=75 `F=5 J=" "` → R5 becomes `" "`; pc=76 `F=6 J=8` → R6 becomes `8` |
| 94  | `R[P] = _ENV[J]` (get global) | p237 pc=3 `J="string" P=1` → R1 becomes the string table |
| 186 | `R[P] = R[F][J]` (get field) | p237 pc=4 `F=1 J="byte" P=1` → R1 becomes a function |
| 206 | `R[F] = closure(R)` | p237 pc=27 `F=10 R=9` → R10 becomes a function |
| 35  | `R[F] = closure(J)` (J is an upvalue table) | p237 pc=57..60 `F=6..9` → R6..R9 become functions |
| 112 | `call R[P]` | p237 pc=28 `P=10`, control transfers into the next proto |
| 105 | call with the registers loaded just before it | p237 pc=75-77 loads `" "`, `8`, then pc=77 leaves R4 = an 8-char string, i.e. `string.rep(" ", 8)` |
| 224 | jump; **target is not `F`** | p237 pc=8 `F=30`→31 and pc=31 `F=71`→9, but pc=14 `F=71`→72: same operand, different successors, so the target comes from VM state, not the operand |
| 148 / 248 | opaque-predicate machinery | always appear in runs with large unrelated operands and never change a register |
| 78 → 26 → 47 | three-step arithmetic that produces a small integer | p237 pc=43-45: R19 goes 25 → 3346 → 35; p235 pc=41-43: R13 goes 385875968 → 11519 → 11 |

## Control flow

`224` is the flattening jump: control is a state variable, so the successor of a
block is computed rather than encoded in the operand. That is what makes static
recovery hard — `78/26/47` compute the next state from constants, and the
opaque predicates (`148`, `248`) pad the blocks.

## The path into the trap

`p235 → p236 → p237 → p238`, and `p237` reaches its call site unconditionally:
pc=27 builds the closure (`206`), pc=28 calls it (`112`). No branch in `p237`
selects it, so the decision is taken further up, in the state arithmetic of
`p235` or its callers.
