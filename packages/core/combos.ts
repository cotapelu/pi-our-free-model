/**
 * Combos: one model name that is really an ordered chain.
 *
 * A combo turns a quota wall, a region refusal, an expired credential or a 5xx
 * from one upstream into a retry the user never sees: the chain is walked in
 * order, and the first candidate that produces output wins.
 *
 * Two strategies:
 * - `fallback` — always start at the head of the list.
 * - `round-robin` — start at the next candidate each turn (sticky for
 *   `stickyLimit` consecutive turns).
 *
 * Capacities are the *intersection*, not the union.
 *
 * Ported from dsh's `src/combos.js`.
 *
 * @module pi-extension/combos.js
 */

import crypto from "node:crypto";

export const COMBO_CHANNEL = "combo";
export const COMBO_PREFIX = "combo:";
export const COMBO_STRATEGIES = [
  "fallback",
  "round-robin",
  "smart",
  "usage",
  "pace",
] as const;

export type ComboStrategy = (typeof COMBO_STRATEGIES)[number];

/** Rotation cursors, keyed by combo id. In-memory on purpose. */
const rotation = new Map<string, { index: number; used: number }>();

/** A raw combo entry from settings, before validation. */
export interface RawComboEntry {
  id?: string;
  name?: string;
  models?: unknown[];
  strategy?: string;
  stickyLimit?: unknown;
  enabled?: boolean;
  [key: string]: unknown;
}

/** A validated combo definition. */
export interface ComboDefinition {
  id: string;
  name: string;
  models: string[];
  strategy: ComboStrategy;
  stickyLimit: number;
  enabled: boolean;
}

/** A catalog row (model or combo entry). */
export interface CatalogRow {
  id: string;
  name?: string;
  channel?: string;
  vision?: boolean;
  reasoning?: boolean;
  contextWindow?: number;
  maxOutput?: number;
  canDisableThinking?: boolean;
  lanes?: string[];
  combo?: string[];
  strategy?: ComboStrategy;
  stickyLimit?: number;
  [key: string]: unknown;
}

/** A quota window for one upstream. */
interface QuotaWindow {
  kind?: string;
  windowSeconds?: number;
  remainingPercent?: number;
  resetsAt?: string;
  [key: string]: unknown;
}

/** A quota record for one model id. */
interface QuotaRecord {
  status?: string;
  checkedAt?: string;
  windows?: QuotaWindow[];
  [key: string]: unknown;
}

/** Options for resolving a combo chain. */
export interface ComboChainOptions {
  path?: Set<string>;
  now?: number;
  quota?: Map<string, QuotaRecord>;
  usage?: Map<string, number>;
  peek?: boolean;
}

/** `My Fast Chain` -> `combo:my-fast-chain`. */
export function comboId(name: string | undefined): string {
  const normalized = String(name ?? "")
    .trim()
    .toLowerCase();
  if (normalized === "") return "";
  const slug = normalized
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const identity =
    slug && !/[^\x20-\x7e]/.test(normalized)
      ? slug
      : `${slug || "u"}-${createHash(normalized).slice(0, 16)}`;
  return `${COMBO_PREFIX}${identity}`;
}

function createHash(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function isComboEntry(row: CatalogRow): boolean {
  return row.channel === COMBO_CHANNEL && Array.isArray(row.combo);
}

/**
 * Coerce the stored settings value into a list of well-formed combos.
 */
export function normalizeCombos(raw: unknown): ComboDefinition[] {
  const rows = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: ComboDefinition[] = [];
  for (const row of rows) {
    if (row === null || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const id =
      typeof r.id === "string" && r.id.startsWith(COMBO_PREFIX)
        ? r.id
        : comboId(String(r.name ?? r.id ?? ""));
    if (id === "" || seen.has(id)) continue;
    const models = [
      ...new Set(
        (Array.isArray(r.models) ? r.models : [])
          .map((value: unknown) => String(value ?? "").trim())
          .filter((value: string) => value !== "" && value !== id),
      ),
    ];
    if (models.length === 0) continue;
    const strategyRaw = r.strategy;
    const strategy: ComboStrategy = typeof strategyRaw === "string" &&
      COMBO_STRATEGIES.includes(strategyRaw as ComboStrategy)
      ? (strategyRaw as ComboStrategy)
      : "fallback";
    const stickyLimitRaw = r.stickyLimit;
    const stickyLimit =
      typeof stickyLimitRaw === "number" &&
      Number.isFinite(stickyLimitRaw) &&
      stickyLimitRaw > 0
        ? Math.trunc(stickyLimitRaw)
        : 1;
    const enabled = r.enabled !== false;
    seen.add(id);
    out.push({
      id,
      name: String(r.name ?? "").trim() || id.slice(COMBO_PREFIX.length),
      models,
      strategy,
      stickyLimit,
      enabled,
    });
  }
  return out;
}

function n(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : undefined;
}

/**
 * Build the virtual catalog rows for every enabled combo.
 */
export function buildComboCatalog(
  combos: ComboDefinition[],
  catalog: CatalogRow[],
): CatalogRow[] {
  const byId = new Map<string, CatalogRow>();
  for (const entry of catalog) {
    if (!isComboEntry(entry)) byId.set(entry.id, entry);
  }
  const definitions = new Map(combos.map((combo) => [combo.id, combo]));
  const visits = new Map<string, number>();
  const invalid = new Set<string>();
  const cycle = (id: string): boolean => {
    if (visits.get(id) === 1) return true;
    if (visits.get(id) === 2) return invalid.has(id);
    const row = definitions.get(id);
    if (!row || row.enabled === false) return false;
    visits.set(id, 1);
    const bad = row.models
      .filter((model: string) => definitions.has(model))
      .some((model: string) => cycle(model));
    visits.set(id, 2);
    if (bad) invalid.add(id);
    return bad;
  };
  for (const combo of combos) cycle(combo.id);
  const built = new Map<string, CatalogRow>();
  const resolve = (
    combo: ComboDefinition,
    path: Set<string> = new Set(),
  ): CatalogRow | null => {
    if (built.has(combo.id)) return built.get(combo.id)!;
    if (
      combo.enabled === false ||
      invalid.has(combo.id) ||
      path.has(combo.id)
    )
      return null;
    const branch = new Set([...path, combo.id]);
    let cycleFound = false;
    const members: CatalogRow[] = combo.models
      .map((id: string) => {
        if (byId.has(id)) return byId.get(id)!;
        const nested = definitions.get(id);
        if (!nested) return null;
        if (branch.has(id)) {
          cycleFound = true;
          return null;
        }
        const child = resolve(nested, branch);
        if (
          child === null &&
          nested.enabled !== false &&
          nested.models.some((model: string) => branch.has(model))
        )
          cycleFound = true;
        return child;
      })
      .filter((row): row is CatalogRow => row !== null);
    if (cycleFound || members.length === 0) return null;
    const entry: CatalogRow = {
      id: combo.id,
      name: combo.name,
      channel: COMBO_CHANNEL,
      combo: members.map((member) => member.id),
      strategy: combo.strategy,
      stickyLimit: combo.stickyLimit,
      vision: members.every((member) => member.vision === true),
      reasoning: members.some((member) => member.reasoning === true),
      contextWindow: Math.min(
        ...members.map((member) => n(member.contextWindow) ?? 131072),
      ),
      maxOutput: Math.min(
        ...members.map((member) => n(member.maxOutput) ?? 32768),
      ),
      canDisableThinking: members.every(
        (member) => member.canDisableThinking !== false,
      ),
      regionSensitive: false,
      wire: "chat",
      lanes: [
        ...new Set(
          members.flatMap(
            (member) => member.lanes ?? [member.channel ?? "free"],
          ),
        ),
      ],
    };
    built.set(combo.id, entry);
    return entry;
  };
  const out: CatalogRow[] = [];
  for (const combo of combos) {
    const entry = resolve(combo);
    if (entry) out.push(entry);
  }
  return out;
}

/**
 * Resolve a combo row into the ordered candidate entries for one turn.
 */
export function comboChain(
  entry: CatalogRow | undefined,
  catalog: CatalogRow[],
  options: ComboChainOptions = {},
): CatalogRow[] {
  const e = entry;
  if (e === undefined) return [];
  const ids = Array.isArray(e.combo) ? e.combo : [];
  const byId = new Map<string, CatalogRow>();
  for (const row of catalog) byId.set(row.id, row);
  const path = new Set(options.path ?? []);
  if (path.has(e.id)) return [];
  path.add(e.id);
  const dedup = new Set<string>();
  const members = ids
    .flatMap((id: string) => {
      const row = byId.get(id);
      return row
        ? isComboEntry(row)
          ? comboChain(row, catalog, { ...options, path })
          : [row]
        : [];
    })
    .filter((row: CatalogRow) => {
      if (dedup.has(row.id)) return false;
      dedup.add(row.id);
      return true;
    });
  if (members.length <= 1) return members;
  if (["smart", "usage", "pace"].includes(e.strategy ?? "fallback")) {
    const nowVal =
      typeof options.now === "number" ? options.now : Date.now();
    const readings = (row: CatalogRow) => {
      const quota = options.quota?.get(row.id);
      const checked = Date.parse(quota?.checkedAt ?? "");
      if (
        !quota ||
        !["ok", "available"].includes(quota.status ?? "") ||
        !Number.isFinite(checked) ||
        nowVal - checked > 15 * 60_000 ||
        checked > nowVal + 60_000
      )
        return [];
      return (quota.windows ?? []).filter((window: QuotaWindow) => {
        const reset = Date.parse(window.resetsAt ?? "");
        return (
          typeof window.remainingPercent === "number" &&
          window.remainingPercent >= 0 &&
          window.remainingPercent <= 100 &&
          (!Number.isFinite(reset) || reset > nowVal)
        );
      });
    };
    const score = (row: CatalogRow, index: number) => {
      const windows = readings(row);
      const exhausted = windows.some(
        (window) => (window.remainingPercent ?? 0) <= 0,
      );
      const resets = windows
        .filter((window) => (window.remainingPercent ?? 0) > 0)
        .map((window) => Date.parse(window.resetsAt ?? ""))
        .filter(Number.isFinite);
      const reset = resets.length > 0 ? Math.min(...resets) : NaN;
      const weekly = windows.find(
        (window) =>
          window.kind === "weekly" || window.windowSeconds === 604800,
      );
      const hours = weekly
        ? (Date.parse(weekly.resetsAt ?? "") - nowVal) / 3600000
        : NaN;
      const pace =
        weekly && Number.isFinite(hours) && hours > 0
          ? (weekly.remainingPercent ?? 0) / Math.max(hours, 1 / 60)
          : null;
      const use = options.usage?.get(row.id);
      const usage =
        typeof use === "number" && Number.isFinite(use) && use >= 0
          ? use
          : null;
      return {
        row,
        index,
        exhausted,
        known: windows.length > 0,
        reset,
        pace,
        usage,
      };
    };
    return members
      .map(score)
      .sort((left, right) => {
        if (left.exhausted !== right.exhausted)
          return left.exhausted ? 1 : -1;
        if (e.strategy === "usage") {
          if ((left.usage !== null) !== (right.usage !== null))
            return left.usage !== null ? -1 : 1;
          if (
            left.usage !== null &&
            right.usage !== null &&
            left.usage !== right.usage
          )
            return left.usage - right.usage;
        } else if (e.strategy === "pace") {
          if ((left.pace !== null) !== (right.pace !== null))
            return left.pace !== null ? -1 : 1;
          if (
            left.pace !== null &&
            right.pace !== null &&
            left.pace !== right.pace
          )
            return right.pace - left.pace;
        } else {
          if (left.known !== right.known) return left.known ? -1 : 1;
          if (left.reset !== right.reset) return left.reset - right.reset;
        }
        return left.index - right.index;
      })
      .filter((value) => !value.exhausted)
      .map((value) => value.row);
  }
  if (e.strategy !== "round-robin") return members;
  const limit =
    typeof e.stickyLimit === "number" &&
    Number.isFinite(e.stickyLimit) &&
    e.stickyLimit > 0
      ? Math.trunc(e.stickyLimit)
      : 1;
  const cursor = rotation.get(e.id) ?? { index: 0, used: 0 };
  const index = Math.min(Math.max(cursor.index, 0), members.length - 1);
  const ordered = [...members.slice(index), ...members.slice(0, index)];
  if (options.peek !== true) {
    const used = cursor.used + 1;
    rotation.set(
      e.id,
      used >= limit
        ? { index: (index + 1) % members.length, used: 0 }
        : { index, used },
    );
  }
  return ordered;
}

/** Drop rotation cursors for combos that no longer exist. */
export function pruneRotation(combos: ComboDefinition[]): void {
  const live = new Set(combos.map((combo) => combo.id));
  for (const key of rotation.keys()) if (!live.has(key)) rotation.delete(key);
}

/** Test seam: the rotation map is process state. */
export function resetRotation(): void {
  rotation.clear();
}
