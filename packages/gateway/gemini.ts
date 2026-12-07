/**
 * Gemini `generateContent` codec for the gateway.
 *
 * Pure, like the Anthropic codec: request in, an OpenAI chat request out; an
 * OpenAI answer in, Gemini's `candidates`/`usageMetadata` shape out. The one
 * detail worth stating is the token split — Gemini reports
 * `promptTokenCount`/`candidatesTokenCount`, where OpenAI reports
 * `prompt_tokens`/`completion_tokens`, and the reasoning count Gemini carries in
 * `thoughtsTokenCount` has to be folded into `candidatesTokenCount` because that
 * is where Gemini counts it, not into a bucket of its own.
 *
 * @module pi-extension/gateway/gemini.js
 */

export interface GeminiRoute {
  method: "list" | "get" | string;
  model: string;
}

const GEMINI_METHODS = [
  "generateContent",
  "streamGenerateContent",
  "countTokens",
];
const CONTROL = /[\u0000-\u001f\u007f\\]/; // eslint-disable-line no-control-regex

function invalid(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

/** `GET /v1beta/models` lists; `/v1|v1beta/models/{model}:{method}` acts. */
export function geminiRoute(path: string): GeminiRoute | undefined {
  if (path === "/v1beta/models") return { method: "list", model: "" };
  const match = /^\/(?:v1beta|v1)\/models\/(.+)$/.exec(path);
  if (match === null) return undefined;
  const rest = match[1];
  const at = rest.lastIndexOf(":");
  const method = at < 0 ? "get" : rest.slice(at + 1);
  if (at >= 0 && !GEMINI_METHODS.includes(method))
    invalid(`unsupported Gemini method "${method}"`);
  let model: string;
  try {
    model = decodeURIComponent(at < 0 ? rest : rest.slice(0, at));
  } catch {
    invalid("model path is not valid percent encoding");
  }
  if (model === "" || CONTROL.test(model)) invalid("model path is invalid");
  return { method, model };
}

export interface GeminiRequest {
  model?: string;
  contents?: any[];
  systemInstruction?: unknown;
  tools?: any[];
  toolConfig?: unknown;
  generationConfig?: Record<string, any>;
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
}

/** Which of a part's data fields it carries, in the order Gemini declares them. */
function imageKinds(part: any): string[] {
  return ["inlineData", "fileData"].filter((key) => part?.[key] !== undefined);
}

/**
 * One image part → the data URL every projector reads.
 *
 * The two spellings differ only in where the bytes come from, so they collapse
 * to one URL; `fields` still rejects a part that carries both, and the media
 * type is checked rather than trusted because Gemini will accept `video/mp4`
 * here and the OpenAI wire will not.
 */
function imageUrl(part: any): string | undefined {
  const inline = part?.inlineData;
  const file = part?.fileData;
  const data = inline ?? file;
  if (data === undefined) return undefined;
  if (
    data.mimeType !== undefined &&
    (typeof data.mimeType !== "string" ||
      !/^image\/[a-z0-9.+-]+$/i.test(data.mimeType))
  ) {
    invalid("only image media is supported");
  }
  if (inline !== undefined) {
    if (typeof data.data !== "string" || data.data === "")
      invalid("inlineData.data must be base64");
    return `data:${data.mimeType ?? "image/png"};base64,${data.data}`;
  }
  try {
    const parsed = new URL(data.fileUri);
    if (!["http:", "https:"].includes(parsed.protocol))
      invalid("fileData requires an HTTP(S) image URI");
    return parsed.href;
  } catch {
    invalid("fileData requires an HTTP(S) image URI");
  }
}

/**
 * Project a Gemini Schema onto the JSON Schema the OpenAI wire speaks.
 *
 * `type` is the only spelling that differs, and only for enums: Gemini declares
 * uppercase members (`STRING`, `OBJECT`) where JSON Schema uses lowercase, so
 * the key is lowered and left alone everywhere else. Two Gemini-only shapes are
 * also folded — `anyOf`/`allOf`/`oneOf` keep their member order, which the
 * OpenAI wire reads positionally, and an enum containing the empty string is
 * dropped: Gemini rejects it with `enum[0]: cannot be empty` while the OpenAI
 * shape tolerated it as "may be blank".
 */
function lowerCaseSchema(value: any): any {
  if (Array.isArray(value)) return value.map(lowerCaseSchema);
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, any> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "type" && typeof child === "string")
      out[key] = child.toLowerCase();
    else if (key === "enum" && Array.isArray(child)) {
      const kept = child.filter((member) => member !== "");
      if (kept.length > 0) out[key] = kept;
    } else out[key] = lowerCaseSchema(child);
  }
  return out;
}

/**
 * Validate a Gemini function declaration and return the parameters the OpenAI
 * wire will accept.
 *
 * A declaration may carry either `parameters` (Gemini's shape, which this
 * function projects) or `parametersJsonSchema` (already JSON Schema, which is
 * passed through untouched) — never both, because sending both would let a
 * caller smuggle a second schema past the projection.
 */
function geminiSchema(tool: any): any {
  if (tool.parametersJsonSchema !== undefined && tool.parameters !== undefined)
    invalid("use one function parameter schema");
  const raw = tool.parametersJsonSchema ?? tool.parameters;
  if (raw !== undefined && (raw === null || typeof raw !== "object"))
    invalid("function parameter schema must be an object");
  if (raw === undefined) return { type: "object", properties: {} };
  return tool.parametersJsonSchema !== undefined
    ? raw
    : lowerCaseSchema(raw);
}

/**
 * Project one Gemini request onto the OpenAI chat wire.
 *
 * `thought` marks reasoning on a model text part and is carried as
 * `reasoning_content` — the one OpenAI field the upstreams read it back from —
 * `functionResponse` becomes a `role:'tool'` answer keyed by the call it answers,
 * and `systemInstruction` moves into the message list exactly as the Anthropic
 * codec moves `system`.
 */
export function fromGeminiRequest(
  body: GeminiRequest,
  model: string,
): OpenAiRequest {
  const out: OpenAiRequest = {
    model,
    system: "",
    messages: [],
    stream: false,
    tools: [],
  };
  const gen = body.generationConfig ?? {};
  if (Number.isFinite(Number(gen.maxOutputTokens)))
    out.max_tokens = Number(gen.maxOutputTokens);
  if (typeof gen.temperature === "number" && Number.isFinite(gen.temperature))
    out.temperature = gen.temperature;
  if (Array.isArray(gen.stopSequences) && gen.stopSequences.length > 0)
    (out as any).stop = gen.stopSequences;
  // Gemini's thinking config is where a caller says how hard to think, and it
  // has two spellings. A *level* is the model's own menu (MINIMAL…HIGH), which
  // maps onto the effort ids the free ladder resolves; a *budget* is a token
  // count, which is bucketed against the same rungs the Anthropic codec uses.
  // Naming one of the two is required — sending both is contradictory, and
  // honouring both would make the result depend on the iteration order.
  const thinking = gen.thinkingConfig;
  if (thinking !== undefined) {
    const level = String(thinking.thinkingLevel ?? "").toUpperCase();
    const budget = thinking.thinkingBudget;
    if (thinking.thinkingLevel !== undefined && budget !== undefined)
      invalid("use one thinking level or budget");
    if (thinking.thinkingLevel !== undefined) {
      const effort: Record<string, string> = {
        MINIMAL: "light",
        LOW: "light",
        MEDIUM: "balanced",
        HIGH: "deep",
      };
      if (effort[level] === undefined)
        invalid("unsupported thinkingLevel");
      (out as any).reasoning_effort = effort[level];
    } else if (budget !== undefined) {
      if (!Number.isSafeInteger(budget) || budget < -1)
        invalid("thinkingBudget must be an integer >= -1");
      // 0 turns thinking off, -1 means "the model decides" (its default rung),
      // and the thresholds are the same round numbers the Anthropic codec
      // buckets against — one ladder, two dialects.
      (out as any).reasoning_effort =
        budget === 0
          ? "disabled"
          : budget === -1
            ? "balanced"
            : budget >= 16384
              ? "deep"
              : budget >= 4096
                ? "balanced"
                : "light";
    }
  }

  const instruction = body.systemInstruction as any;
  const systemParts = Array.isArray(instruction?.parts)
    ? instruction.parts
    : [];
  const systemText = systemParts
    .map((part: any) => String(part?.text ?? ""))
    .filter((text: string) => text !== "")
    .join("\n\n");
  if (systemText !== "") {
    out.system = systemText;
    out.messages.push({ role: "system", content: systemText });
  }

  const pending: { id: string; name: string }[] = [];
  /** Every call id seen so far: a repeat means two calls share one answer. */
  const ids = new Set<string>();
  for (const row of Array.isArray(body.contents) ? body.contents : []) {
    const role = row?.role === "model" ? "assistant" : "user";
    const parts = Array.isArray(row?.parts) ? row.parts : [];
    const content: any[] = [];
    const toolCalls: any[] = [];
    /**
     * Close the row being built. A `functionResponse` ends its own row so the
     * tool answer and the text around it never share one turn, the way a v4
     * history spells them.
     */
    const flush = () => {
      if (content.length === 0) return;
      out.messages.push({ role, content: content.slice() });
      content.length = 0;
    };
    for (const part of parts) {
      // Exactly one data field per part is Gemini's own rule; a part carrying
      // two of them is ambiguous about which the model should read.
      const kinds = [
        "text",
        "inlineData",
        "fileData",
        "functionCall",
        "functionResponse",
      ].filter((key) => part?.[key] !== undefined);
      if (kinds.length !== 1)
        invalid("part must contain exactly one supported data field");
      if (typeof part?.text === "string") {
        content.push({
          __kind:
            part.thought === true && role === "assistant"
              ? "reasoning_content"
              : "text",
          text: part.text,
        });
        continue;
      }
      if (part?.inlineData !== undefined || part?.fileData !== undefined) {
        // A part carrying both an inline payload and a file URI is ambiguous
        // about which bytes the model should see, and Gemini's own validation
        // rejects it — so the projection does too rather than picking one.
        if (imageKinds(part).length !== 1)
          invalid("part must contain exactly one supported data field");
        const url = imageUrl(part);
        if (url !== undefined)
          content.push({ __kind: "image", image_url: { url } });
        continue;
      }
      if (part?.functionCall !== undefined) {
        const call = part.functionCall;
        // The minted id is unique across the whole request, not just this row:
        // a duplicate would make one tool answer keyed to two different calls.
        const id =
          typeof call?.id === "string" && call.id !== ""
            ? call.id
            : `gemini_call_${ids.size}`;
        if (id === "" || ids.has(id))
          invalid("functionCall id must be a unique non-empty string");
        ids.add(id);
        pending.push({ id, name: String(call?.name ?? "") });
        toolCalls.push({
          id,
          type: "function",
          function: {
            name: String(call?.name ?? ""),
            arguments: JSON.stringify(call?.args ?? {}),
          },
        });
        continue;
      }
      if (part?.functionResponse !== undefined) {
        const response = part.functionResponse ?? {};
        // Pair the answer with the call it answers, by name and — when the
        // caller supplied one — by that call's own id, so two calls to the same
        // function are not both answered by whichever result came first.
        const at = pending.findIndex(
          (call) =>
            call.name === String(response.name ?? "") &&
            (response.id === undefined || call.id === response.id),
        );
        // Unlike dsh, an unpaired answer is not refused: the gateway projects
        // one request at a time and has no memory of the turn whose
        // `functionCall` this answers, so refusing would break every client
        // that sends only the newest turn. The answer keeps the caller's own
        // id, or a minted one, rather than being dropped.
        const [matched] = at >= 0 ? pending.splice(at, 1) : [];
        const answerId =
          typeof response.id === "string" && response.id !== ""
            ? response.id
            : (matched?.id ?? `gemini_call_${response.name ?? ""}`);
        // The answer's text plus any images the tool produced, in one row.
        const blocks: any[] = [
          {
            type: "text",
            text:
              typeof response.response === "object" && response.response !== null
                ? JSON.stringify(response.response)
                : String(response.response ?? ""),
          },
        ];
        if (response.parts !== undefined) {
          if (!Array.isArray(response.parts))
            invalid("functionResponse.parts must be an array");
          for (const media of response.parts) {
            if (imageKinds(media).length !== 1)
              invalid("functionResponse part requires one image");
            const url = imageUrl(media);
            if (url !== undefined) blocks.push({ type: "image_url", image_url: { url } });
          }
        }
        flush();
        out.messages.push({
          role: "tool",
          tool_call_id: answerId,
          content: blocks
            .map((block: any) =>
              block.type === "text" ? block.text : "[image]",
            )
            .join("\n"),
        });
      }
    }
    if (role === "assistant") {
      const entry: Record<string, any> = { role: "assistant", content: null };
      const plain = content
        .filter((part) => part.__kind === "text")
        .map((part) => ({ type: "text", text: part.text }));
      const reasoning = content
        .filter((part) => part.__kind === "reasoning_content")
        .map((part) => part.text)
        .join("");
      if (plain.length === 1) entry.content = plain[0].text;
      else if (plain.length > 1) entry.content = plain;
      if (reasoning !== "") entry.reasoning_content = reasoning;
      if (toolCalls.length > 0) entry.tool_calls = toolCalls;
      if (entry.content !== null || toolCalls.length > 0)
        out.messages.push(entry);
      continue;
    }
    if (content.length === 0) continue;
    const wireParts: any[] = [];
    for (const part of content) {
      if (part.__kind === "text")
        wireParts.push({ type: "text", text: part.text });
      else if (part.__kind === "image") wireParts.push(part);
    }
    if (wireParts.length === 1 && wireParts[0].type === "text")
      out.messages.push({ role: "user", content: wireParts[0].text });
    else if (wireParts.length > 0)
      out.messages.push({ role: "user", content: wireParts });
  }

  for (const group of Array.isArray(body.tools) ? body.tools : []) {
    for (const tool of Array.isArray(group?.functionDeclarations)
      ? group.functionDeclarations
      : []) {
      if (typeof tool?.name !== "string" || tool.name === "") continue;
      // A declaration that names a schema twice would let a caller smuggle a
      // second one past the projection, and an empty parameters object is the
      // shape a no-argument function actually has.
      const parameters = geminiSchema(tool);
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
  }
  const config = (body.toolConfig as any)?.functionCallingConfig;
  if (config !== undefined) {
    const allowed = Array.isArray(config.allowedFunctionNames)
      ? config.allowedFunctionNames
      : [];
    if (allowed.length === 1)
      out.tool_choice = { type: "function", function: { name: allowed[0] } };
    else if (config.mode === "ANY" || config.mode === "auto")
      out.tool_choice = "auto";
    else if (config.mode === "NONE") out.tool_choice = "none";
  }
  return out;
}

const GEMINI_FINISH: Record<string, string> = {
  stop: "STOP",
  length: "MAX_TOKENS",
  tool_calls: "STOP",
  content_filter: "SAFETY",
};

export function geminiFinishReason(finish: string | null): string {
  if (finish === null) return "STOP";
  return GEMINI_FINISH[finish] ?? "STOP";
}

/**
 * OpenAI usage → Gemini's `usageMetadata`, in Gemini's own accounting.
 *
 * The four counters are not the OpenAI four: `promptTokenCount` *includes* what
 * the upstream calls a cache read, `thoughtsTokenCount` is the reasoning count
 * OpenAI carries separately, and `candidatesTokenCount` excludes it — Gemini
 * counts the thinking channel on its own, not inside the answer. A port that
 * copied `completion_tokens` straight across would report a candidate count
 * larger than what the answer actually contains, and a `totalTokenCount` that
 * disagrees with the two it is derived from.
 *
 * Both spellings of each count are accepted, so an outcome folded by this
 * module (`outputTokens`) and one folded by the OpenAI side (`completion_tokens`)
 * price identically.
 */
export function geminiUsageMetadata(usage: any): Record<string, any> {
  const row = usage ?? {};
  const prompt =
    row.inputTokens ?? row.prompt_tokens ?? row.input_tokens ?? 0;
  const cached =
    row.cacheReadTokens ?? row.prompt_tokens_details?.cached_tokens ?? 0;
  const output =
    row.outputTokens ?? row.completion_tokens ?? row.output_tokens ?? 0;
  const thoughts =
    row.reasoningTokens ??
    row.reasoning_tokens ??
    row.completion_tokens_details?.reasoning_tokens ??
    0;
  // An input count that never arrived is the prompt count alone: a cached read
  // is part of what was sent, not an addition to it.
  const input = row.inputTokens === undefined ? prompt : prompt + cached;
  return {
    promptTokenCount: input,
    candidatesTokenCount: Math.max(0, output - thoughts),
    totalTokenCount: input + output,
    thoughtsTokenCount: thoughts,
    cachedContentTokenCount: cached,
  };
}

/** The non-streaming `generateContent` response one folded answer becomes. */
export function toGeminiResponse(document: any, model: string) {
  const choice = document?.choices?.[0] ?? {};
  const message = choice.message ?? {};
  const parts: any[] = [];
  if (
    typeof message.reasoning_content === "string" &&
    message.reasoning_content !== ""
  ) {
    parts.push({ text: message.reasoning_content, thought: true });
  }
  if (typeof message.content === "string" && message.content !== "")
    parts.push({ text: message.content });
  for (const call of message.tool_calls ?? []) {
    let args: unknown = {};
    try {
      args = call?.function?.arguments
        ? JSON.parse(call.function.arguments)
        : {};
    } catch {
      args = {};
    }
    parts.push({
      functionCall: {
        id: String(call?.id ?? ""),
        name: String(call?.function?.name ?? ""),
        args,
      },
    });
  }
  if (parts.length === 0) parts.push({ text: "" });
  const usageMetadata = geminiUsageMetadata(document?.usage);
  if ((document?.usage as any)?.savings !== undefined)
    usageMetadata.savings = (document?.usage as any).savings;
  return {
    candidates: [
      {
        content: { role: "model", parts },
        finishReason: geminiFinishReason(choice.finish_reason ?? null),
        index: 0,
      },
    ],
    usageMetadata,
    modelVersion: model,
  };
}

function responseId(): string {
  return `gemini-${Math.random().toString(36).slice(2, 12)}`;
}

/** The SSE frame one streamed Gemini chunk rides in. */
export function geminiStreamFrame(
  candidate: any,
  usage: any,
  model: string,
): string {
  return `data: ${JSON.stringify({ candidates: [candidate], usageMetadata: usage, modelVersion: model })}\n\n`;
}

/**
 * The streaming frame sequence one OpenAI SSE body projects onto.
 *
 * A `text` delta opens a candidate on its first occurrence and every delta rides
 * as one streamed chunk, because Gemini's client re-assembles by concatenation.
 */
export function geminiFrameStream(
  source: ReadableStream<Uint8Array>,
  model: string,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  let finishReason: string | null = null;
  let usage: any = {};
  return new ReadableStream({
    async start(out) {
      let buffer = "";
      const emit = (frame: string) =>
        out.enqueue(new TextEncoder().encode(frame));
      for (;;) {
        const row = await reader.read();
        if (row.done === true) break;
        buffer += decoder.decode(row.value, { stream: true });
        let at = buffer.indexOf("\n\n");
        while (at !== -1) {
          const frame = buffer.slice(0, at);
          buffer = buffer.slice(at + 2);
          at = buffer.indexOf("\n\n");
          for (const line of frame.split("\n")) {
            if (line === "" || line.startsWith(":")) continue;
            const colon = line.indexOf(":");
            if (colon < 0 || line.slice(0, colon) !== "data") continue;
            const payload = line.slice(colon + 1).replace(/^ /, "");
            if (payload.trim() === "" || payload.trim() === "[DONE]") continue;
            let parsed: any;
            try {
              parsed = JSON.parse(payload);
            } catch {
              continue;
            }
            if (parsed?.usage !== undefined && parsed.usage !== null) {
              usage = geminiUsageMetadata(parsed.usage);
            }
            for (const choice of parsed?.choices ?? []) {
              const delta = choice?.delta ?? {};
              if (
                choice?.finish_reason !== undefined &&
                choice.finish_reason !== null
              )
                finishReason = String(choice.finish_reason);
              if (typeof delta.content === "string" && delta.content !== "") {
                emit(
                  geminiStreamFrame(
                    {
                      content: {
                        role: "model",
                        parts: [{ text: delta.content }],
                      },
                      finishReason: undefined,
                      index: 0,
                    },
                    usage,
                    model,
                  ),
                );
              }
              for (const call of delta.tool_calls ?? []) {
                const functionCall = {
                  id: String(call?.id ?? ""),
                  name: String(call?.function?.name ?? ""),
                  args: safeArgs(call?.function?.arguments),
                };
                emit(
                  geminiStreamFrame(
                    {
                      content: { role: "model", parts: [{ functionCall }] },
                      finishReason: undefined,
                      index: 0,
                    },
                    usage,
                    model,
                  ),
                );
              }
            }
          }
        }
      }
      emit(
        geminiStreamFrame(
          {
            content: { role: "model", parts: [] },
            finishReason: geminiFinishReason(finishReason),
            index: 0,
          },
          usage,
          model,
        ),
      );
      out.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
      out.close();
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

function safeArgs(raw: unknown): unknown {
  if (typeof raw !== "string" || raw === "") return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/** Google's error envelope: a status string, not a number. */
export function geminiErrorBody(code: number, message: string) {
  const status: Record<number, string> = {
    400: "INVALID_ARGUMENT",
    401: "UNAUTHENTICATED",
    403: "PERMISSION_DENIED",
    404: "NOT_FOUND",
    405: "UNIMPLEMENTED",
    413: "RESOURCE_EXHAUSTED",
    429: "RESOURCE_EXHAUSTED",
    499: "CANCELLED",
    500: "INTERNAL",
    502: "UNAVAILABLE",
    503: "UNAVAILABLE",
    504: "DEADLINE_EXCEEDED",
  };
  return {
    error: {
      code,
      message: String(message),
      status: status[code] ?? "UNKNOWN",
    },
  };
}
