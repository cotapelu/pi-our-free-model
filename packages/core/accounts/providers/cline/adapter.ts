/**
 * Cline channel: the adapter, plus the request log that is *not* the provider's usage.
 *
 * ## Two accounting records that must not be confused
 *
 * The provider publishes plan usage (`/users/me/plan/usage-limits`), and this adapter keeps
 * a local log of the requests it made. They answer different questions:
 *
 * | | provider plan usage | local request log |
 * |---|---|---|
 * | covers | every request on the account, including other clients | only requests this plugin sent |
 * | carries | cost in USD, per-window percentages | latency, time-to-first-token, tokens |
 * | lifetime | the provider's windows | in-memory, cleared on restart |
 *
 * Reporting one as the other is wrong in a way the user cannot detect: a local log is not a
 * quota, and provider usage is not a latency record. So both exist and neither substitutes
 * for the other.
 *
 * ## "No usage reported" is not "zero usage"
 *
 * The stream carries a usage frame only sometimes. Recording `0` when it is absent would
 * make every aggregate understate real consumption, and nothing downstream could tell the
 * difference. The log therefore records whether usage was reported at all.
 *
 * Ported from dsh's `src/accounts/providers/cline/adapter.js`.
 *
 * @module pi-extension/accounts/providers/cline/adapter.js
 */

import { AccountError, ACCOUNT_ERROR_CODES } from "../../core/errors.js";
import { createOpenAiChatChannel, type OpenAiChatChannelDeps } from "../../core/openai-chat-channel.js";
import {
  classifyHttp,
  classifyInBand,
  CLIENT_HEADERS,
  DEFAULT_CREDENTIAL_REF,
  HOSTS,
  isRegionForbidden,
  mapErrorCode,
  MAX_OUTPUT_TOKENS,
  PATHS,
  PROVIDER_ID,
  parseResetAt,
  recordsCooldown,
  shouldRotate,
  mergeClineModels,
} from "./product.js";

export { recordsCooldown };

/** How many request-log rows are kept in memory. */
export const HISTORY_LIMIT = 100;

/** One row of the local request log. */
export interface ClineRequestLogRow {
  model: string;
  startedAt: number;
  latencyMs: number;
  ttftMs?: number;
  ttfcMs?: number;
  usageReported: boolean;
  inputTokens?: number;
  outputTokens?: number;
  errorCode?: string;
  at: string;
}

/** A credential row stored for one account. */
export interface StoredCredential {
  access_token?: string;
  refresh_token?: string;
  refreshToken?: string;
  accessToken?: string;
  [key: string]: unknown;
}

/** The dependencies {@link createClineAdapter} needs. */
export interface ClineAdapterDeps {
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
  };
  now?: () => number;
  warn?: (message: string) => void;
}

/** The adapter this module builds. */
export interface ClineAdapter {
  provider: string;
  stream(input: Record<string, unknown>): AsyncGenerator<Record<string, unknown>>;
  listModels(options?: { signal?: AbortSignal }): Promise<Array<Record<string, unknown>>>;
  planUsage(options?: { signal?: AbortSignal }): Promise<Array<Record<string, unknown>>>;
  requestLogSnapshot(): ClineRequestLogRow[];
  refresh(spec: { accountId?: string }): Promise<void>;
  maxOutputTokens: number;
  isRegionForbidden: typeof isRegionForbidden;
  parseResetAt: typeof parseResetAt;
}

/**
 * Create the adapter.
 *
 * @param deps - fetch, credentials, credentialRef, account pool, clock and warn hook
 */
export function createClineAdapter(deps: ClineAdapterDeps): ClineAdapter {
  const {
    fetch: fetchImpl,
    credentials,
    credentialRef,
    accountPool,
    now = () => Date.now(),
    warn = () => {},
  } = deps;

  /** The local request log. In-memory on purpose: it is a diagnostic, not a ledger. */
  const requestLog: ClineRequestLogRow[] = [];

  /**
   * Refresh one account's credential.
   *
   * @param spec - the account to refresh, or the single-credential fallback
   */
  async function refresh({ accountId }: { accountId?: string }): Promise<void> {
    const ref =
      accountId === undefined
        ? credentialRef(DEFAULT_CREDENTIAL_REF)
        : credentialRef(String(accountId).toUpperCase().replace(/-/g, "_"));
    const stored = await credentials.resolve(ref);
    if (stored === undefined)
      throw new AccountError(
        `${PROVIDER_ID}: no credential to refresh`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    const parsed = JSON.parse(stored.value) as StoredCredential;
    const token = parsed.refresh_token ?? parsed.access_token;
    if (typeof token !== "string" || token.length === 0) {
      throw new AccountError(
        `${PROVIDER_ID}: the credential carries no token to refresh`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    }
    const response = await fetchImpl(`${HOSTS.api}${PATHS.refresh}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...CLIENT_HEADERS },
      body: JSON.stringify({ refreshToken: token }),
    });
    if (!response.ok) {
      throw new AccountError(
        `${PROVIDER_ID}: credential refresh failed (${response.status})`,
        ACCOUNT_ERROR_CODES.AUTH,
        { status: response.status },
      );
    }
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const next = body?.data ?? body;
    const access = (next as { accessToken?: string; access_token?: string }).accessToken ?? (next as { accessToken?: string; access_token?: string }).access_token;
    if (typeof access !== "string") {
      throw new AccountError(
        `${PROVIDER_ID}: credential refresh returned no token`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    }
    await credentials.set(
      ref,
      JSON.stringify({
        ...parsed,
        access_token: access,
        ...(typeof (next as { refreshToken?: string }).refreshToken === "string"
          ? { refresh_token: (next as { refreshToken?: string }).refreshToken }
          : {}),
      }),
    );
  }

  const channel = createOpenAiChatChannel({
    provider: PROVIDER_ID,
    chatUrl: `${HOSTS.api}${PATHS.chat}`,
    defaultCredentialRef: DEFAULT_CREDENTIAL_REF,
    headers: ({ credential }: { credential: Record<string, unknown> }) => ({
      // The provider's own SDK sends `Bearer workos:<jwt>`; the prefix is part of the
      // token, so it is preserved rather than re-added here.
      authorization: `Bearer ${(credential as { access_token?: string }).access_token ?? ""}`,
      ...CLIENT_HEADERS,
    }),
    classifyHttp,
    classifyInBand,
    shouldRotate,
    recordsCooldown: (kind) => kind === "soft-rate",
    errorCode: mapErrorCode,
    maxAttempts: 3,
    cooldownMs: 3_600_000,
    refresh,
    deps: (deps as unknown) as OpenAiChatChannelDeps,
  });

  /**
   * Wrap the stream so each turn leaves a request-log row.
   *
   * The row records whether usage was reported, and the first-token and first-content
   * timings, because those are the two things the provider's own usage endpoint cannot
   * tell you.
   */
  async function* stream(input: Record<string, unknown>): AsyncGenerator<Record<string, unknown>> {
    const startedAt = now();
    let ttftMs: number | undefined;
    let ttfcMs: number | undefined;
    let usage: Record<string, unknown> | undefined;
    let error: unknown;
    try {
      for await (const chunk of channel.stream((input as unknown) as Parameters<typeof channel.stream>[0])) {
        if (ttftMs === undefined) ttftMs = now() - startedAt;
        if (
          ttfcMs === undefined &&
          ((chunk as { type?: string }).type === "text-delta" || (chunk as { type?: string }).type === "tool-call-delta")
        ) {
          ttfcMs = now() - startedAt;
        }
        if ((chunk as { type?: string }).type === "usage") usage = chunk as Record<string, unknown>;
        yield chunk;
      }
    } catch (caught) {
      error = caught;
      throw caught;
    } finally {
      record({
        model: String((input as { model?: unknown }).model ?? ""),
        startedAt,
        latencyMs: now() - startedAt,
        ttftMs,
        ttfcMs,
        // Absence is recorded as absence, never as zero.
        usageReported: usage !== undefined,
        ...(usage === undefined
          ? {}
          : {
              inputTokens: (usage as { inputTokens?: number }).inputTokens,
              outputTokens: (usage as { outputTokens?: number }).outputTokens,
            }),
        errorCode: error === undefined ? undefined : (error as { code?: string }).code,
      });
    }
  }

  /** Append one row, trimming to the cap. */
  function record(row: Omit<ClineRequestLogRow, "at">): void {
    requestLog.push({ ...row, at: new Date(row.startedAt).toISOString() });
    if (requestLog.length > HISTORY_LIMIT)
      requestLog.splice(0, requestLog.length - HISTORY_LIMIT);
  }

  /**
   * List models by merging the four sources.
   *
   * Each source is fetched independently and a failure in one degrades that source only:
   * the anonymous listing failing must not lose the curated table.
   *
   * @param options - the abort signal
   */
  async function listModels({
    signal,
  }: { signal?: AbortSignal } = {}): Promise<Array<Record<string, unknown>>> {
    const token = await resolveToken();
    const [freeIds, recommended, allIds] = await Promise.all([
      fetchRecommended(signal),
      fetchRecommendedExtra(signal),
      fetchAllIds(token, signal),
    ]);
    return mergeClineModels({
      remoteFreeIds: freeIds,
      remoteRecommended: recommended,
      remoteAllIds: allIds,
    } as Parameters<typeof mergeClineModels>[0]);
  }

  /** Best-effort token for the account-scoped listing. */
  async function resolveToken(): Promise<string | undefined> {
    try {
      if (accountPool !== undefined) {
        const available = await accountPool.getAvailableAccount(PROVIDER_ID, "");
        if (available !== null && available !== undefined)
          return (available.credential as { access_token?: string }).access_token;
      }
      const stored = await credentials.resolve(credentialRef(DEFAULT_CREDENTIAL_REF));
      return stored === undefined ? undefined : (JSON.parse(stored.value) as { access_token?: string }).access_token;
    } catch {
      return undefined;
    }
  }

  /** The anonymous listing's free set. */
  async function fetchRecommended(signal?: AbortSignal): Promise<string[]> {
    try {
      const response = await fetchImpl(`${HOSTS.api}${PATHS.recommended}`, {
        headers: { accept: "application/json", ...CLIENT_HEADERS },
        signal,
      });
      if (!response.ok) return [];
      const body = (await response.json()) as Record<string, unknown>;
      const data = (body as { data?: { free?: unknown } }).data;
      const rows = data?.free ?? (body as { free?: unknown }).free;
      return Array.isArray(rows)
        ? rows
            .map((row: unknown) => (typeof row === "string" ? row : (row as { id?: unknown }).id))
            .filter((id: unknown): id is string => typeof id === "string")
        : [];
    } catch (error) {
      warn(`[${PROVIDER_ID}] recommended listing failed: ${String(error)}`);
      return [];
    }
  }

  /** Recommended and pass entries that are not in the free set. */
  async function fetchRecommendedExtra(signal?: AbortSignal): Promise<string[]> {
    try {
      const response = await fetchImpl(`${HOSTS.api}${PATHS.recommended}`, {
        headers: { accept: "application/json", ...CLIENT_HEADERS },
        signal,
      });
      if (!response.ok) return [];
      const body = (await response.json()) as Record<string, unknown>;
      const data = (body as { data?: { recommended?: unknown; clinePass?: unknown } }).data;
      const recommended: unknown[] = Array.isArray(data?.recommended) ? data?.recommended as unknown[] : Array.isArray((body as { recommended?: unknown }).recommended) ? (body as { recommended?: unknown }).recommended as unknown[] : [];
      const clinePass: unknown[] = Array.isArray(data?.clinePass) ? data?.clinePass as unknown[] : Array.isArray((body as { clinePass?: unknown }).clinePass) ? (body as { clinePass?: unknown }).clinePass as unknown[] : [];
      const rows = [...recommended, ...clinePass];
      return rows
        .map((row: unknown) => (typeof row === "string" ? row : (row as { id?: unknown }).id))
        .filter((id: unknown): id is string => typeof id === "string");
    } catch {
      return [];
    }
  }

  /** The account-scoped id list. */
  async function fetchAllIds(token: string | undefined, signal?: AbortSignal): Promise<string[]> {
    if (token === undefined) return [];
    try {
      const response = await fetchImpl(`${HOSTS.api}${PATHS.models}`, {
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          ...CLIENT_HEADERS,
        },
        signal,
      });
      if (!response.ok) return [];
      const body = (await response.json()) as Record<string, unknown>;
      const rows = body?.data ?? body?.models ?? body;
      return Array.isArray(rows)
        ? rows
            .map((row: unknown) => (typeof row === "string" ? row : (row as { id?: unknown }).id))
            .filter((id: unknown): id is string => typeof id === "string")
        : [];
    } catch (error) {
      warn(`[${PROVIDER_ID}] model listing failed: ${String(error)}`);
      return [];
    }
  }

  /**
   * The provider's plan usage, which is not the local log.
   *
   * @param options - the abort signal
   */
  async function planUsage({
    signal,
  }: { signal?: AbortSignal } = {}): Promise<Array<Record<string, unknown>>> {
    const token = await resolveToken();
    if (token === undefined)
      throw new AccountError(
        `${PROVIDER_ID}: no credential`,
        ACCOUNT_ERROR_CODES.MISSING_CREDENTIAL,
      );
    const response = await fetchImpl(`${HOSTS.api}${PATHS.planUsage}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json", ...CLIENT_HEADERS },
      signal,
    });
    if (!response.ok) {
      throw new AccountError(
        `${PROVIDER_ID}: plan usage unavailable (${response.status})`,
        ACCOUNT_ERROR_CODES.SERVER,
        { status: response.status },
      );
    }
    const body = (await response.json()) as Record<string, unknown>;
    const data = (body as { data?: { limits?: unknown } }).data;
    const limits = data?.limits ?? (body as { limits?: unknown }).limits ?? [];
    return Array.isArray(limits)
      ? limits.map((limit: unknown) => {
          const l = limit as { type?: unknown; percentUsed?: unknown; resetsAt?: unknown };
          return {
            window: l.type,
            percentUsed: l.percentUsed,
            resetsAt: l.resetsAt,
          };
        })
      : [];
  }

  /** A copy of the local request log, newest last. */
  function requestLogSnapshot(): ClineRequestLogRow[] {
    return requestLog.map((row) => ({ ...row }));
  }

  return {
    provider: PROVIDER_ID,
    stream,
    listModels,
    planUsage,
    requestLogSnapshot,
    refresh,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    isRegionForbidden,
    parseResetAt,
  };
}
