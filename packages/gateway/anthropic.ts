/**
 * Anthropic Messages codec for the gateway: request translation and the named
 * event frames an Anthropic client reads.
 *
 * Pure by construction — no sockets, no timers, no filesystem. Both upstreams
 * answer on the OpenAI chat wire, so an Anthropic-shaped turn is *translated*
 * rather than natively served: the request is projected onto OpenAI messages and
 * the answer is projected back onto Anthropic's event vocabulary. What that
 * costs is the two things a projection cannot carry faithfully — `system` has to
 * move into the message list, and Anthropic's `input_json_delta` accumulation is
 * synthesized from the OpenAI `arguments` string — and what it buys is the
 * protocol Claude Code actually speaks.
 *
 * @module pi-extension/gateway/anthropic.js
 */

export interface AnthropicToolUse {
  id: string;
  name: string;
  input: unknown;
}

export interface AnthropicRequest {
  model?: string;
  system?: unknown;
  messages?: any[];
  max_tokens?: number;
  temperature?: number;
  stream?: boolean;
  tools?: any[];
  tool_choice?: unknown;
  thinking?: unknown;
}

export interface OpenAiRequest {
  model: string;
  system: string;
  messages: any[];
  max_tokens?: number;
  temperature?: number;
  stream: boolean;
  tools: any[];
  tool_choice?: unknown;
  /** The effort id a `thinking` block asked for; see {@link reasoningEffortFor}. */
  reasoning_effort?: string;
}

function isObject(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Thinking-budget buckets, chosen against `src/effort.js`'s free ladder:
 * `light` caps generation at 2048 tokens, `balanced` at 8192, and `deep` has no
 * rung of its own (the model's full capacity). A budget under half the balanced
 * rung asks for less deliberation than balanced provides, so it becomes
 * `light`; one at or above twice the balanced rung exceeds every rung and
 * becomes `deep`. The thresholds are deliberately round numbers, not the rungs
 * themselves: a caller sending exactly 8192 means "the default", not "deep".
 */
const BALANCED_AT = 4096;
const DEEP_AT = 16384;

/**
 * Anthropic `thinking` → the effort id `src/effort.js` resolves.
 *
 * The returned ids are the free ladder's real rungs (`light`, `balanced`,
 * `deep`), not decorative adjectives: `resolveLevel` silently falls back to
 * `balanced` for any id it does not know, so an invented level would be a
 * budget that never reaches the wire. `disabled` is the one off spelling
 * effort.js declares (its level-name table maps `disabled` to "Off"); a
 * free-lane model has no off rung — that lane cannot switch thinking off at
 * all — so there it resolves to the model's default, while a model that
 * declares the level gets its off patch.
 */
export function reasoningEffortFor(thinking: unknown): string | undefined {
  if (!isObject(thinking)) return undefined;
  if (thinking.type === "disabled") return "disabled";
  if (thinking.type !== "enabled") return undefined;
  const budget = number(thinking.budget_tokens);
  if (budget !== undefined && budget >= DEEP_AT) return "deep";
  if (budget !== undefined && budget >= BALANCED_AT) return "balanced";
  return "light";
}

/**
 * One Anthropic image source → an attachment block.
 *
 * The attachment carries the data URL in `url` (what every projector reads) and
 * the same URL as `attachmentId` for the base64 case — the harness's attachment
 * identity — while a remote URL gets the short `url:`-prefixed key
 * `fromOpenAiMessages` already mints, because the full URL can be arbitrarily
 * long and is not an id. `bytes`/`width`/`height` stay 0: the caller's base64
 * payload is not decoded here (that would mean a decoder and a buffer copy in a
 * pure codec), and a URL's size is unknown until it is fetched.
 */
export function harnessImage(source: unknown):
  | {
      type: "image";
      attachment: {
        attachmentId: string;
        mediaType: string;
        bytes: number;
        width: number;
        height: number;
        url: string;
      };
    }
  | undefined {
  if (!isObject(source)) return undefined;
  if (
    source.type === "base64" &&
    typeof source.data === "string" &&
    source.data !== ""
  ) {
    const mediaType =
      typeof source.media_type === "string" && source.media_type !== ""
        ? source.media_type
        : "image/png";
    const url = `data:${mediaType};base64,${source.data}`;
    return {
      type: "image",
      attachment: {
        attachmentId: url,
        mediaType,
        bytes: 0,
        width: 0,
        height: 0,
        url,
      },
    };
  }
  if (
    source.type === "url" &&
    typeof source.url === "string" &&
    source.url !== ""
  ) {
    return {
      type: "image",
      attachment: {
        attachmentId: `url:${source.url.slice(0, 64)}`,
        mediaType: "image/png",
        bytes: 0,
        width: 0,
        height: 0,
        url: source.url,
      },
    };
  }
  return undefined;
}

/** A `tool_result` body (string or block list) → content blocks. */
export function toolResultBlocks(content: unknown): any[] {
  if (typeof content === "string")
    return content === "" ? [] : [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  const out: any[] = [];
  for (const block of content) {
    if (
      isObject(block) &&
      block.type === "text" &&
      typeof block.text === "string" &&
      block.text !== ""
    ) {
      out.push({ type: "text", text: block.text });
    } else if (isObject(block) && block.type === "image") {
      const image = harnessImage(block.source);
      if (image !== undefined) out.push(image);
    }
  }
  return out;
}

/**
 * An assistant turn's blocks.
 *
 * `thinking` is kept as a `reasoning` block because that is the harness's own
 * spelling for streamed thinking (see `readStream`'s `block-end` chunks) and
 * because every projector — `toChatMessages`, `toClaudeMessages`,
 * `toResponseInput` — drops reasoning blocks on the way upstream. Keeping them
 * therefore cannot replay prior thinking to the provider or trip a wire that
 * rejects it, while dropping them would erase a turn's reasoning from anything
 * that inspects the harness history.
 *
 * `redacted_thinking` is dropped instead of being mapped to an empty reasoning
 * block: its `data` is opaque ciphertext bound to the account that produced it,
 * the same class of payload the Responses projector refuses to echo for
 * encrypted reasoning items, and this codec cannot tell a valid blob from a
 * stale one.
 */
export function assistantBlocks(blocks: unknown): any[] {
  const content: any[] = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (!isObject(block)) continue;
    if (block.type === "text") {
      if (typeof block.text === "string" && block.text !== "")
        content.push({ type: "text", text: block.text });
      continue;
    }
    if (block.type === "tool_use") {
      content.push({
        type: "tool-call",
        id: String(block.id ?? ""),
        name: String(block.name ?? ""),
        arguments: JSON.stringify(block.input ?? {}),
      });
      continue;
    }
    if (
      block.type === "thinking" &&
      typeof block.thinking === "string" &&
      block.thinking !== ""
    ) {
      content.push({ type: "reasoning", text: block.thinking });
    }
  }
  return content;
}

const IMAGE_MEDIA = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let out = "";
  for (const block of content) {
    if (typeof block?.text === "string") out += block.text;
  }
  return out;
}

function blocksOf(content: unknown): any[] {
  if (typeof content === "string")
    return content === "" ? [] : [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  return content
    .map((part) =>
      typeof part === "string" ? { type: "text", text: part } : part,
    )
    .filter(Boolean);
}

function mediaOf(
  dataUrl: string,
): { mediaType: string; data: string } | undefined {
  const comma = String(dataUrl).indexOf(",");
  if (comma < 0) return undefined;
  const head = String(dataUrl).slice(0, comma);
  const mediaType = /^data:([^;]+)/.exec(head)?.[1];
  if (mediaType === undefined || !IMAGE_MEDIA.has(mediaType)) return undefined;
  return { mediaType, data: String(dataUrl).slice(comma + 1) };
}

function flattenSystem(system: unknown): string {
  if (typeof system === "string") return system;
  if (!Array.isArray(system)) return "";
  return system
    .filter((block) => typeof block?.text === "string" && block.text !== "")
    .map((block) => block.text)
    .join("\n\n");
}

/**
 * Project one Anthropic request onto the OpenAI chat wire.
 *
 * `tool_result` becomes a `role:'tool'` message keyed by the call it answers,
 * `thinking` becomes nothing (both projectors drop reasoning on the way upstream,
 * and echoing account-bound ciphertext back would be a guaranteed refusal), and
 * `redacted_thinking` is dropped for the same reason.
 */
export function fromAnthropicRequest(body: AnthropicRequest): OpenAiRequest {
  const system = flattenSystem(body.system);
  const out: OpenAiRequest = {
    model: String(body.model ?? ""),
    system,
    messages: [],
    stream: body.stream === true,
    tools: [],
  };
  if (system !== "") out.messages.push({ role: "system", content: system });
  // A non-positive ceiling is "no ceiling" to the adapter (`usableTokens`),
  // so it is reported as unset rather than passed along as 0.
  const maxTokens = number(body.max_tokens);
  if (maxTokens !== undefined && maxTokens > 0) out.max_tokens = maxTokens;
  if (typeof body.temperature === "number" && Number.isFinite(body.temperature))
    out.temperature = body.temperature;
  // The `thinking` block is the only place a Claude client says how hard to
  // think; without this mapping a request that asks for a deep budget arrives
  // as the lane's default and the caller's setting is silently ignored.
  const effort = reasoningEffortFor(body.thinking);
  if (effort !== undefined) out.reasoning_effort = effort;

  for (const rawMessage of Array.isArray(body.messages) ? body.messages : []) {
    const role = rawMessage?.role === "assistant" ? "assistant" : "user";
    const blocks = blocksOf(rawMessage?.content);
    const toolUses = blocks.filter(
      (block) => block?.type === "tool_use",
    ) as AnthropicToolUse[];
    const toolResults = blocks.filter((block) => block?.type === "tool_result");
    if (role === "assistant") {
      // Through the harness projection first, so the rules that decide what an
      // assistant turn *is* (text, tool-call, reasoning, and
      // `redacted_thinking` dropped) live in one place rather than being
      // re-derived here. Reasoning is then dropped on the way to the OpenAI
      // wire, the same way every projector drops it.
      const projected = assistantBlocks(blocks);
      const text = projected
        .filter((block) => block.type === "text")
        .map((block) => String(block.text ?? ""))
        .join("");
      const calls = projected.filter((block) => block.type === "tool-call");
      const entry: Record<string, any> = {
        role: "assistant",
        content: text === "" ? null : text,
      };
      if (calls.length > 0) {
        entry.tool_calls = calls.map((block: any, index: number) => ({
          id: String(block.id ?? `call_${index}`),
          type: "function",
          function: {
            name: String(block.name ?? ""),
            arguments: JSON.stringify(block.arguments ?? ""),
          },
        }));
      }
      out.messages.push(entry);
      continue;
    }

    for (const block of toolResults) {
      // One row per result, the way a v4 history spells them: a turn carrying
      // three tool results must not arrive upstream as one merged row.
      const callId = String(block.tool_use_id ?? "");
      const text = toolResultBlocks(block.content)
        .map((part: any) => String(part.text ?? ""))
        .join("\n");
      out.messages.push({
        role: "tool",
        tool_call_id: callId,
        content: text === "" ? "(no output)" : text,
      });
    }
    const parts: any[] = [];
    for (const block of blocks) {
      if (
        block?.type === "text" &&
        typeof block.text === "string" &&
        block.text !== ""
      )
        parts.push({ type: "text", text: block.text });
      else if (block?.type === "image") {
        // The same attachment identity the harness shape uses, so the id a
        // remote image gets is stable across both projections.
        const image = harnessImage(block.source);
        if (image !== undefined)
          parts.push({ type: "image_url", image_url: { url: image.attachment.url } });
      }
    }
    if (parts.length > 0) {
      out.messages.push({
        role: "user",
        content:
          parts.length === 1 && parts[0].type === "text"
            ? parts[0].text
            : parts,
      });
    }
  }

  for (const tool of Array.isArray(body.tools) ? body.tools : []) {
    if (typeof tool?.name !== "string" || tool.name === "") continue;
    const parameters =
      tool.input_schema && typeof tool.input_schema === "object"
        ? tool.input_schema
        : { type: "object", properties: {} };
    out.tools.push({
      type: "function",
      function: {
        name: tool.name,
        description:
          typeof tool.description === "string" ? tool.description : "",
        parameters,
      },
    });
  }
  return out;
}

const STOP_REASON: Record<string, string> = {
  stop: "end_turn",
  length: "max_tokens",
  tool_calls: "tool_use",
  function_call: "tool_use",
  content_filter: "refusal",
};

export function anthropicStopReason(finish: string | null): string {
  if (finish === null) return "end_turn";
  return STOP_REASON[finish] ?? "end_turn";
}

let messageCounter = 0;

function nextMessageId(): string {
  messageCounter += 1;
  const stamp = Date.now().toString(36);
  const tail = messageCounter.toString(36).padStart(3, "0");
  return `msg_${stamp}${tail}`;
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** The non-streaming message one folded OpenAI answer becomes. */
export function toAnthropicMessage(
  document: any,
  model: string,
  includeReasoning: boolean,
) {
  const choice = document?.choices?.[0] ?? {};
  const message = choice.message ?? {};
  const content: any[] = [];
  if (
    includeReasoning &&
    typeof message.reasoning_content === "string" &&
    message.reasoning_content !== ""
  ) {
    content.push({
      type: "thinking",
      thinking: message.reasoning_content,
      signature: "",
    });
  }
  if (typeof message.content === "string" && message.content !== "")
    content.push({ type: "text", text: message.content });
  for (const [index, call] of (message.tool_calls ?? []).entries()) {
    let input: unknown = {};
    try {
      input = call?.function?.arguments
        ? JSON.parse(call.function.arguments)
        : {};
    } catch {
      input = {};
    }
    content.push({
      type: "tool_use",
      id: String(call?.id ?? `call_${index}`),
      name: String(call?.function?.name ?? ""),
      input,
    });
  }
  if (content.length === 0) content.push({ type: "text", text: "" });
  const usage = document?.usage ?? {};
  const outUsage: Record<string, any> = {
    input_tokens: usage.prompt_tokens ?? 0,
    output_tokens:
      usage.completion_tokens ??
      Math.max(
        1,
        estimateTokens(String(document?.choices?.[0]?.message?.content ?? "")),
      ),
  };
  if (usage.savings !== undefined) outUsage.savings = usage.savings;
  return {
    id: nextMessageId(),
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: anthropicStopReason(choice.finish_reason ?? null),
    stop_sequence: null,
    usage: outUsage,
  };
}

/** One `event: <name>\ndata: <json>\n\n` frame. */
export function anthropicFrame(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** The opening frame every Anthropic stream sends before any content. */
export function messageStartFrame(message: any): string {
  return anthropicFrame("message_start", { type: "message_start", message });
}

export function contentBlockStart(index: number, block: any): string {
  return anthropicFrame("content_block_start", {
    type: "content_block_start",
    index,
    content_block: block,
  });
}

export function textDeltaFrame(index: number, text: string): string {
  return anthropicFrame("content_block_delta", {
    type: "content_block_delta",
    index,
    delta: { type: "text_delta", text },
  });
}

export function inputJsonDeltaFrame(index: number, partial: string): string {
  return anthropicFrame("content_block_delta", {
    type: "content_block_delta",
    index,
    delta: { type: "input_json_delta", partial_json: partial },
  });
}

export function thinkingDeltaFrame(index: number, thinking: string): string {
  return anthropicFrame("content_block_delta", {
    type: "content_block_delta",
    index,
    delta: { type: "thinking_delta", thinking },
  });
}

export function contentBlockStopFrame(index: number): string {
  return anthropicFrame("content_block_stop", {
    type: "content_block_stop",
    index,
  });
}

export function messageDeltaFrame(
  stopReason: string,
  outputTokens: number,
): string {
  return anthropicFrame("message_delta", {
    type: "message_delta",
    delta: { stop_reason: stopReason, stop_sequence: null },
    usage: { output_tokens: outputTokens },
  });
}

export function messageStopFrame(): string {
  return anthropicFrame("message_stop", { type: "message_stop" });
}

export function anthropicErrorFrame(
  message: string,
  type = "api_error",
): string {
  return anthropicFrame("error", { type: "error", error: { type, message } });
}

/**
 * A local `count_tokens` estimate: one token per four characters, a flat cost per
 * image because a base64 payload carries no dimensions to price, and framing
 * overhead so an empty body still answers non-zero (a client that divides by the
 * count must not see 0).
 */
export function countTokensEstimate(body: AnthropicRequest): number {
  const CHARS_PER_TOKEN = 4;
  const IMAGE_TOKENS = 1024;
  const TOOL_FRAME_TOKENS = 8;
  const BASE_TOKENS = 16;
  let total = BASE_TOKENS + estimateTokens(flattenSystem(body.system) ?? "");
  for (const message of Array.isArray(body.messages) ? body.messages : []) {
    for (const block of blocksOf(message?.content)) {
      if (block?.type === "tool_use")
        total +=
          TOOL_FRAME_TOKENS + estimateTokens(JSON.stringify(block.input ?? {}));
      else if (block?.type === "tool_result")
        total += estimateTokens(textOf(block.content));
      else if (block?.type === "image") total += IMAGE_TOKENS;
      else if (typeof block?.text === "string")
        total += estimateTokens(block.text);
    }
  }
  for (const tool of Array.isArray(body.tools) ? body.tools : []) {
    total += TOOL_FRAME_TOKENS + estimateTokens(JSON.stringify(tool ?? {}));
  }
  return total;
}
