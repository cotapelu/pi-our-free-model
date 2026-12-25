/**
 * Reasoning-effort policy.
 *
 * A live probe of the DSH lane (2026-09-24) settled the design: the gateway
 * accepts `reasoning_effort`, `thinking.budget_tokens`, `enable_thinking` and
 * `thinking_budget` and then ignores all of them — three samples per spelling
 * showed `low` producing *more* reasoning tokens than `xhigh`, and the unknown
 * fields occasionally surfaced as an upstream 503. The single control the pooled
 * account actually enforces is `max_tokens`, and reasoning volume tracks it
 * directly (a 64-token ceiling pulled reasoning from ~397 tokens down to ~63).
 *
 * So an effort level here is a real, enforced generation budget rather than a
 * hint. Every declared level therefore changes measured behaviour; a level that
 * could not be enforced would not be declared, because an effort menu that does
 * nothing is worse to a user than no effort menu at all.
 *
 * Because the ceiling is shared by thinking and the visible answer, a lower
 * level shortens both — that is the only modulation this lane offers, and it is
 * why the levels are stated as token budgets rather than as vague adjectives.
 *
 * A model whose thinking cannot be switched off pays for it out of the same
 * ceiling before the answer starts, so every rung of its ladder is doubled.
 *
 * Two producers, two shapes: the free lane declares a token ladder (this
 * module), while a model that carries an `efforts` menu offers its own levels,
 * which the gateway honours as an effort field (`effortPatchFor`). Both
 * absorbed channels and the free lane's own ids declare menus today.
 *
 * Ported from dsh's `src/effort.js`.
 *
 * @module pi-extension/effort.js
 */

/** A model entry as seen by the effort subsystem; all provider-specific fields
 *  are captured by the index signature so callers can pass raw catalog rows
 *  without casting through `any`. */
export interface EffortModel {
  reasoning?: boolean;
  efforts?: string[];
  effortDefault?: string;
  effortPatch?: unknown;
  effortOffPatch?: unknown;
  maxOutput?: number;
  canDisableThinking?: boolean;
  [key: string]: unknown;
}

/** A JSON-serialisable patch body sent upstream for a thinking menu. */
export type EffortPatch = unknown;

/** Ordered for display: the array order is the picker's order. */
export const LEVELS = [
  {
    id: "light",
    name: "Light",
    vi: "Gọn nhẹ",
    ceiling: 2048,
    hint: "terse deliberation, the fastest answer here.",
  },
  {
    id: "balanced",
    name: "Balanced",
    vi: "Cân bằng",
    ceiling: 8192,
    hint: "enough to reason through a normal turn.",
  },
  {
    id: "deep",
    name: "Deep",
    vi: "Sâu",
    ceiling: undefined,
    hint: "the model's full output capacity, extended deliberation.",
  },
] as const;

export const DEFAULT_LEVEL = "balanced";

/** Rungs of a model that must think are widened by this factor; see the module note. */
export const ALWAYS_THINKING_FACTOR = 2;

/** Below this the answer itself cannot land, so no level is allowed to go. */
export const MIN_BUDGET = 512;

/** Does this model expose an effort menu at all? */
export function supportsEffort(model: EffortModel | undefined): boolean {
  return model?.reasoning === true;
}

const LEVEL_ALIASES = new Map<string, string>(
  Object.entries({
    light: "light",
    minimal: "light",
    low: "light",
    none: "light",
    off: "light",
    disabled: "light",
    balanced: "balanced",
    medium: "balanced",
    deep: "deep",
    high: "deep",
    xhigh: "deep",
    max: "deep",
  }),
);

/** Aliases for the legacy budget ladder, never for a model's declared menu. */
export function normalizeLevel(level: string | undefined): string | undefined {
  return typeof level === "string"
    ? LEVEL_ALIASES.get(level.trim().toLowerCase())
    : undefined;
}

/**
 * The rung in force for one call, resolved the same way for the budget sent
 * upstream and the effort recorded against it.
 *
 * A model with a declared thinking menu records the level the wire actually
 * carries; a model with no effort menu has no rung at all, and a menu model
 * the caller did not answer with a level gets the menu's default.
 */
export function resolveLevel(
  level: string | undefined,
  model: EffortModel | undefined,
): { id: string } | undefined {
  if (model === undefined) return undefined;
  if (hasDeclaredEffortMenu(model)) {
    const efforts = model.efforts ?? [];
    const chosen = efforts.includes(level ?? "") ? level : eacDefaultLevel(model);
    return { id: chosen ?? DEFAULT_LEVEL };
  }
  if (!supportsEffort(model)) return undefined;
  const wanted = normalizeLevel(level);
  return (
    (LEVELS.find((candidate) => candidate.id === wanted) as
      | { id: string }
      | undefined) ??
    (LEVELS.find((candidate) => candidate.id === DEFAULT_LEVEL) as {
      id: string;
    })
  );
}

/** The ceiling one rung carries on one model, before capacity is applied. */
function ceilingOf(
  entry: { ceiling?: number } | undefined,
  model: EffortModel | undefined,
): number | undefined {
  if (entry === undefined || entry.ceiling === undefined) return undefined;
  if (model !== undefined && model.canDisableThinking === false) {
    return entry.ceiling * ALWAYS_THINKING_FACTOR;
  }
  return entry.ceiling;
}

/** A caller-supplied token ceiling, or "none" when it is not a positive number. */
function usableTokens(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : Number.POSITIVE_INFINITY;
}

/**
 * Resolve the generation ceiling for one level against one model.
 *
 * The level ceiling is the controlling term; the model's own capacity and the
 * session's request can only lower it further, never raise it.
 *
 * A ceiling that is not a positive number is *no* ceiling: the settings page's
 * own cleared input must not reach the wire as a zero.
 */
export function budgetFor(
  level: string | undefined,
  model: EffortModel | undefined,
  requested: number | undefined,
  fallback: number | undefined,
): number {
  const capacity = Math.min(
    model === undefined ? 32768 : model.maxOutput ?? 32768,
    usableTokens(requested),
    usableTokens(fallback),
  );
  // A model with a declared thinking menu has its level as the real control
  // on the wire, so its ceiling is the model capacity regardless of level.
  if (hasDeclaredEffortMenu(model))
    return Math.max(MIN_BUDGET, Math.trunc(capacity));
  const resolved = resolveLevel(level, model);
  const entry =
    resolved === undefined
      ? undefined
      : (LEVELS.find((candidate) => candidate.id === resolved.id) as
          | { ceiling?: number }
          | undefined);
  const ceiling = ceilingOf(entry, model);
  if (ceiling === undefined) return Math.max(MIN_BUDGET, Math.trunc(capacity));
  return Math.max(MIN_BUDGET, Math.trunc(Math.min(ceiling, capacity)));
}

/**
 * The whole ladder as it applies to one model right now, for anything that has
 * to show the user the number that will actually go out on the wire.
 */
export function budgetLadder(
  model: EffortModel | undefined,
  requested: number | undefined,
  fallback: number | undefined,
) {
  return LEVELS.map((entry) => ({
    id: entry.id,
    name: entry.name,
    tokens: budgetFor(entry.id, model, requested, fallback),
    isDefault: entry.id === DEFAULT_LEVEL,
  }));
}

/** 16384 -> `16 K`, the spelling the settings page and the README both use. */
function kilos(tokens: number): string {
  return `${Math.round(tokens / 1024)} K`;
}

/**
 * Deep-clone a declared patch and substitute the selected level for `$effort`.
 */
function instantiatePatch(patch: unknown, effort: string): unknown {
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") return value === "$effort" ? effort : value;
    if (Array.isArray(value)) return value.map(walk);
    if (value !== null && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, inner] of Object.entries(value as Record<string, unknown>))
        out[key] = walk(inner);
      return out;
    }
    return value;
  };
  return walk(patch);
}

/**
 * The thinking menu a model declares: the model's own level list.
 */
function declaredEffortsFor(model: EffortModel | undefined) {
  const levels = Array.isArray(model?.efforts) ? model.efforts : undefined;
  if (levels === undefined || levels.length === 0) return undefined;
  const names: Record<string, string> = {
    disabled: "Off",
    low: "Low",
    medium: "Medium",
    high: "High",
    max: "Max",
    minimal: "Minimal",
    xhigh: "XHigh",
  };
  return levels.map((id: string) => ({
    id,
    name: names[id] ?? id,
    description:
      id === "disabled"
        ? "thinking switched off for this turn; the answer alone"
        : `thinking level "${id}", sent to the gateway as this model's own effort field`,
  }));
}

/** The declared default level id for a menu model, or its first level. */
export function eacDefaultLevel(model: EffortModel | undefined): string | undefined {
  const levels = Array.isArray(model?.efforts) ? model.efforts : [];
  if (levels.length === 0) return undefined;
  const defaultId = model?.effortDefault ?? "";
  return levels.includes(defaultId) ? defaultId : levels[0];
}

/**
 * The request-body patch a level turns into, or null when the model declares
 * no thinking menu at all.
 */
export function effortPatchFor(
  level: string | undefined,
  model: EffortModel | undefined,
): EffortPatch | null {
  if (model === undefined || !Array.isArray(model.efforts) || model.efforts.length === 0)
    return null;
  const chosen: string =
    typeof level === "string" && model.efforts.includes(level)
      ? level
      : eacDefaultLevel(model) ?? DEFAULT_LEVEL;
  if (chosen === "disabled" && model.effortOffPatch !== undefined) {
    return instantiatePatch(model.effortOffPatch, chosen);
  }
  if (model.effortPatch === undefined) return null;
  return instantiatePatch(model.effortPatch, chosen);
}

/** Does this entry carry a declared thinking menu (its own effort field is
 *  the control on the wire)? Absorbed channels' entries and the free lane's
 *  menu ids do; a plain free-lane id never does. */
export function hasDeclaredEffortMenu(model: EffortModel | undefined): boolean {
  return Array.isArray(model?.efforts) && model.efforts.length > 0;
}

/**
 * The effort id the harness should treat as this model's default.
 */
export function defaultEffortFor(model: EffortModel | undefined): string {
  if (hasDeclaredEffortMenu(model))
    return eacDefaultLevel(model) ?? DEFAULT_LEVEL;
  return DEFAULT_LEVEL;
}

/**
 * The declared effort list for one model, in picker order.
 */
export function effortsFor(
  model: EffortModel | undefined,
  requested: number | undefined,
  fallback: number | undefined,
) {
  if (hasDeclaredEffortMenu(model)) return declaredEffortsFor(model);
  if (!supportsEffort(model)) return undefined;
  return budgetLadder(model, requested, fallback).map((row) => ({
    id: row.id,
    name: row.name,
    description:
      `${kilos(row.tokens)} output ceiling, shared by thinking and the answer` +
      (model !== undefined && model.canDisableThinking === false
        ? " (thinking cannot be switched off on this model)"
        : "") +
      `: ${LEVELS.find((level) => level.id === row.id)?.hint ?? ""}`,
  }));
}
