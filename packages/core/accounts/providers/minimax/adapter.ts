/**
 * MiniMax channel: the adapter over the Anthropic Messages wire.
 *
 * ## The defect this rewrite fixes
 *
 * The original consumer declared an abort signal and never read it: the reader loop called
 * `reader.read()` bare, with no idle timeout and no abort check. A caller that cancelled
 * during streaming was ignored until the upstream closed the socket on its own, so a
 * cancelled turn kept an upstream connection open and kept consuming the account's budget.
 *
 * Here the abort signal reaches `readSse`, which threads it into `readWithIdleTimeout`, so a
 * cancelled turn ends promptly and the reader is cancelled in a `finally`.
 *
 * ## Why the stream is not the shared chat consumer
 *
 * This is the Anthropic event shape: `message_start` carries the usage floor,
 * `content_block_delta` carries text and tool input, and `message_delta` carries the stop
 * reason. The shared consumer reads `choices[0].delta`, which does not exist here.
 *
 * Ported from dsh's `src/accounts/providers/minimax/adapter.js`.
 *
 * @module pi-extension/accounts/providers/minimax/adapter.js
 */

import { AccountError, ACCOUNT_ERROR_CODES } from "../../core/errors.js";
import {
  CHUNK,
  collectImageRefs,
  flattenText,
  normalizeMessages,
  readSse,
  settleStream,
  toAnthropicMessages,
  toAnthropicTools,
} from "../../core/wire.js";
import {
  classifyHttp,
  DEFAULT_CREDENTIAL_REF,
  FALLBACK_MODELS,
  HOSTS,
  mapErrorCode,
  mapStopReason,
  PATHS,
  PROVIDER_ID,
  refuseReason,
  thinkingField,
} from "./product.js";

export { flattenText };

const DEFAULT_FIRST_TOKEN_MS = 120_000;
const DEFAULT_CHUNK_MS = 120_000;

/** A credential row stored for one account. */
export interface StoredCredential {
  access_token?: string;
  refresh_token?: string;
  client_id?: string;
  expires_at?: string;
  [key: string]: unknown;
}

/** The dependencies {@link createMinimaxAdapter} needs. */
export interface MinimaxAdapterDeps {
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
  readImage?: (attachment: unknown) => Promise<{ data: Uint8Array; mediaType: string } | undefined>;
  now?: () => number;
  warn?: (message: string) => void;
}

/** One turn's input. */
export interface MinimaxStreamInput {
  model: string;
  messages: readonly Record<string, unknown>[];
  signal?: AbortSignal;
  tools?: readonly Record<string, unknown>[];
  reasoningEffort?: string;
  maxTokens?: number;
  temperature?: number;
  stop?: string[];
  firstTokenMs?: number;
  chunkMs?: number;
}

/** The adapter this module builds. */
export interface MinimaxAdapter {
  provider: string;
  stream(input: MinimaxStreamInput): AsyncGenerator<Record<string, unknown>>;
  listModels(options?: { signal?: AbortSignal }): Promise<Array<Record<string, unknown>>>;
  refresh(spec: { accountId?: string }): Promise<void>;
}

/** An Anthropic SSE event frame. */
interface AnthropicEvent {
  type?: string;
  index?: number;
  message?: { usage?: Record<string, unknown> };
  content_block?: { type?: string; id?: string; name?: string };
  delta?: {
    type?: string;
    text?: string;
    thinking?: string;
    partial_json?: string;
    stop_reason?: string;
  };
  error?: { message?: string };
  usage?: Record<string, unknown>;
  [key: string]: unknown;
}

/** A tool-use block accumulated during streaming. */
interface ToolUseBlock {
  id?: string;
  name?: string;
  args: string;
}

/** A usage record. */
interface UsageRecord {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_write_input_tokens?: number;
  [key: string]: unknown;
}

/**
 * Create the adapter.
 *
 * @param deps - fetch, credentials, credentialRef, account pool, image reader, clock and warn hook
 */
export function createMinimaxAdapter(deps: MinimaxAdapterDeps): MinimaxAdapter {
  const {
    fetch: fetchImpl,
    credentials,
    credentialRef,
    accountPool,
    readImage,
    now = () => Date.now(),
    warn = () => {},
  } = deps;

  /**
   * Resolve a credential, refreshing once when it looks expired.
   *
   * @param model - the target model
   */
  async function resolve(
    model: string,
  ): Promise<{ entry: Record<string, unknown> | undefined; credential: StoredCredential }> {
    if (accountPool !== undefined) {
      const available = await accountPool.getAvailableAccount(PROVIDER_ID, model);
      if (available !== null && available !== undefined) {
        return { entry: available.entry, credential: available.credential as StoredCredential };
      }
    }
    const stored = await credentials.resolve(credentialRef(DEFAULT_CREDENTIAL_REF));
    if (stored === undefined) {
      throw new AccountError(
        `${PROVIDER_ID}: no usable credential; log in from the channel panel first`,
        ACCOUNT_ERROR_CODES.MISSING_CREDENTIAL,
      );
    }
    try {
      return { entry: undefined, credential: JSON.parse(stored.value) as StoredCredential };
    } catch (error) {
      throw new AccountError(
        `${PROVIDER_ID}: the stored credential is not valid JSON`,
        ACCOUNT_ERROR_CODES.MISSING_CREDENTIAL,
        { cause: error as Error },
      );
    }
  }

  /**
   * Refresh a credential with its refresh-token grant.
   *
   * Unlike the channels that can only probe, this provider has a real refresh endpoint, so
   * this genuinely renews rather than merely checking.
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
    if (typeof parsed.refresh_token !== "string" || parsed.refresh_token.length === 0) {
      throw new AccountError(
        `${PROVIDER_ID}: the credential carries no refresh token`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    }
    const response = await fetchImpl(`${HOSTS.account}${PATHS.token}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: parsed.refresh_token,
        client_id: typeof parsed.client_id === "string" ? parsed.client_id : "",
      }).toString(),
    });
    if (!response.ok) {
      throw new AccountError(
        `${PROVIDER_ID}: refresh failed (${response.status})`,
        ACCOUNT_ERROR_CODES.AUTH,
        { status: response.status },
      );
    }
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof body.access_token !== "string") {
      throw new AccountError(
        `${PROVIDER_ID}: refresh returned no access token`,
        ACCOUNT_ERROR_CODES.AUTH,
      );
    }
    await credentials.set(
      ref,
      JSON.stringify({
        ...parsed,
        access_token: body.access_token,
        ...(typeof body.refresh_token === "string" ? { refresh_token: body.refresh_token } : {}),
        ...(typeof body.expires_in === "number"
          ? { expires_at: new Date(now() + body.expires_in * 1000).toISOString() }
          : {}),
      }),
    );
  }

  /**
   * Run one streaming turn.
   *
   * @param input - the turn's model, messages and options
   */
  async function* stream(input: MinimaxStreamInput): AsyncGenerator<Record<string, unknown>> {
    const { model, signal } = input;
    const entry = FALLBACK_MODELS.find((row) => row.id === model);
    const imageRefs = collectImageRefs(input.messages);

    // Refuse before sending: a stripped image would look like a successful turn in which the
    // model simply ignored the picture.
    const reason = refuseReason(entry, imageRefs.size > 0, readImage !== undefined);
    if (reason !== undefined) {
      throw new AccountError(`${PROVIDER_ID}: ${reason}`, "UNSUPPORTED_CONTENT");
    }

    const inlined = new Map<string, { mediaType: string; data: string }>();
    if (imageRefs.size > 0) {
      for (const id of imageRefs.keys()) {
        const bytes = await readImage!({ attachmentId: id });
        if (bytes === undefined) {
          throw new AccountError(
            `${PROVIDER_ID}: image ${id} could not be inlined; refusing to send a request without it`,
            "UNSUPPORTED_CONTENT",
          );
        }
        // Bare base64, no data: prefix — the Anthropic media block is not a URL.
        inlined.set(id, {
          mediaType: bytes.mediaType,
          data: Buffer.from(bytes.data).toString("base64"),
        });
      }
    }

    const normalized = normalizeMessages(input.messages);
    const body: Record<string, unknown> = {
      model,
      stream: true,
      messages: toAnthropicMessages(normalized.turns, { resolveImage: (id) => inlined.get(id) }),
      ...(normalized.system.length > 0 ? { system: normalized.system.join("\n\n") } : {}),
      ...(input.maxTokens === undefined ? {} : { max_tokens: input.maxTokens }),
      ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
      ...(input.stop === undefined ? {} : { stop_sequences: input.stop }),
      ...(input.tools === undefined ? {} : { tools: toAnthropicTools(input.tools) }),
    };
    const thinking = thinkingField(entry, input.reasoningEffort);
    if (thinking !== undefined) body.thinking = thinking;
    if (
      input.reasoningEffort !== undefined &&
      entry?.effortOptions?.includes(input.reasoningEffort)
    ) {
      body.output_config = { effort: input.reasoningEffort };
    }

    const resolved = await resolve(model);
    let response: Response;
    try {
      response = await fetchImpl(`${HOSTS.api}${PATHS.infer}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${resolved.credential.access_token ?? ""}`,
          "content-type": "application/json",
          accept: "text/event-stream",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal?.aborted === true) {
        throw new AccountError(
          `${PROVIDER_ID}: request aborted`,
          ACCOUNT_ERROR_CODES.ABORTED,
          { cause: error as Error },
        );
      }
      throw new AccountError(
        `${PROVIDER_ID}: transport failure: ${(error as Error)?.message ?? error}`,
        ACCOUNT_ERROR_CODES.TRANSPORT,
        { cause: error as Error },
      );
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      const kind = classifyHttp(response.status);
      throw new AccountError(
        `${PROVIDER_ID}: ${text.trim().slice(0, 400) || `HTTP ${response.status}`} (${response.status}/${kind})`,
        mapErrorCode(response.status, kind),
        { status: response.status },
      );
    }

    yield* consume(response, {
      signal,
      firstTokenMs: input.firstTokenMs ?? DEFAULT_FIRST_TOKEN_MS,
      chunkMs: input.chunkMs ?? DEFAULT_CHUNK_MS,
    });
  }

  /** Context threaded through one successful SSE response. */
  interface MinimaxConsumeContext {
    signal?: AbortSignal;
    firstTokenMs: number;
    chunkMs: number;
  }

  /**
   * Consume the Anthropic event stream.
   *
   * Abort is threaded through `readSse`, which is the fix for the original defect: the
   * reader observes the signal and an idle window, so a cancelled turn stops promptly.
   */
  async function* consume(
    response: Response,
    context: MinimaxConsumeContext,
  ): AsyncGenerator<Record<string, unknown>> {
    const { signal } = context;
    const blocks = new Map<number, ToolUseBlock>();
    let stopReason: string | undefined;
    let sawContent = false;
    let sawToolUse = false;
    let firstFrame = true;
    let usage: UsageRecord = {};
    let usageEmitted = false;
    let terminated = false;

    for await (const frame of readSse(response.body!, {
      signal,
      idleTimeoutMs: firstFrame ? context.firstTokenMs : context.chunkMs,
    })) {
      firstFrame = false;
      let payload: AnthropicEvent;
      try {
        payload = JSON.parse(frame.data) as AnthropicEvent;
      } catch {
        continue;
      }

      if (payload.type === "error") {
        const message =
          typeof payload.error?.message === "string" ? payload.error.message : "upstream error";
        throw new AccountError(
          `${PROVIDER_ID}: ${message}`,
          ACCOUNT_ERROR_CODES.SERVER,
          { status: 200 },
        );
      }

      if (payload.type === "message_start") {
        const startUsage = payload.message?.usage;
        if (startUsage !== undefined) usage = { ...usage, ...startUsage };
        continue;
      }

      if (payload.type === "content_block_start") {
        const block = payload.content_block;
        if (block?.type === "tool_use") {
          blocks.set(payload.index ?? 0, { id: block.id, name: block.name, args: "" });
          sawToolUse = true;
        }
        continue;
      }

      if (payload.type === "content_block_delta") {
        const piece = payload.delta;
        if (
          piece?.type === "text_delta" &&
          typeof piece.text === "string" &&
          piece.text.length > 0
        ) {
          sawContent = true;
          yield { type: CHUNK.TEXT, text: piece.text };
        } else if (
          piece?.type === "thinking_delta" &&
          typeof piece.thinking === "string" &&
          piece.thinking.length > 0
        ) {
          sawContent = true;
          yield { type: CHUNK.REASONING, text: piece.thinking };
        } else if (
          piece?.type === "input_json_delta" &&
          typeof piece.partial_json === "string"
        ) {
          const current = blocks.get(payload.index ?? 0);
          if (current !== undefined) {
            current.args += piece.partial_json;
            yield {
              type: CHUNK.TOOL_DELTA,
              index: payload.index ?? 0,
              argumentsDelta: piece.partial_json,
            };
          }
        }
        continue;
      }

      if (payload.type === "message_delta") {
        if (typeof payload.delta?.stop_reason === "string")
          stopReason = payload.delta.stop_reason;
        if (payload.usage !== undefined) usage = { ...usage, ...payload.usage };
        continue;
      }

      if (payload.type === "message_stop") {
        terminated = true;
        break;
      }
    }

    for (const [, block] of [...blocks.entries()].sort((a, b) => a[0] - b[0])) {
      if (block.name === undefined) continue;
      yield {
        type: CHUNK.TOOL_CALL,
        id: block.id ?? `call_${block.name}_${block.args.length}`,
        name: block.name,
        arguments: block.args,
      };
    }

    // Usage is emitted once at the end: the start event carries only a floor and the delta
    // completes it, so emitting early would report a partial count as final.
    if (
      !usageEmitted &&
      (usage.input_tokens !== undefined || usage.output_tokens !== undefined)
    ) {
      usageEmitted = true;
      const input = typeof usage.input_tokens === "number" ? usage.input_tokens : 0;
      const output = typeof usage.output_tokens === "number" ? usage.output_tokens : 0;
      yield {
        type: CHUNK.USAGE,
        inputTokens: input,
        outputTokens: output,
        ...(typeof usage.cache_read_input_tokens === "number"
          ? { cacheReadTokens: usage.cache_read_input_tokens }
          : {}),
      };
    }

    const settled = settleStream({
      finishReason:
        stopReason === undefined ? undefined : mapStopReason(stopReason, sawToolUse),
      terminated,
      sawContent,
      sawToolCall: sawToolUse,
    });
    yield {
      type: "finish",
      finishReason: settled.finishReason,
      truncated: settled.truncated,
      ...(settled.empty ? { empty: true } : {}),
    };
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
      const response = await fetchImpl(`${HOSTS.api}${PATHS.models}?region=cn&buildEnv=prod`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        signal,
      });
      if (!response.ok) return FALLBACK_MODELS.map((row) => ({ ...row }));
      const body = (await response.json()) as Record<string, unknown>;
      const rows = body?.data ?? body?.models ?? body;
      if (!Array.isArray(rows) || rows.length === 0)
        return FALLBACK_MODELS.map((row) => ({ ...row }));
      return rows
        .map((row: unknown): Record<string, unknown> | undefined => {
          const r = row as { id?: unknown; model?: unknown; display_name?: unknown; limit?: { context?: number; output?: number }; capabilities?: { input_modalities?: unknown[] } };
          const id = typeof r.id === "string" ? r.id : typeof r.model === "string" ? r.model : undefined;
          if (typeof id !== "string" || id.length === 0) return undefined;
          const curated = FALLBACK_MODELS.find((model) => model.id === id);
          const modalities = Array.isArray(r.capabilities?.input_modalities)
            ? r.capabilities.input_modalities
            : undefined;
          return {
            id,
            name:
              typeof r.display_name === "string"
                ? r.display_name
                : (curated?.name ?? id),
            contextWindow:
              typeof r.limit?.context === "number"
                ? r.limit.context
                : (curated?.contextWindow ?? 1_000_000),
            maxTokens:
              typeof r.limit?.output === "number" ? r.limit.output : curated?.maxTokens,
            supportsImage:
              modalities === undefined
                ? curated?.supportsImage === true
                : modalities.includes("image"),
            ...(curated?.thinkingMode === undefined ? {} : { thinkingMode: curated.thinkingMode }),
            ...(curated?.effortOptions === undefined
              ? {}
              : {
                  effortOptions: curated.effortOptions,
                  defaultEffort: curated.defaultEffort,
                }),
          };
        })
        .filter((row): row is Record<string, unknown> => row !== undefined);
    } catch (error) {
      warn(`[${PROVIDER_ID}] model listing failed, using the static table: ${String(error)}`);
      return FALLBACK_MODELS.map((row) => ({ ...row }));
    }
  }

  return { provider: PROVIDER_ID, stream, listModels, refresh };
}
