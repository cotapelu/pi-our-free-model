/**
 * Discriminated union for recoverable domain/I/O failures.
 *
 * Use `Result<T, E>` instead of `throw` for recoverable errors, and `undefined`
 * (never `null`) for absence. Every `Result` return must be consumed — never
 * ignored. This is the project's `#[must_use]` boundary.
 *
 * @module pi-extension/core/result.ts
 */

export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

/** Narrow a Result to its success branch; throws only on programming bug (unreachable if consumed). */
export function unwrap<T, E>(result: Result<T, E>): T {
  if (result.ok) return result.value;
  throw new Error(`Unexpected error result: ${String(result.error)}`);
}

/** Map the success value of a Result, leaving errors untouched. */
export function map<T, U, E>(
  result: Result<T, E>,
  f: (value: T) => U,
): Result<U, E> {
  return result.ok ? ok(f(result.value)) : err(result.error);
}

/** Chain a fallible operation on the success branch. */
export function andThen<T, U, E>(
  result: Result<T, E>,
  f: (value: T) => Result<U, E>,
): Result<U, E> {
  return result.ok ? f(result.value) : err(result.error);
}
