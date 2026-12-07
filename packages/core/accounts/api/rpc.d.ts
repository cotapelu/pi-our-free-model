/**
 * The account RPC gateway: the frozen envelope, the frozen method set, and the new core.
 *
 * ## What this module is for
 *
 * The host and the standalone worker both speak one RPC envelope: a POST to a fixed path whose
 * body is `{ type: 'client-request', rpcId, method, payload: { method, payload } }`, answered
 * with `{ type: 'server-response', rpcId, result }`. The method names are a frozen contract —
 * the UI calls them by name and a rename is a breaking change.
 *
 * So this module is the seam: it accepts the frozen envelope, dispatches the frozen method names
 * onto the independently written account core, and returns the frozen response. Nothing about
 * the envelope or the method names is invented here; what is new is everything behind them.
 *
 * ## Why the method set is a frozen table
 *
 * The dispatch table is data, not a switch, so it can be compared against the contract in a test.
 * A method that exists in the contract but not here fails loudly at mount time rather than
 * silently returning "unknown method" to the panel at run time.
 *
 * Ported from dsh's `src/accounts/api/rpc.js`.
 *
 * @module pi-extension/accounts/api/rpc.js
 */
/** The transport path both hosts register. */
export declare const RPC_PATH = "/api/channel-pack";
/** The envelope's method field, unchanged from the absorbed implementation. */
export declare const RPC_METHOD = "channel-pack";
/**
 * The 45 frozen RPC method names, grouped by family for readability.
 *
 * The grouping is documentation; the gate compares the flat set.
 */
export declare const RPC_METHODS: readonly string[];
/** One parsed envelope. */
export interface RpcEnvelope {
    rpcId: string;
    method: string;
    payload: Record<string, any>;
}
/** A shaped failure, which is a result rather than an HTTP error. */
export interface RpcFailure {
    ok: false;
    error: string;
    code: string;
}
/** The account index the gateway dispatches onto. */
export interface RpcIndexLike {
    listByProvider(provider: string): any[];
    listAll(): any[];
    addAccount(entry: any): Promise<void>;
    updateAccount(id: string, patch: any): Promise<void>;
    removeAccount(id: string, beforeWrite?: () => Promise<void>): Promise<boolean>;
    reorderAccounts(provider: string, ids: string[]): Promise<void>;
    clearModelRateLimits(id: string): Promise<number>;
    disabledModelsFor(provider: string): ReadonlySet<string>;
    setPermanentLocked(provider: string, locked: boolean): Promise<void>;
    isPermanentLocked(provider: string): boolean;
    setModelDisabled(provider: string, modelId: string, disabled: boolean): Promise<void>;
    setModelsDisabled(provider: string, modelIds: string[]): Promise<void>;
    clearDisabledModels(provider: string): Promise<void>;
    setAccountsEnabled(provider: string, enabled: boolean): Promise<number>;
    getProviderOrder(): string[];
    setProviderOrder(order: string[]): Promise<void>;
    isGatewayEnabled(): boolean;
    setGatewayEnabled(enabled: boolean): Promise<void>;
}
/** The account core the gateway dispatches onto. */
export interface RpcCoreLike {
    exportBackup(): Promise<unknown>;
    importBackup(payload: unknown): Promise<unknown>;
    usageBadge?: () => unknown;
    tokenLedger?: () => unknown;
    tokenLedgerHistory?: (days: unknown) => unknown;
    setBadgePreference?: (preference: unknown) => Promise<void> | void;
    badgePreference?: () => unknown;
    setAutoCheckin?: (enabled: boolean) => Promise<void> | void;
    autoCheckin?: () => unknown;
}
/** One provider adapter, as the gateway consumes it. */
export type RpcAdapter = Record<string, any>;
/** Options accepted by {@link createRpcGateway}. */
export interface RpcGatewayOptions {
    /** the account index store. */
    index: RpcIndexLike;
    /** the account core (selection, backup, rotation). */
    core: RpcCoreLike;
    /** per-provider adapters. */
    adapters?: Record<string, RpcAdapter>;
    warn?: (message: string) => void;
}
/** The gateway's returned surface. */
export interface RpcGateway {
    methods: string[];
    handle: (body: unknown) => Promise<object>;
}
/**
 * Validate an envelope, returning the method and payload or throwing a typed error.
 *
 * A malformed envelope is a client bug, so it is rejected with a specific reason rather than
 * being coerced into something the dispatcher might act on.
 *
 * @param body - the raw POST body
 */
export declare function readEnvelope(body: unknown): RpcEnvelope;
/**
 * Build the response envelope.
 *
 * @param rpcId - the caller's correlation id
 * @param result - the handler's result
 */
export declare function writeEnvelope(rpcId: string, result: unknown): object;
/**
 * Build a failure result in the shape the panel already handles.
 *
 * The panel branches on `ok`, so a failure is a result rather than an HTTP error: an HTTP error
 * would lose the rpcId and leave the panel waiting.
 *
 * @param error - whatever the handler threw
 */
export declare function writeFailure(error: unknown): RpcFailure;
/**
 * Create the RPC gateway over the new core.
 *
 * The handlers are injected rather than imported so the gateway has no opinion about how a
 * channel is implemented — it only knows the frozen method names and the envelope.
 *
 * @param spec - the index, the core, the per-provider adapters and a warn hook
 */
export declare function createRpcGateway({ index, core, adapters, warn, }: RpcGatewayOptions): RpcGateway;
//# sourceMappingURL=rpc.d.ts.map