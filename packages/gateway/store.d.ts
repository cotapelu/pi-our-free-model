/**
 * The gateway's durable state: settings, usage, and the JSON file both live in.
 *
 * One file the plugin owns, rather than a host settings service, for two
 * reasons that both showed up in operation: the settings seam has already changed
 * shape once between kernel lines, and history is high-cardinality telemetry that
 * does not belong in a configuration document anyway. A file behaves identically
 * everywhere.
 *
 * The three properties that matter:
 *
 * - **Writes are coalesced.** A scheduled flush never lands twice, and a flush
 *   that cannot write is *retried* by the next mutation rather than dropped —
 *   the alternative is a home that briefly failed losing the last changes.
 * - **A corrupt file is kept.** Without this, the next flush renames a fresh
 *   default over it and the user's settings are gone with nothing on disk to
 *   recover and nothing in the log to explain.
 * - **Restrict to the owner.** The gateway key is a bearer credential for this
 *   machine's free-lane quota, so the file that holds it is 0600.
 *
 * Ported from dsh's `src/store.js`.
 *
 * @module pi-extension/gateway/store.js
 */
import { restrictPermissions } from "@ofm/core/open-external";
export declare const DATA_DIR_NAME = "our-free-model";
export declare const STATS_VERSION = 3;
/** `~/.our-free-model`, or `$OFM_DATA_DIR` when the caller relocates it. */
export declare function dataDir(): string;
/**
 * A creator-only mode; `icacls` on Windows, where chmod does not exist.
 *
 * Re-exported from `open-external.ts` rather than inlined here: the copy that
 * used to live in this file granted to the *bare* account name, which `icacls`
 * resolves against the account database *and* the computer account — and the
 * computer account wins on a case-only difference. `inheritance:r` in the same
 * call has already removed the inherited ACEs, so the file ends up with a DACL
 * nothing can satisfy and the writer's own `renameSync` fails EPERM (dsh issue
 * #738). One SID-first copy for every store in the package.
 */
export { restrictPermissions };
export interface StoreOptions<T extends Record<string, any>> {
    file: string;
    initial: T;
    log?: (message: string) => void;
}
/**
 * A JSON file read whole and written back atomically, with a debounce.
 *
 * `edit` exists for read-modify-write on nested state: it hands a clone to the
 * callback and keeps whatever comes back, so a caller mutating a nested object
 * cannot leave a half-applied edit behind when it throws.
 */
export declare class JsonStore<T extends Record<string, any>> {
    private file;
    private value;
    private dirty;
    private timer;
    private disposed;
    private log;
    private writeFailed;
    constructor(options: StoreOptions<T>);
    private load;
    get(): T;
    update(patch: Partial<T>): T;
    edit(mutate: (state: T) => T | void): T;
    private schedule;
    flush(): void;
    dispose(): void;
}
export declare const MIN_DECODE_MS = 250;
export declare const MAX_CREDIBLE_TPS = 250;
/** `YYYY-MM-DD` in the machine's own calendar, which is what a heatmap needs. */
export declare function dayKey(at?: number): string;
/**
 * Two bounds on what counts as a measurable decode window.
 *
 * A window too short to time at all, and one so fast the frames must have been
 * coalesced rather than decoded, are both *no* measurement — they are dropped
 * instead of averaged in, because one bogus sample drags a mean for weeks.
 */
export declare function decodeWindow(decodeMs: number, tokens: number, ok: boolean): {
    measurable: boolean;
    decodeMs: number;
    tps: number | null;
};
/**
 * Fold one call's token-saver report into the lifetime accumulator.
 *
 * Counted from the same rows the usage charts are, so the first question anyone
 * asks of a savings figure — "out of how many calls?" — has an answer beside it.
 */
export declare function accumulateSavings(total: any, savings: any): {
    bytesBefore: number;
    bytesAfter: number;
    saved: number;
    blocks: number;
    calls: number;
    promptCalls: number;
};
export interface UsageRecord {
    at: number;
    model: string;
    ok: boolean;
    input: number;
    output: number;
    reasoning: number;
    cacheRead: number;
    decodeTokens: number;
    decodeMs: number;
    ttftMs?: number;
    effort?: string;
    origin?: string;
    truncated?: boolean;
    noUsage?: boolean;
    savings?: any;
    /** The adapter's turn-level bookkeeping, carried onto the persisted row. */
    elapsedMs?: number;
    recoveryId?: string;
    attempt?: number;
    recoveryAttempt?: boolean;
    aborted?: boolean;
    warnings?: string[];
}
/** Accumulate one completed call into the day/model buckets and a bounded ring. */
export declare function recordUsage(stats: JsonStore<any>, record: UsageRecord): void;
/** Trim day buckets older than `keepDays`, keeping the payload chart-sized. */
export declare function pruneDays(state: any, keepDays?: number): any;
export declare const STATS_INITIAL: Readonly<{
    version: 3;
    days: {};
    models: {};
    requests: 0;
    failedRequests: 0;
    samples: never[];
    /** The **logical** turn layer: what the caller sees, not what the provider
     *  billed. Present from the first write so a store created before the field
     *  existed migrates into the same shape rather than reading `undefined`. */
    logical: {
        turns: number;
        failed: number;
        recovered: number;
        models: {};
    };
    savings: {
        bytesBefore: number;
        bytesAfter: number;
        saved: number;
        blocks: number;
        calls: number;
        promptCalls: number;
    };
}>;
/** Extract output token count from a usage record. */
export declare function windowTokens(usage: any, sawReasoning: boolean): number;
/**
 * What a fresh machine starts from.
 *
 * `enabled: true` is the master switch; every other default is *closed* — the
 * forward listener off, the LAN relay off, the outlet off — because each of those
 * is a door, and doors stay shut until someone asks for one.
 */
export declare const SETTINGS_INITIAL: Readonly<{
    version: 1;
    enabled: true;
    /** Show region-limited models in the picker as soon as they answer. */
    exposeRegionModels: true;
    /** Advertisement only: retain catalog entries and historical model resolution. */
    hiddenModelIds: string[];
    hideFreeModels: false;
    hideEacModels: false;
    probeIntervalMinutes: 15;
    forward: {
        enabled: boolean;
        host: string;
        port: number;
        lan: {
            enabled: boolean;
            port: number;
        };
    };
    egress: {
        enabled: boolean;
        mode: string;
        url: string;
        mihomoPath: string;
    };
    chanGateway: {
        relay: {
            enabled: boolean;
            host: string;
            port: number;
            key: string;
        };
    };
    defaultMaxTokens: 32768;
    streamRecovery: true;
}>;
/** The visibility section as it may be stored. */
export declare function publicModelVisibility(settings: any): {
    hiddenModelIds: string[];
    hideFreeModels: boolean;
    hideEacModels: boolean;
};
/**
 * Validate one visibility patch, whole, before any of it is written.
 *
 * The rejection is a `TypeError` with a `statusCode`, which is what the route
 * layer turns into a 400: a half-applied visibility patch would leave the picker
 * hiding a model the user asked to show, with nothing on disk to say why.
 */
export declare function validateModelVisibility(patch: any): Record<string, any>;
/**
 * Is this row hidden from the picker right now?
 *
 * An id list hides one model; `hideFreeModels` hides the *free* lanes as a class,
 * which is why a chain whose every link is a free lane counts as free — the user
 * hiding the free lanes asked about the models, not about the chain's label.
 */
export declare function isModelHidden(entry: any, settings: any): boolean;
/**
 * One **logical** turn: what the caller sees, not what the provider billed.
 *
 * A chain records one turn for itself and its links record their own physical
 * calls, so without this the panel shows a chain's links and is blind to the
 * thing the user actually configured.
 */
export declare function recordTurn(stats: JsonStore<any>, record: {
    model: string;
    ok?: boolean;
    recovered?: boolean;
}): void;
/**
 * Bring an older stats document up to the current shape.
 *
 * Every rewrite resets a rate that was wrong before it: a rate computed over a
 * window whose bytes were never counted is a number with no meaning, and keeping
 * it would show a plausible `tok/s` that measures nothing. Called before the
 * store is read, so a machine that upgrades mid-run keeps its history with the
 * broken fields zeroed rather than carried forward.
 */
export declare function migrateStats(value: any): any;
//# sourceMappingURL=store.d.ts.map