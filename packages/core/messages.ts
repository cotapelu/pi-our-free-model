/**
 * Harness message vocabulary <-> upstream wire shapes, plus the SSE readers that
 * turn provider events back into harness `StreamChunk`s.
 *
 * Three provider shapes are in play because the free lane is not one API:
 * `chat` (OpenAI Chat Completions), `responses` (OpenAI Responses) and
 * `messages` (Anthropic Messages). Which one a model answers on is fixed by
 * `wireFor` in upstream.ts.
 *
 * Ported from dsh's `src/messages.js`.
 *
 * @module pi-extension/messages.js
 */

import {
  baseModelId,
  restoreToolName,
  toToolDefs,
  needsVision,
} from "./upstream.js";

/** Content types an image lane can carry, matched against the verified media type. */
const IMAGE_MEDIA = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

/** A single block inside a message's content array. */
export interface ContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  arguments?: string | unknown;
  toolCallId?: string;
  isError?: boolean;
  offloaded?: boolean;
  attachment?: { url?: string; [key: string]: unknown } | undefined;
  [key: string]: unknown;
}

/** A harness message: role plus content (string or block list). */
export interface HarnessMessage {
  role: "system" | "developer" | "user" | "assistant" | "tool";
  content: string | ContentBlock[];
  reasoning_content?: string;
  source?: { callId?: string; [key: string]: unknown };
  toolCallId?: string;
  isError?: boolean;
  [key: string]: unknown;
}

/** The shape of a resolved tool result. */
export interface ToolResult {
  callId: string;
  content: ContentBlock[];
  isError: boolean;
}

/** Text of a content block list, joining every text-bearing block. */
function textOf(blocks: readonly ContentBlock[] | undefined): string {
  const parts: string[] = [];
  for (const block of blocks ?? []) {
    if (block.type === "text" && typeof block.text === "string")
      parts.push(block.text);
  }
  return parts.join("\n");
}

/**
 * Normalise a message's content into a block list.
 */
function blocksOf(content: unknown): ContentBlock[] {
  if (typeof content === "string")
    return content === "" ? [] : [{ type: "text", text: content }];
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) => {
        if (typeof part === "string") return { type: "text", text: part };
        const p = part as Record<string, unknown> | undefined;
        if (
          p &&
          (p.type === "text" ||
            p.type === "input_text" ||
            p.type === "output_text")
        )
          return {
            type: "text",
            text: String((p as { text?: unknown }).text ?? ""),
          };
        return p as ContentBlock;
      })
      .filter(
        (block: unknown): block is ContentBlock =>
          block !== null && typeof block === "object",
      );
  }
  return [];
}

function hasBlocks(
  blocks: readonly ContentBlock[] | undefined,
  type: string,
): boolean {
  return Array.isArray(blocks) && blocks.some((block) => block.type === type);
}

/** A user image block's data URL, or undefined when it cannot travel. */
function imageDataUrl(
  block: ContentBlock,
  resolveImage?: (attachment: unknown) => string | undefined,
): string | undefined {
  if (block.offloaded === true) return undefined;
  return (
    resolveImage?.(block.attachment) ??
    (typeof block.attachment?.url === "string"
      ? block.attachment.url
      : undefined)
  );
}

/**
 * The tool results one message carries, in whichever vocabulary the kernel wrote it.
 */
function toolResultsOf(message: unknown): ToolResult[] {
  const m = message as Record<string, unknown> | undefined;
  if (m?.role === "tool") {
    const id = callIdOf(m);
    return id === undefined
      ? []
      : [
          {
            callId: id,
            content: blocksOf(m.content),
            isError: m.isError === true,
          },
        ];
  }
  const out: ToolResult[] = [];
  for (const block of blocksOf(m?.content)) {
    if (block.type !== "tool-result") continue;
    const id = String(
      block.toolCallId ?? (m?.source as { callId?: string } | undefined)?.callId ??
        "",
    );
    if (id === "") continue;
    out.push({
      callId: id,
      content: blocksOf(block.content),
      isError: block.isError === true,
    });
  }
  return out;
}

function callIdOf(message: Record<string, unknown>): string | undefined {
  const id = String(
    message.toolCallId ?? (message.source as { callId?: string } | undefined)?.callId ?? "",
  );
  return id === "" ? undefined : id;
}

/**
 * Drop tool calls that were never answered, and answers with no call.
 */
export function repairToolPairing(
  messages: readonly HarnessMessage[] | undefined,
): HarnessMessage[] {
  const list = messages ?? [];
  const answered = new Set<string>();
  for (const message of list) {
    for (const result of toolResultsOf(message)) answered.add(result.callId);
  }

  const keptCalls = new Set<string>();
  const out: HarnessMessage[] = [];
  for (const message of list) {
    const results = toolResultsOf(message);
    if (results.length > 0) {
      if (message.role === "tool") {
        if (keptCalls.has(results[0].callId)) out.push(message);
        continue;
      }
      const kept = new Set(
        results
          .filter((result) => keptCalls.has(result.callId))
          .map((result) => result.callId),
      );
      const blocks = blocksOf(message.content);
      const rest = blocks.filter(
        (block) =>
          block.type !== "tool-result" ||
          kept.has(
            String(
              block.toolCallId ??
                (message.source as { callId?: string } | undefined)?.callId ??
                "",
            ),
          ),
      );
      if (rest.length === blocks.length) out.push(message);
      else if (rest.length > 0)
        out.push({ ...message, content: rest });
      continue;
    }
    if (message.role === "tool") continue;
    if (message.role !== "assistant") {
      out.push(message);
      continue;
    }
    const blocks = blocksOf(message.content);
    const toolBlocks = blocks.filter((block) => block.type === "tool-call");
    const calls = toolBlocks.filter(
      (block) =>
        answered.has(String(block.id ?? "")) && String(block.name ?? "") !== "",
    );
    for (const call of calls) keptCalls.add(String(call.id));
    if (calls.length === toolBlocks.length) {
      if (
        calls.length > 0 ||
        blocks.some((block) => block.type === "text" && block.text)
      )
        out.push(message);
      continue;
    }
    if (calls.length === 0) {
      if (blocks.some((block) => block.type === "text" && block.text)) {
        out.push({
          ...message,
          content: blocks.filter((block) => block.type !== "tool-call"),
        });
      }
      continue;
    }
    out.push({
      ...message,
      content: blocks.filter(
        (block) =>
          block.type !== "tool-call" ||
          calls.some((c) => c.id === block.id),
      ),
    });
  }

  return out;
}

/**
 * Project harness messages onto OpenAI Chat Completions.
 */
export function toChatMessages(
  messages: readonly HarnessMessage[] | undefined,
  resolveImage?: (attachment: unknown) => string | undefined,
  warnings?: string[],
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const followUp: unknown[] = [];
  const flushFollowUp = () => {
    if (followUp.length > 0)
      out.push({ role: "user", content: followUp.splice(0) });
  };
  for (const message of messages ?? []) {
    const results = toolResultsOf(message);
    if (results.length === 0) flushFollowUp();
    let blocks = blocksOf(message.content);
    if (results.length > 0) {
      for (const result of results) {
        const images: unknown[] = [];
        for (const block of result.content) {
          if (block.type !== "image") continue;
          const url = imageDataUrl(block, resolveImage);
          if (url !== undefined)
            images.push({ type: "image_url", image_url: { url } });
          else if (warnings) warnings.push("image-dropped");
        }
        const text = textOf(result.content);
        out.push({
          role: "tool",
          tool_call_id: result.callId,
          content:
            text ||
            (images.length > 0 ? "(see attached image)" : "(no output)"),
        });
        if (images.length > 0) {
          followUp.push(
            {
              type: "text",
              text: `The result of tool call ${result.callId} is ${images.length} image(s), attached below.`,
            },
            ...images,
          );
        }
      }
      blocks = blocks.filter((block) => block.type !== "tool-result");
    }
    switch (message.role) {
      case "system":
      case "developer": {
        const text = textOf(blocks);
        if (text) out.push({ role: "system", content: text });
        break;
      }
      case "user": {
        const parts: unknown[] = [];
        for (const block of blocks) {
          if (block.type === "text" && block.text)
            parts.push({ type: "text", text: block.text });
          else if (block.type === "image") {
            const url = imageDataUrl(block, resolveImage);
            if (url !== undefined)
              parts.push({ type: "image_url", image_url: { url } });
            else if (warnings) warnings.push("image-dropped");
          }
        }
        if (parts.length === 0) {
          const fallback = textOf(blocks);
          if (fallback) out.push({ role: "user", content: fallback });
          break;
        }
        if (results.length > 0) followUp.push(...parts);
        else
          out.push({
            role: "user",
            content:
              parts.length === 1 && (parts[0] as { type: string }).type === "text"
                ? (parts[0] as { type: string; text: string }).text
                : parts,
          });
        break;
      }
      case "assistant": {
        const text = textOf(blocks);
        const calls: unknown[] = [];
        for (const block of blocks) {
          if (block.type === "tool-call") {
            calls.push({
              id: String(block.id ?? ""),
              type: "function",
              function: {
                name: String(block.name ?? ""),
                arguments:
                  typeof block.arguments === "string"
                    ? block.arguments
                    : "{}",
              },
            });
          }
        }
        if (!text && calls.length === 0) break;
        const entry: Record<string, unknown> = {
          role: "assistant",
          content: text || null,
        };
        if (typeof message.reasoning_content === "string")
          entry.reasoning_content = message.reasoning_content;
        if (calls.length > 0) entry.tool_calls = calls;
        out.push(entry);
        break;
      }
      case "tool":
        break;
      default:
        break;
    }
  }
  flushFollowUp();
  return out;
}

/** A Claude `image` block from a resolved image URL, or undefined when it cannot travel. */
function claudeImageBlock(
  url: string | undefined,
  warnings?: string[],
):
  | {
      type: string;
      source: { type: string; media_type: string; data: string };
    }
  | undefined {
  if (url === undefined) {
    if (warnings) warnings.push("image-dropped");
    return undefined;
  }
  const comma = String(url).indexOf(",");
  const head = comma === -1 ? "" : String(url).slice(0, comma);
  const media = head.match(/data:([^;]+)/)?.[1];
  if (media === undefined || !IMAGE_MEDIA.has(media)) {
    if (warnings) warnings.push("image-dropped");
    return undefined;
  }
  return {
    type: "image",
    source: {
      type: "base64",
      media_type: media,
      data: String(url).slice(comma + 1),
    },
  };
}

/** Project harness messages onto the Anthropic Messages shape. */
export function toClaudeMessages(
  messages: readonly HarnessMessage[] | undefined,
  resolveImage?: (attachment: unknown) => string | undefined,
  warnings?: string[],
): { system: string | undefined; messages: Record<string, unknown>[] } {
  const out: Record<string, unknown>[] = [];
  let systemText = "";
  const push = (role: string, blocks: unknown[]) => {
    const previous = out[out.length - 1];
    if (previous?.role === role)
      (previous.content as unknown[]).push(...blocks);
    else out.push({ role, content: [...blocks] });
  };
  for (const message of messages ?? []) {
    const results = toolResultsOf(message);
    if (message.role === "system" || message.role === "developer") {
      const text = textOf(blocksOf(message.content));
      if (text) systemText = systemText ? `${systemText}\n\n${text}` : text;
      continue;
    }
    if (results.length > 0) {
      const lead: unknown[] = [];
      for (const result of results) {
        const inner: unknown[] = [];
        for (const block of result.content) {
          if (block.type === "text" && block.text)
            inner.push({ type: "text", text: block.text });
          else if (block.type === "image") {
            const image = claudeImageBlock(
              imageDataUrl(block, resolveImage),
              warnings,
            );
            if (image !== undefined) inner.push(image);
          }
        }
        lead.push({
          type: "tool_result",
          tool_use_id: result.callId,
          content:
            inner.length > 0 ? inner : [{ type: "text", text: "(no output)" }],
          is_error: result.isError,
        });
      }
      push("user", lead);
      if (message.role === "tool") continue;
    }
    const blocks = blocksOf(message.content).filter(
      (block) => block.type !== "tool-result",
    );
    const content: unknown[] = [];
    for (const block of blocks) {
      if (block.type === "text" && block.text)
        content.push({ type: "text", text: block.text });
      else if (block.type === "tool-call") {
        let input: unknown = {};
        try {
          input = JSON.parse(
            typeof block.arguments === "string"
              ? block.arguments
              : "{}",
          );
        } catch {
          input = {};
        }
        content.push({
          type: "tool_use",
          id: String(block.id ?? ""),
          name: String(block.name ?? ""),
          input,
        });
      } else if (block.type === "image") {
        const image = claudeImageBlock(
          imageDataUrl(block, resolveImage),
          warnings,
        );
        if (image !== undefined) content.push(image);
      }
    }
    if (content.length === 0) continue;
    push(
      message.role === "assistant" ? "assistant" : "user",
      content,
    );
  }
  return { system: systemText || undefined, messages: out };
}

/** Project harness messages onto the OpenAI Responses input item list. */
export function toResponseInput(
  messages: readonly HarnessMessage[] | undefined,
  resolveImage?: (attachment: unknown) => string | undefined,
  warnings?: string[],
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const followUp: unknown[] = [];
  const flushFollowUp = () => {
    if (followUp.length > 0)
      out.push({ type: "message", role: "user", content: followUp.splice(0) });
  };
  for (const message of messages ?? []) {
    const results = toolResultsOf(message);
    if (results.length === 0) flushFollowUp();
    if (results.length > 0) {
      for (const result of results) {
        const images: unknown[] = [];
        for (const block of result.content) {
          if (block.type !== "image") continue;
          const url = imageDataUrl(block, resolveImage);
          if (url !== undefined)
            images.push({ type: "input_image", image_url: url });
          else if (warnings) warnings.push("image-dropped");
        }
        const text = textOf(result.content);
        out.push({
          type: "function_call_output",
          call_id: result.callId,
          output:
            text ||
            (images.length > 0 ? "(see attached image)" : "(no output)"),
        });
        if (images.length > 0) {
          followUp.push(
            {
              type: "input_text",
              text: `The result of tool call ${result.callId} is ${images.length} image(s), attached below.`,
            },
            ...images,
          );
        }
      }
    }
    if (message.role === "tool") continue;
    const blocks = blocksOf(message.content).filter(
      (block) => block.type !== "tool-result",
    );
    if (message.role === "system" || message.role === "developer") {
      const text = textOf(blocks);
      if (text)
        out.push({
          type: "message",
          role: "system",
          content: [{ type: "input_text", text }],
        });
      continue;
    }
    if (message.role === "assistant") {
      const text = textOf(blocks);
      if (text)
        out.push({
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text }],
        });
      for (const block of blocks) {
        if (block.type === "tool-call") {
          out.push({
            type: "function_call",
            call_id: String(block.id ?? ""),
            name: String(block.name ?? ""),
            arguments:
              typeof block.arguments === "string"
                ? block.arguments
                : "{}",
          });
        }
      }
      continue;
    }
    const parts: unknown[] = [];
    for (const block of blocks) {
      if (block.type === "text" && block.text)
        parts.push({ type: "input_text", text: block.text });
      else if (block.type === "image") {
        const url = imageDataUrl(block, resolveImage);
        if (url !== undefined)
          parts.push({ type: "input_image", image_url: url });
        else if (warnings) warnings.push("image-dropped");
      }
    }
    if (parts.length > 0) {
      if (results.length > 0) followUp.push(...parts);
      else out.push({ type: "message", role: "user", content: parts });
    }
  }
  flushFollowUp();
  return out;
}

export { baseModelId, restoreToolName, toToolDefs, needsVision };
