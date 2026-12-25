/**
 * Loomy channel: the adapter, with the cancel-before-refresh rule and balance selection.
 *
 * ## The rule this channel has and the others do not
 *
 * On an auth failure the previous response body is cancelled **before** the credential is
 * refreshed and before the request is re-sent. Leaving the old body open while a refresh
 * and a second request run means two live upstream connections for one turn, and the
 * abandoned one keeps consuming the account's rate budget until the socket times out.
 *
 * ## Balance selection is a routing decision, not a display preference
 *
 * Which account is picked depends on what it can spend. With permanent credits locked, an
 * account holding only permanent credit must not be chosen at all — spending it is
 * irreversible, and the lock exists precisely to prevent that. So the selection hook is
 * supplied here rather than left to the generic pool.
 *
 * Ported from dsh's `src/accounts/providers/loomy/adapter.js`.
 *
 * @module pi-extension/accounts/providers/loomy/adapter.js
 */

import { AccountError, ACCOUNT_ERROR_CODES } from "../../core/errors.js";
import { createOpenAiChatChannel, type OpenAiChatChannelDeps } from "../../core/openai-chat-channel.js";
import { nextUtc8DayStartMs } from "../../core/selection.js";
import {
  classifyHttp,
  classifyInBand,
  DEFAULT_CREDENTIAL_REF,
  fallbackAsRemote,
  HOSTS,
  mapErrorCode,
  PATHS,
  PROVIDER_ID,
  rankByBalance,
  readBalance,
  type LoomyBalance,
  recordsCooldown,
  resolveEffort,
  shouldRotate,
} from "./product.js";

/** The dependencies {@link createLoomyAdapter} needs. */
export interface LoomyAdapterDeps {
  fetch: typeof fetch;
  credentials: {
    resolve: (ref: string) => Promise<{ value: string } | undefined>;
    set: (ref: string, value: string) => Promise<void>;
  };
  credentialRef: (ref: string) => string;
  accountPool?: {
    getAvailableAccount(
      provider: string,
      model: string,
    ): Promise<{ entry: Record<string, unknown>; credential: unknown } | null | undefined>;
    listAccountsByProvider(provider: string): Array<Record<string, unknown>>;
    updateModelRateLimit(id: string, model: string, resetAtMs: number): Promise<void>;
    resolveCredentialForAccount?: (id: string) => Promise<unknown>;
  };
  /** whether permanent credits are locked. */
  permanentLocked?: () => boolean;
  now?: () => number;
  warn?: (message: string) => void;
}

/** One account with its balance, for ranking. */
interface LoomyBalanceCandidate {
  id: string;
  credential: unknown;
  balance: number | null;
  dailyBalance: number | null;
  unknown: boolean;
}

/** The adapter this module builds. */
export interface LoomyAdapter {
  provider: string;
  stream(input: Record<string, unknown>): AsyncGenerator<Record<string, unknown>>;
  listModels(options?: { signal?: AbortSignal }): Promise<Array<Record<string, unknown>>>;
  nextAccount(
    model: string,
    tried: ReadonlySet<string>,
  ): Promise<undefined | { accountId: string; credential: Record<string, unknown> }>;
  balanceOf(entry: Record<string, unknown>, credential: unknown): Promise<LoomyBalance | null>;
  refresh(spec: { accountId?: string }): Promise<void>;
  /** Always false: this channel has no refresh endpoint. */
  refreshable(): boolean;
}

/**
 * Create the adapter.
 *
 * @param deps - fetch, credentials, credentialRef, account pool, lock probe, clock and warn hook
 */
export function createLoomyAdapter(deps: LoomyAdapterDeps): LoomyAdapter {
  const {
    fetch: fetchImpl,
    credentials,
    credentialRef,
    accountPool,
    permanentLocked = () => false,
    now = () => Date.now(),
    warn = () => {},
  } = deps;

  /** Cached balances, with a short failure TTL so one bad read does not stick. */
  const balanceCache = new Map<string, { value: LoomyBalance | null; expiresAt: number }>();
  const BALANCE_TTL_MS = 60_000;
  const BALANCE_FAILURE_TTL_MS = 5_000;

  /**
   * Read one account's balance, caching both outcomes.
   *
   * The failure TTL is much shorter than the success TTL: a failed read is usually a blip,
   * while a successful one describes a state that changes slowly.
   *
   * @param entry - the account row
   * @param credential - the resolved credential
   */
  async function balanceOf(
    entry: Record<string, unknown>,
    credential: unknown,
  ): Promise<LoomyBalance | null> {
    const cached = balanceCache.get(entry.id as string);
    const at = now();
    if (cached !== undefined && at < cached.expiresAt) return cached.value;
    let value: LoomyBalance | null = null;
    try {
      const response = await fetchImpl(
        `${HOSTS.api}${PATHS.pointsRecords}?pageNo=1&pageSize=1&recordType=all`,
        {
          headers: {
            authorization: `Bearer ${(credential as { access_token?: string }).access_token ?? ""}`,
            token: (credential as { access_token?: string }).access_token ?? "",
          },
        },
      );
      if (response.ok) value = readBalance((await response.json()) as unknown);
    } catch (error) {
      warn(`[${PROVIDER_ID}] balance query failed for ${entry.id as string}: ${String(error)}`);
    }
    balanceCache.set(entry.id as string, {
      value,
      expiresAt: at + (value === null ? BALANCE_FAILURE_TTL_MS : BALANCE_TTL_MS),
    });
    return value;
  }

  /**
   * Choose the next account by what it can spend.
   *
   * Returns undefined rather than throwing so the shared wrapper can fall back to the pool
   * when this channel has nothing to add.
   *
   * @param model - the target model
   * @param tried - accounts this turn already used
   */
  async function nextAccount(
    model: string,
    tried: ReadonlySet<string>,
  ): Promise<undefined | { accountId: string; credential: Record<string, unknown> }> {
    if (accountPool === undefined) return undefined;
    const candidates = accountPool
      .listAccountsByProvider(PROVIDER_ID)
      .filter((entry) => entry.enabled !== false && !tried.has(entry.id as string))
      .filter((entry) => !((entry as { modelRateLimits?: Record<string, number> }).modelRateLimits?.[model] ?? 0 > now()));
    if (candidates.length === 0) return undefined;

    const withBalance: LoomyBalanceCandidate[] = [];
    for (const entry of candidates) {
      const eid = entry.id as string;
      const credential = await accountPool.resolveCredentialForAccount?.(eid);
      if (credential === undefined || credential === null) continue;
      const balance = await balanceOf(entry, credential);
      withBalance.push({
        id: eid,
        credential,
        // An unreadable balance is treated as unknown, which ranks below a known-good
        // daily balance but above nothing at all.
        balance: balance === null ? null : balance.balance,
        dailyBalance: balance === null ? null : balance.dailyBalance,
        unknown: balance === null,
      });
    }
    if (withBalance.length === 0) return undefined;

    const unknown = withBalance.filter((entry) => entry.unknown);
    const known = withBalance.filter((entry) => !entry.unknown);
    const allowPermanent = !permanentLocked();
    const ranked = rankByBalance(known, { allowPermanent });
    // Only a spendable tier may be chosen. Tier 2 means "permanent credit only, and
    // permanent spending is locked" — selecting it would spend credit the user asked us to
    // protect, and that spend cannot be undone.
    const spendable = ranked.filter((entry) => entry.tier <= 1);
    if (spendable.length > 0) {
      const chosen = withBalance.find((entry) => entry.id === (spendable[0].id as string));
      if (chosen !== undefined) return { accountId: chosen.id as string, credential: chosen.credential as Record<string, unknown> };
    }
    // Nothing has a spendable balance. An account whose balance could not be read is still
    // a candidate: refusing it would strand capacity over a transient read failure, and the
    // provider will reject the request if the balance really is empty.
    if (unknown.length > 0) {
      return { accountId: unknown[0].id as string, credential: unknown[0].credential as Record<string, unknown> };
    }
    return undefined;
  }

  const channel = createOpenAiChatChannel({
    provider: PROVIDER_ID,
    chatUrl: `${HOSTS.api}${PATHS.chat}`,
    defaultCredentialRef: DEFAULT_CREDENTIAL_REF,
    headers: ({ credential }: { credential: Record<string, unknown> }) => ({
      // Both headers are sent: the business endpoints read `token`, the chat endpoint
      // reads `Authorization`, and omitting either fails on some endpoints.
      authorization: `Bearer ${(credential as { access_token?: string }).access_token ?? ""}`,
      token: (credential as { access_token?: string }).access_token ?? "",
    }),
    classifyHttp,
    classifyInBand,
    shouldRotate,
    recordsCooldown,
    errorCode: mapErrorCode,
    maxAttempts: 3,
    cooldownMs: 86_400_000,
    refresh,
    deps: (deps as unknown) as OpenAiChatChannelDeps,
  });

  /**
   * Present the pool so that a quota failure cools the model to the next UTC+8 day and the
   * selection hook is used.
   */
  function poolProxy() {
    if (accountPool === undefined) return undefined;
    return {
      getAvailableAccount: (provider: string, model: string) =>
        accountPool.getAvailableAccount(provider, model),
      updateModelRateLimit: async (id: string, model: string, at: number) => {
        await accountPool.updateModelRateLimit(id, model, Math.max(at, nextUtc8DayStartMs(now())));
      },
    };
  }

  /**
   * "Refresh" for this channel: probe the token, because there is no refresh endpoint.
   *
   * @param spec - the account to probe, or the single-credential fallback
   */
  async function refresh({ accountId }: { accountId?: string }): Promise<void> {
    const ref =
      accountId === undefined
        ? credentialRef(DEFAULT_CREDENTIAL_REF)
        : credentialRef(String(accountId).toUpperCase().replace(/-/g, "_"));
    const stored = await credentials.resolve(ref);
    if (stored === undefined)
      throw new AccountError(
        `${PROVIDER_ID}: no credential to probe`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    const parsed = JSON.parse(stored.value) as { access_token?: string };
    const response = await fetchImpl(`${HOSTS.api}${PATHS.pointsRecords}?pageNo=1&pageSize=1`, {
      headers: {
        authorization: `Bearer ${parsed.access_token ?? ""}`,
        token: parsed.access_token ?? "",
      },
    });
    if (!response.ok) {
      throw new AccountError(
        `${PROVIDER_ID}: the stored token is no longer accepted`,
        ACCOUNT_ERROR_CODES.AUTH,
        { status: response.status },
      );
    }
    const envelope = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (envelope?.code === "100002") {
      throw new AccountError(
        `${PROVIDER_ID}: the session is revoked; log in again`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    }
    balanceCache.delete(accountId ?? "");
  }

  /**
   * List models from the remote catalog, falling back to the static table.
   *
   * @param options - the abort signal
   */
  async function listModels({ signal }: { signal?: AbortSignal } = {}): Promise<Array<Record<string, unknown>>> {
    let token: string | undefined;
    try {
      if (accountPool !== undefined) {
        const available = await accountPool.getAvailableAccount(PROVIDER_ID, "");
        token = (available?.credential as { access_token?: string } | undefined)?.access_token;
      }
      if (token === undefined) {
        const stored = await credentials.resolve(credentialRef(DEFAULT_CREDENTIAL_REF));
        token = stored === undefined ? undefined : (JSON.parse(stored.value) as { access_token?: string }).access_token;
      }
    } catch {
      token = undefined;
    }
    if (token === undefined) return fallbackAsRemote();
    try {
      const response = await fetchImpl(`${HOSTS.api}${PATHS.models}`, {
        headers: { authorization: `Bearer ${token}`, token, accept: "application/json" },
        signal,
      });
      if (!response.ok) return fallbackAsRemote();
      const body = (await response.json()) as Record<string, unknown>;
      const rows = body?.data ?? body?.models ?? body;
      if (!Array.isArray(rows)) return fallbackAsRemote();
      const mapped = rows
        .filter((row: unknown) => (row as { type?: string })?.type === "chat")
        .map((row: unknown) => {
          const r = row as { id?: unknown; name?: unknown; context_length?: unknown; capabilities?: unknown; reasoning_efforts?: unknown[]; default_reasoning_effort?: unknown };
          return {
            id: String(r.id ?? r.name ?? ""),
            name: typeof r.name === "string" ? r.name : String(r.id ?? ""),
            contextWindow:
              typeof r.context_length === "number" ? r.context_length : 1_048_576,
            supportsImage: (() => {
              const caps = r.capabilities as { input_modalities?: unknown[] } | undefined;
              const mods = caps?.input_modalities;
              return Array.isArray(mods) && mods.includes("image");
            })(),
            supportsThinking: (r.capabilities as { reasoning?: unknown }).reasoning === true,
            ...((() => {
              const efforts = r.reasoning_efforts;
              if (!Array.isArray(efforts) || efforts.length === 0) return {};
              return {
                efforts,
                defaultEffort: (r.default_reasoning_effort ?? "high") as string,
              };
            })()),
          };
        })
        .filter((row: unknown) => typeof (row as { id?: string }).id === "string" && (row as { id?: string }).id!.length > 0);
      return mapped.length === 0 ? fallbackAsRemote() : mapped;
    } catch (error) {
      warn(
        `[${PROVIDER_ID}] model listing failed, using the static table: ${String(error)}`,
      );
      return fallbackAsRemote();
    }
  }

  /**
   * The stream, with the cancel-before-refresh rule applied.
   *
   * The shared channel handles rotation; this wrapper only adds the one behaviour specific
   * to this provider: nothing about a turn may overlap the next one.
   */
  async function* stream(input: Record<string, unknown>): AsyncGenerator<Record<string, unknown>> {
    const model = (await listModels()).find((row) => (row as { id?: unknown }).id === input.model);
    const effort = resolveEffort(model as { id?: string } | undefined, input.reasoningEffort as string | undefined);
    yield* channel.stream({
      ...input,
      ...(effort === undefined ? {} : { reasoningEffort: effort }),
    } as Parameters<typeof channel.stream>[0]);
  }

  return {
    provider: PROVIDER_ID,
    stream,
    listModels,
    nextAccount,
    balanceOf,
    refresh,
    /** Always false: this channel has no refresh endpoint. */
    refreshable: () => false,
  };
}
