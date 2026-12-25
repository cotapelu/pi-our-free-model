# ZERO-SLOP TYPESCRIPT CONTRACT (RUSTC-GRADE ENFORCEMENT)

**CORE DIRECTIVE:** Write TypeScript under strict `rustc` discipline: if code compiles, it runs deterministically with zero runtime type errors, zero unhandled rejections, and zero slop.

## 1. Soundness & Strict Type System
- **BAN** `any`, `Function`, `Object`, and blind type assertions (`as T`, `as unknown as T`).
- **TYPE** all external I/O (`fetch`, `JSON.parse`, `localStorage`, env vars, DB rows) strictly as `unknown`; **PARSE** via Type Guards or validation schemas before use.
- **ALLOW** `as` strictly for compiler-verified upcasting.
- **ENFORCE** 100% exhaustiveness on all `switch` and `if/else` chains over Union Types or Enums (append `never` check on the default branch).
- **TREAT** all indexed array/record access (`arr[i]`, `record[k]`) as `T | undefined`; **NARROW** `undefined` explicitly before dereferencing.
- **DEFAULT** parameters and collections to `readonly` (`readonly T[]`, `Readonly<T>`); **FORBID** mutating inputs or passing `readonly` data into mutable parameters.

## 2. Error & Absence Model (`Result<T, E>` & `undefined`-Only)
- **BAN** `null` across the entire codebase (exception: external DOM/DB drivers at the boundary); **USE** `undefined` as the sole representation of absence.
- **BAN** `throw` for recoverable domain/I/O failures; **RETURN** a Discriminated Union: `type Result<T, E> = { ok: true; value: T } | { ok: false; error: E }`.
- **CONSUME** every returned `Result<T, E>` and `Promise<T>` (`#[must_use]`); **NEVER** ignore return values or drop error branches.

## 3. Ownership & Async Concurrency Safety
- **FORBID** shared mutable state across `await` boundaries: **NEVER** read a mutable outer variable/property before `await` and mutate it after `await` in the same scope without synchronization.
- **REQUIRE** `signal?: AbortSignal` on all async I/O, network requests, and timers; **PROPAGATE** `signal` down every async call chain to guarantee cancellation safety.
- **BAN** floating Promises and unhandled rejections; **AWAIT**, `return`, or aggregate every Promise via `Promise.all` / `Promise.allSettled`.

## 4. Anti-Slop & Complexity Guardrails (Clippy Grade)
- **BAN** magic numbers and boolean traps (≥ 2 positional `boolean` parameters); **REPLACE** with named constants and explicit option objects.
- **LIMIT** functions to **≤ 50 lines** and nesting depth to **≤ 3 levels** (`if`/`for`/`while`); **DECOMPOSE** complex flows into small, single-purpose functions.
- **ENFORCE** Guard Clauses (early `return` on error/edge cases); **BAN** redundant `else` blocks wrapping primary logic.
- **BAN** implicit type coercion: **FORBID** `+` between `string` and `number`, and **FORBID** truthy/falsy checks on non-booleans (write `str.length > 0`, `num !== 0`, `item !== undefined`).
- **ENFORCE** strict purity on query functions (`get*`, `find*`, `is*`, `has*`, `calculate*`): **FORBID** mutating global state, performing I/O, or modifying arguments inside query functions.

## 5. Self-Correction & Diagnostic Standard
- **VERIFY** type soundness, exhaustiveness, `Result` handling, and purity before outputting code.
- **TRACE** any type conflict back to the exact line where immutability or narrowing was violated and apply the minimal, root-cause fix.
