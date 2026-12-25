/**
 * Raccoon channel: the adapter.
 *
 * Adds two behaviours the shared chat flow does not have:
 *
 * 1. the two-state thinking switch, which rides `extra_body.thinking` rather than a
 *    top-level `reasoning_effort`;
 * 2. a refresh that only replaces the refresh token when the provider returns a new one —
 *    dropping the old token on a response that omitted it would strand the account at the
 *    next expiry.
 *
 * Ported from dsh's `src/accounts/providers/raccoon/adapter.js`.
 *
 * @module pi-extension/accounts/providers/raccoon/adapter.js
 */

import { AccountError, ACCOUNT_ERROR_CODES } from "../../core/errors.js";
import { createOpenAiChatChannel, type OpenAiChatChannelDeps } from "../../core/openai-chat-channel.js";
import { nextUtc8DayStartMs } from "../../core/selection.js";
import {
  classifyHttp,
  classifyInBand,
  DEFAULT_CREDENTIAL_REF,
  DEFAULT_THINKING,
  FALLBACK_MODELS,
  HOSTS,
  isQuotaError,
  isRefreshable,
  mapErrorCode,
  PATHS,
  PROVIDER_ID,
  recordsCooldown,
  REFRESH_WINDOW_MS,
  resolveImageCapability,
  shouldRotate,
  thinkingType,
} from "./product.js";

/** Headers the provider's own client sends. */
const CLIENT_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "X-Raccoon-Language": "zh",
  "X-Client-Platform": "desktop",
});

/** A credential row stored for one account. */
export interface StoredCredential {
  access_token?: string;
  refresh_token?: string;
  org_code?: string;
  [key: string]: unknown;
}

/** A model row from the remote listing. */
export interface ModelRow {
  id?: string;
  name?: string;
  context_length?: number;
  max_tokens?: number;
  tags?: unknown[];
  [key: string]: unknown;
}

/** The dependencies {@link createRaccoonAdapter} needs. */
export interface RaccoonAdapterDeps {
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
    updateModelRateLimit(id: string, model: string, resetAtMs: number): Promise<void>;
  };
  now?: () => number;
  warn?: (message: string) => void;
}

/** One turn's input. */
export interface RaccoonStreamInput {
  model: string;
  messages: readonly Record<string, unknown>[];
  signal?: AbortSignal;
  tools?: readonly Record<string, unknown>[];
  maxTokens?: number;
  temperature?: number;
  stop?: string[];
  thinking?: string;
  extra?: Record<string, unknown>;
}

/** The adapter this module builds. */
export interface RaccoonAdapter {
  provider: string;
  stream(input: RaccoonStreamInput): AsyncGenerator<Record<string, unknown>>;
  listModels(options?: { signal?: AbortSignal }): Promise<Array<Record<string, unknown>>>;
  balance(options?: { signal?: AbortSignal }): Promise<{ points: number; exhausted: boolean }>;
  refresh(spec: { accountId?: string }): Promise<void>;
  refreshWindowMs: number;
  isRefreshable: typeof isRefreshable;
}

/**
 * Create the adapter.
 *
 * @param deps - fetch, credentials, credentialRef, account pool, clock and warn hook
 */
export function createRaccoonAdapter(deps: RaccoonAdapterDeps): RaccoonAdapter {
  const {
    fetch: fetchImpl,
    credentials,
    credentialRef,
    accountPool,
    now = () => Date.now(),
    warn = () => {},
  } = deps;

  /**
   * Refresh a credential.
   *
   * The new refresh token is stored only when the response carries one. A response that
   * omits it is a partial success, and overwriting the stored token with nothing would
   * leave the account unable to refresh at the next expiry — a failure that shows up hours
   * later with no visible cause.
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
    if (!isRefreshable(parsed)) {
      throw new AccountError(
        `${PROVIDER_ID}: the credential has no refresh token; log in again`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    }
    const response = await fetchImpl(`${HOSTS.api}${PATHS.refresh}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...CLIENT_HEADERS },
      body: JSON.stringify({ refresh_token: parsed.refresh_token }),
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || String(body?.code ?? "") === "200003") {
      throw new AccountError(
        `${PROVIDER_ID}: refresh rejected; log in again`,
        ACCOUNT_ERROR_CODES.AUTH,
        { status: response.status },
      );
    }
    const next = body?.data ?? body;
    const n = next as { access_token?: string; token?: string };
    const access = n.access_token ?? n.token;
    if (typeof access !== "string" || access.length === 0) {
      throw new AccountError(
        `${PROVIDER_ID}: refresh returned no access token`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    }
    await credentials.set(
      ref,
      JSON.stringify({
        ...parsed,
        access_token: access!,
        // Preserve the old refresh token when the response omits it.
        ...(typeof (next as { refresh_token?: unknown }).refresh_token === "string" && ((next as { refresh_token?: string }).refresh_token ?? "").length > 0
          ? { refresh_token: (next as { refresh_token?: string }).refresh_token }
          : {}),
        ...(typeof (next as { expires_in?: unknown }).expires_in === "number"
          ? { expires_at: new Date(now() + (next as { expires_in?: number }).expires_in! * 1000).toISOString() }
          : {}),
      }),
    );
  }

  const channel = createOpenAiChatChannel({
    provider: PROVIDER_ID,
    chatUrl: `${HOSTS.api}${PATHS.chat}`,
    defaultCredentialRef: DEFAULT_CREDENTIAL_REF,
    headers: ({ credential }) => {
      const c = credential as { access_token?: string; org_code?: string };
      const headers: Record<string, string> = {
        authorization: `Bearer ${c.access_token ?? ""}`,
        ...CLIENT_HEADERS,
      };
      if (typeof c.org_code === "string" && c.org_code.length > 0) {
        headers["X-Org-Code"] = c.org_code;
      }
      return headers;
    },
    classifyHttp,
    classifyInBand,
    shouldRotate,
    recordsCooldown,
    errorCode: mapErrorCode,
    maxAttempts: 3,
    cooldownMs: 86_400_000,
    refresh,
    deps: { ...deps, accountPool: poolProxy() } as unknown as OpenAiChatChannelDeps,
  });

  /** Cool a spent model to the next UTC+8 day, matching the provider's daily settlement. */
  function poolProxy() {
    if (accountPool === undefined) return undefined;
    return {
      getAvailableAccount: (provider: string, model: string) =>
        accountPool.getAvailableAccount(provider, model),
      updateModelRateLimit: async (id: string, model: string, at: number) => {
        await accountPool.updateModelRateLimit(
          id,
          model,
          Math.max(at, nextUtc8DayStartMs(now())),
        );
      },
    };
  }

  /**
   * The stream, with the thinking switch applied.
   *
   * Thinking rides `extra_body` rather than a top-level field: the provider reads it there,
   * and a top-level `thinking` would be ignored.
   */
  async function* stream(input: RaccoonStreamInput): AsyncGenerator<Record<string, unknown>> {
    const thinking = input.thinking ?? DEFAULT_THINKING;
    yield* channel.stream({
      ...input,
      extra: {
        ...(input.extra ?? {}),
        extra_body: { thinking: { type: thinkingType(thinking) } },
      },
    } as unknown as Parameters<typeof channel.stream>[0]);
  }

  /**
   * List models from the remote catalog, falling back to the static table.
   *
   * @param options - the abort signal
   */
  async function listModels({
    signal,
  }: { signal?: AbortSignal } = {}): Promise<Array<Record<string, unknown>>> {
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
    if (token === undefined) return FALLBACK_MODELS.map((row) => ({ ...row }));
    try {
      const response = await fetchImpl(`${HOSTS.api}${PATHS.modelCatalog}`, {
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          ...CLIENT_HEADERS,
        },
        signal,
        // The catalog is a small listing; a long wait here would stall the picker.
      });
      if (!response.ok) return FALLBACK_MODELS.map((row) => ({ ...row }));
      const body = (await response.json()) as Record<string, unknown>;
      const rows = body?.data ?? body?.models ?? body;
      if (!Array.isArray(rows) || rows.length === 0)
        return FALLBACK_MODELS.map((row) => ({ ...row }));
      return rows
        .map((row: unknown): Record<string, unknown> | undefined => {
          const r = row as ModelRow;
          const id = typeof r.id === "string" ? r.id : r.model;
          if (typeof id !== "string" || id.length === 0) return undefined;
          const curated = FALLBACK_MODELS.find((model) => model.id === id);
          return {
            id,
            name: typeof r.name === "string" ? r.name : (curated?.name ?? id),
            contextWindow:
              typeof r.context_length === "number"
                ? r.context_length
                : (curated?.contextWindow ?? 1_000_000),
            maxTokens:
              typeof r.max_tokens === "number" ? r.max_tokens : curated?.maxTokens,
            supportsImage: resolveImageCapability({
              id,
              tags: Array.isArray(r.tags) ? (r.tags as string[]) : undefined,
            }),
          };
        })
        .filter((row): row is Record<string, unknown> => row !== undefined);
    } catch (error) {
      warn(
        `[${PROVIDER_ID}] model catalog failed, using the static table: ${String(error)}`,
      );
      return FALLBACK_MODELS.map((row) => ({ ...row }));
    }
  }

  /**
   * The account balance, in points.
   *
   * @param options - the abort signal
   */
  async function balance({
    signal,
  }: { signal?: AbortSignal } = {}): Promise<{ points: number; exhausted: boolean }> {
    const token = await resolveToken();
    if (token === undefined)
      throw new AccountError(
        `${PROVIDER_ID}: no credential`,
        ACCOUNT_ERROR_CODES.MISSING_CREDENTIAL,
      );
    const response = await fetchImpl(`${HOSTS.api}${PATHS.balance}`, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...CLIENT_HEADERS,
      },
      signal,
    });
    if (!response.ok) {
      throw new AccountError(
        `${PROVIDER_ID}: balance unavailable (${response.status})`,
        ACCOUNT_ERROR_CODES.SERVER,
        { status: response.status },
      );
    }
    const body = (await response.json()) as Record<string, unknown>;
    if (isQuotaError(body)) return { points: 0, exhausted: true };
    const data = body?.data ?? body;
    return {
      points: typeof (data as { points?: number }).points === "number"
        ? (data as { points?: number }).points!
        : 0,
      exhausted: false,
    };
  }

  /** Best-effort token for the account-scoped reads. */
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

  return {
    provider: PROVIDER_ID,
    stream,
    listModels,
    balance,
    refresh,
    refreshWindowMs: REFRESH_WINDOW_MS,
    isRefreshable,
  };
}
