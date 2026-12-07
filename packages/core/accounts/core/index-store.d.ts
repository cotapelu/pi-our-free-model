/**
 * Account index: the persisted record of which accounts exist, which are enabled,
 * and what each has spent.
 *
 * ## The design decision this module encodes
 *
 * The index is **the authority in memory, and the whole document on disk**. Every
 * mutation reads the in-memory list, applies the change, then rewrites the entire
 * document. That is not laziness: the alternative (per-field patches) requires the
 * storage layer to understand account semantics, and it does not survive the case
 * this product actually hits — several providers' accounts interleaved in one array,
 * edited from several panels at once.
 *
 * The price of whole-document writes is that a stale snapshot silently resurrects
 * deleted rows, so two rules are structural rather than advisory:
 *
 * 1. **Only one write is in flight.** Writes queue on a promise chain and each one
 *    takes its snapshot *when its turn comes*, not when it was requested. Two
 *    concurrent writers therefore cannot land out of order.
 * 2. **A mutation that awaits must re-read.** Removing an account awaits the
 *    credential store; during that await another caller can append. Re-filtering the
 *    pre-await snapshot would drop the newcomer, so the filter happens after.
 *
 * ## What is deliberately NOT here
 *
 * Credential *values*. The index stores opaque `credentialRef` names; the bytes live
 * in the host's credential service. Backup export is the one explicit operation that
 * crosses that line, and it does so through the caller's credential handle.
 *
 * Ported from dsh's `src/accounts/core/index-store.js`.
 *
 * @module pi-extension/accounts/core/index-store.js
 */
import { ACCOUNT_ERROR_CODES } from "./errors.js";
import type { AccountEntry } from "./selection.js";
export { ACCOUNT_ERROR_CODES };
/**
 * A provider's credential-ref prefix. The ref names are
 * `{PREFIX}_ACCOUNT_{HEX}` by long-standing convention, so the provider can be
 * recovered from the ref alone — which is what makes index recovery possible when
 * the state document is lost but the credential file survives.
 *
 * Order matters and is enforced below: `QODERCN` must be tried before `QODER`.
 * Relying on regex backtracking to sort that out works today but makes the result
 * depend on engine behaviour rather than on a rule, and the failure mode is silent
 * misattribution — a CN account appearing on the international Qoder panel.
 */
export declare const PROVIDER_REF_PREFIXES: ReadonlyArray<readonly [string, string]>;
/** The ten providers the account index is contracted to serve. */
export declare const ACCOUNT_PROVIDERS: readonly string[];
/**
 * The ref matcher, with prefixes ordered longest-first so a longer prefix always
 * wins regardless of how the engine would have backtracked.
 */
export declare const ACCOUNT_REF_PATTERN: RegExp;
/** Is this a provider the index knows how to store? */
export declare function isKnownProvider(provider: unknown): boolean;
/**
 * Build the canonical credential-ref name for a new account.
 *
 * @param provider - a known provider id
 * @param suffix - 6+ hex characters
 */
export declare function accountCredentialRef(provider: string, suffix: string): string;
/** A row recovered from a credential ref: present, but unconfigured. */
export interface RecoveredAccountRow {
    id: string;
    provider: string;
    nickname: string;
    enabled: boolean;
    credentialRef: string;
    createdAt: number;
    refreshable: boolean;
}
/**
 * Recover an account row from a credential-ref name, or null when the ref is not an
 * account ref this build knows.
 *
 * Nickname, ordering and rate-limit stamps are unrecoverable from a ref — the caller
 * must treat a recovered row as "present but unconfigured" rather than pretending it
 * is identical to a row that was written normally.
 *
 * @param ref - the stored credential ref name
 * @param now - current instant, for `createdAt`
 */
export declare function accountFromCredentialRef(ref: string, now?: number): RecoveredAccountRow | null;
/**
 * Normalise a stored account row.
 *
 * Only rows carrying the three required strings survive: without any one of them the
 * credential cannot be resolved, so keeping the row guarantees a failure later with a
 * worse message. Defaults fill in the fields older documents omitted, and they are
 * chosen so that a row written by an older build behaves as it did before the field
 * existed — `enabled` and `refreshable` default true, `nickname` falls back to the id.
 *
 * @param raw - the row as read from disk
 * @param now - current instant, for a missing `createdAt`
 */
export declare function normalizeAccountRow(raw: unknown, now?: number): AccountEntry | null;
/**
 * Normalise a `modelId -> resetAtMs` map, dropping anything unusable.
 *
 * A non-finite reset time must not be stored: every later comparison against it is
 * false, which reads as "limited forever", and the sweep that clears expired stamps
 * can never remove it. Dropping the key at the boundary is the only place that can be
 * fixed cheaply.
 *
 * @param raw - the map as read from disk
 */
export declare function normalizeRateLimits(raw: unknown): Record<string, number> | undefined;
/**
 * Normalise the model blacklist.
 *
 * Blacklist semantics: a model is hidden only when its key is present *and* true.
 * Everything else — absent, false, a string, a nested array — means "shown". Keeping
 * only explicit `true` means the document does not accumulate noise as the user
 * toggles models, and an absent key can never be mistaken for a disable.
 *
 * @param raw - the blacklist as read from disk
 */
export declare function normalizeDisabledModels(raw: unknown): Record<string, Record<string, true>>;
/**
 * Normalise the "permanent credit locked" map.
 *
 * Same shape rule as the blacklist and for the same reason, but the consequence of
 * getting it wrong is asymmetric: treating a dirty value as locked merely hides
 * accounts, while treating a genuine lock as absent spends credits that do not
 * refresh. So only an explicit `true` locks.
 *
 * @param raw - the table as read from disk
 */
export declare function normalizePermanentLocks(raw: unknown): Record<string, true>;
/**
 * Normalise the provider display order.
 *
 * Deliberately does *not* validate provider ids against the current build: the set of
 * providers changes between versions, and filtering here would make an order written
 * by a newer build unrecoverable by an older one. Rendering tolerates unknown and
 * missing ids, so dirty entries are harmless.
 *
 * @param raw - the order as read from disk
 */
export declare function normalizeProviderOrder(raw: unknown): string[];
/**
 * Normalise the gateway switch.
 *
 * Only an explicit `false` turns the gateway off. Everything else means on, because
 * a missing key, a hand-edited document, or a rewrite by an older build must all fall
 * back to the behaviour the user had before upgrading. The reverse rule would turn any
 * single read failure into "the gateway was silently disabled", which the user never
 * asked for and cannot see.
 */
export declare function normalizeGatewayEnabled(raw: unknown): boolean;
/** The whole persisted state document. */
export interface AccountState {
    accounts: AccountEntry[];
    disabledModels: Record<string, Record<string, true>>;
    permanentLocks: Record<string, true>;
    loomyPermanentLocked: boolean;
    gatewayEnabled: boolean;
    providerOrder: string[];
}
/** The storage port the index is built on. */
export interface AccountIndexOptions {
    /** Synchronous read; `undefined` means "no document". */
    load: () => any;
    /** Whole-document write. */
    save: (state: any) => Promise<void>;
    warn?: (message: string) => void;
    info?: (message: string) => void;
    now?: () => number;
    /** false for a memory-only backend. */
    persistent?: boolean;
}
/** A patch accepted by {@link AccountIndexStore.updateAccount}. */
export type AccountPatch = Partial<Pick<AccountEntry, "nickname" | "enabled" | "expiresAt" | "refreshable">> & Record<string, unknown>;
/** An in-memory-first account index with whole-document persistence. */
export declare class AccountIndexStore {
    private loadDocument;
    private saveDocument;
    private warn;
    private info;
    private now;
    private persistent;
    private accounts;
    private disabledModels;
    private permanentLocks;
    private gatewayEnabled;
    private providerOrder;
    private loaded;
    /** Serialises document writes; each writer snapshots when its turn arrives. */
    private writeChain;
    /**
     * The storage port is injected as three functions rather than a class, because that
     * is the entire surface needed and it keeps the module testable without a fake
     * hierarchy.
     */
    constructor({ load, save, warn, info, now, persistent }: AccountIndexOptions);
    /** Load once, then trust the in-memory copy as the read source. */
    ensureLoaded(): void;
    /**
     * Queue a whole-document write.
     *
     * The snapshot is taken inside the queued callback so that everything already
     * queued lands first. Taking it at call time would let two writers persist in
     * reverse order, and the later-finishing one would carry the older document —
     * the exact mechanism that resurrects deleted accounts.
     *
     * A failed write still rejects to its caller (a login that cannot persist must
     * report failure) but the chain itself is kept alive, so one bad write does not
     * wedge every later one.
     */
    queueSave(): Promise<void>;
    listAll(): AccountEntry[];
    listByProvider(provider: string): AccountEntry[];
    findById(id: string): AccountEntry | undefined;
    /** The disabled model ids for a provider, as a set. */
    disabledModelsFor(provider: string): ReadonlySet<string>;
    /** The full blacklist record for a provider, including explicit falses if present. */
    listDisabledModels(provider: string): Record<string, true>;
    isPermanentLocked(provider: string): boolean;
    listPermanentLocked(): string[];
    permanentLocksSnapshot(): Record<string, true>;
    isGatewayEnabled(): boolean;
    getProviderOrder(): string[];
    /**
     * A detached copy of the persisted state, for backup export.
     *
     * Deep-copies the blacklist because a shallow copy would share the inner
     * provider tables, so a caller editing the result would edit live state.
     */
    snapshot(): AccountState;
    addAccount(entry: Record<string, unknown>): Promise<void>;
    updateAccount(id: string, patch: AccountPatch): Promise<void>;
    /**
     * Remove one account.
     *
     * `beforeWrite` runs *before* the list is re-read, so an async side effect (clearing
     * the credential) cannot interleave with a concurrent append and cause it to be
     * dropped. Re-reading after that await is what makes the removal safe under
     * concurrency; without it, a login that finishes during the await would vanish.
     *
     * @param id - the row to remove
     * @param beforeWrite - credential cleanup, run before the re-read
     * @returns whether a row was removed
     */
    removeAccount(id: string, beforeWrite?: () => Promise<void>): Promise<boolean>;
    /**
     * Reorder one provider's accounts in place.
     *
     * The array order *is* the selection priority, so this is a routing change, not a
     * display preference. Only the slots that provider already occupies are refilled,
     * leaving other providers' rows where they were.
     *
     * `orderedIds` must be a permutation of that provider's current ids. A partial list
     * is rejected rather than tolerated: silently appending the missing rows to the end
     * would look to the user like "the order changed by itself".
     *
     * @param provider - the provider whose order changes
     * @param orderedIds - a permutation of that provider's ids
     */
    reorderAccounts(provider: string, orderedIds: readonly string[]): Promise<void>;
    /**
     * Enable or disable every account of one provider, returning how many actually
     * changed.
     *
     * Returns the changed count rather than the matched count so a caller's message
     * ("disabled 2 accounts") never claims a change that did not happen.
     *
     * @param provider - the provider to switch
     * @param enabled - the target state
     */
    setAccountsEnabled(provider: string, enabled: boolean): Promise<number>;
    /**
     * Disable or re-enable one model.
     *
     * Re-enabling deletes the key instead of writing `false`, so the document only ever
     * records genuine disables and does not grow with every toggle.
     */
    setModelDisabled(provider: string, modelId: string, disabled: boolean): Promise<void>;
    /**
     * Disable a batch of models in one write.
     *
     * One write rather than N matters twice over: N writes mean N full-document
     * rewrites and N catalog broadcasts, and a failure halfway leaves a half-disabled
     * list. Existing disables are merged, not replaced.
     */
    setModelsDisabled(provider: string, modelIds: readonly string[]): Promise<void>;
    /**
     * Re-enable a batch of models, touching only the ids given.
     *
     * Distinct from {@link clearDisabledModels} on purpose: a grouped "enable this
     * group" must not open models the user deliberately disabled in another group.
     * No-op when nothing would change, so a redundant toggle costs no write.
     */
    clearModelsDisabled(provider: string, modelIds: readonly string[]): Promise<void>;
    /**
     * Clear a provider's entire blacklist.
     *
     * Deliberately ignores the live model catalog and drops every key: a model that was
     * disabled and has since been removed upstream would otherwise be unclearable, and
     * a lingering key could later hide a different model that reuses the id.
     */
    clearDisabledModels(provider: string): Promise<void>;
    writeDisabledModels(disabledModels: Record<string, Record<string, true>>): Promise<void>;
    setGatewayEnabled(enabled: boolean): Promise<void>;
    setProviderOrder(order: readonly string[]): Promise<void>;
    setPermanentLocked(provider: string, locked: boolean): Promise<void>;
    /**
     * Replace the whole account list and blacklist at once.
     *
     * The input is user-supplied and may have been hand-edited, so it is normalised
     * first: unusable rows are dropped rather than admitted and left to fail later at
     * selection time, where the message would be much worse.
     *
     * An absent `permanentLocks` keeps the current value instead of clearing it —
     * importing an older backup that predates the field must not silently unlock credits.
     *
     * @param accounts - the rows from a backup payload
     * @param disabledModels - the blacklist from a backup payload
     * @param permanentLocks - the lock table from a backup payload
     */
    replaceAll(accounts: unknown, disabledModels: unknown, permanentLocks?: unknown): Promise<void>;
    /** Drop every cooldown stamp of one account, returning how many were removed. */
    clearModelRateLimits(id: string): Promise<number>;
}
/**
 * Whether a provider should appear in the model catalog at all.
 *
 * The point is to keep the model picker from listing providers the user has not
 * logged into. The catalog builder already drops empty groups, so returning "no
 * models" is the supported way to hide one — and it is advisory only: hidden models
 * remain routable, so this can never deny a request.
 *
 * Fails open. A credential-store hiccup must not make every model disappear with no
 * explanation, so any error answers "visible".
 *
 * @param index - the store, or undefined in tests that do not need it
 * @param provider - the provider to check
 * @param resolveCredential - reads one credential by ref
 */
export declare function isProviderVisible(index: any, provider: string, resolveCredential: (credentialRef: string) => Promise<unknown>): Promise<boolean>;
//# sourceMappingURL=index-store.d.ts.map