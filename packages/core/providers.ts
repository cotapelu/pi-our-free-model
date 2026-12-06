/**
 * Provider registry for the aggregate lane — ported from dsh's
 * `src/providers/index.js`.
 *
 * The provider already owns three model lanes whose ids it mints itself: the
 * anonymous free lane, the EAC co-paid lane and the Kilo channel. This module
 * adds a fourth, orthogonal namespace — upstream providers a user reaches with
 * their own key, or no credential when the provider declares keyless access.
 * The data lives in `registry.json` so a provider can be added, corrected or
 * dropped in one diffable file; nothing here reaches the network.
 *
 * Composite ids are `provider/model`, e.g.
 * `nvidia_nim/nvidia/nemotron-3-super-120b-a12b` (model ids may themselves
 * contain slashes — `openai/gpt-oss-20b` is one model). Registry provider ids
 * never collide with the ids the other lanes mint: the free lane's ids carry no
 * slash, and the channel lanes' `org/model` rows are routed by their `channel`
 * field before any parsing.
 *
 * `registry.json` is read with `node:fs` rather than an import attribute: the
 * assertion keyword for JSON modules changed between the Node lines this
 * package supports (`assert` was replaced by `with`), and a plain parse at
 * module load is the one form every supported line accepts — the same reason
 * `gateway/store.ts` parses JSON by hand. That is also why the file has to be
 * copied next to the compiled module by `scripts/copy-registry.mjs`.
 *
 * @module pi-extension/packages/core/providers.js
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeniedChannel } from "./magpie-policy.js";

/** The three wire formats the registry can name. */
export const FORMAT_VALUES = Object.freeze([
  "openai-chat",
  "openai-responses",
  "anthropic-messages",
] as const);

/** How a provider authenticates; local endpoints may also require an API key. */
export const AUTH_KINDS = Object.freeze([
  "apiKey",
  "none",
  "oauth",
  "adc",
] as const);

/**
 * Category values in the order `registry.json` sorts by (alphabetical, so a
 * regenerated file diffs only where the data changed). A picker is free to rank
 * them differently for display.
 */
export const CATEGORY_VALUES = Object.freeze([
  "apikey",
  "free",
  "free-tier",
  "local",
  "oauth",
] as const);

export type ProviderFormat = (typeof FORMAT_VALUES)[number];
export type AuthKind = (typeof AUTH_KINDS)[number];
export type ProviderCategory = (typeof CATEGORY_VALUES)[number];

/** One registry row, as `registry.json` spells it. */
export type ProviderModel = {
  id: string;
  name?: string;
  contextWindow?: number | null;
  vision?: boolean | null;
  reasoning?: boolean | null;
  [key: string]: unknown;
};

export type Provider = {
  id: string;
  name?: string;
  website?: string;
  notes?: string;
  category?: string;
  format?: ProviderFormat | string;
  baseUrl?: string;
  modelsUrl?: string;
  models: ProviderModel[];
  headers?: Record<string, string>;
  local?: boolean;
  source?: string;
  sourceUrl?: string;
  auth: { kind: AuthKind | string; env?: string; url?: string };
  [key: string]: unknown;
};

/** Where the compiled registry lives, resolved next to this module. */
const REGISTRY_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "provider",
  "registry.json",
);

/**
 * The registry file's path, resolved the same way this module resolves it.
 *
 * `plugins.ts` reads the same file to project a channel listing, and the two
 * must never disagree about where the data is: a copy in one place and a read
 * in the other is how a settings page ends up advertising rows the lane cannot
 * dial.
 */
export function registryJsonPath(): string {
  return REGISTRY_FILE;
}

/** Freeze the shared data so one caller cannot hand another a mutated record. */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  for (const child of Object.values(value as Record<string, unknown>))
    deepFreeze(child);
  return Object.freeze(value);
}

function readRegistry(): Provider[] {
  const rows = JSON.parse(fs.readFileSync(REGISTRY_FILE, "utf8"));
  if (!Array.isArray(rows))
    throw new Error("provider registry is not an array");
  return rows as Provider[];
}

/** The parsed `registry.json` array, sorted by category then id. */
export const PROVIDERS: readonly Provider[] = deepFreeze(readRegistry());

/**
 * The channels this build actually offers: the registry minus the excluded
 * account channels (WorkBuddy, Huawei Cloud). Excluding here rather than in
 * `registry.json` keeps one decision point — `magpie-policy.ts` — so the
 * embedded engine and this directory cannot disagree, and a later registry
 * refresh cannot quietly reintroduce a channel the product does not carry.
 */
export const OFFERED_PROVIDERS: readonly Provider[] = Object.freeze(
  PROVIDERS.filter(
    (provider) =>
      !isDeniedChannel(
        provider.id,
        `${provider.name ?? ""} ${provider.notes ?? ""} ${provider.baseUrl ?? ""}`,
      ),
  ),
);

/** Every offered registry id — the set `parseProviderModelId` validates prefixes against. */
export const PROVIDER_IDS: ReadonlySet<string> = Object.freeze(
  new Set(OFFERED_PROVIDERS.map((provider) => provider.id)),
);

const BY_ID = new Map<string, Provider>(
  OFFERED_PROVIDERS.map((provider) => [provider.id, provider]),
);

/**
 * Per-provider lowercase haystack for `listProviders({ search })`, built once so
 * repeated filtering in a settings page never re-walks the model lists.
 */
const SEARCH_TEXT = new Map<string, string>(
  OFFERED_PROVIDERS.map((provider) => [
    provider.id,
    [
      provider.id,
      provider.name,
      provider.website,
      provider.notes,
      provider.auth.env ?? "",
      ...provider.models.map((model) => `${model.id} ${model.name ?? ""}`),
    ]
      .join(" ")
      .toLowerCase(),
  ]),
);

/** Accept either a record or an id and return the record, or null when unknown. */
function resolve(provider: unknown): Provider | null {
  if (typeof provider === "string") return BY_ID.get(provider.trim()) ?? null;
  if (
    provider !== null &&
    typeof provider === "object" &&
    typeof (provider as { id?: unknown }).id === "string"
  ) {
    return BY_ID.get(((provider as { id: string }).id ?? "").trim()) ?? null;
  }
  return null;
}

/** One provider record by id, or null. */
export function getProvider(id: unknown): Provider | null {
  return typeof id === "string" ? BY_ID.get(id.trim()) ?? null : null;
}

export interface ListProvidersOptions {
  category?: string;
  format?: string;
  authKind?: string;
  search?: string;
}

/**
 * Filter providers for a picker. Every option is optional and independent;
 * `search` matches id, name, website, notes, credential env and model ids.
 */
export function listProviders(
  options: ListProvidersOptions = {},
): readonly Provider[] {
  const { category, format, authKind, search } = options;
  const needle = typeof search === "string" ? search.trim().toLowerCase() : "";
  return OFFERED_PROVIDERS.filter((provider) => {
    if (category !== undefined && provider.category !== category) return false;
    if (format !== undefined && provider.format !== format) return false;
    if (authKind !== undefined && provider.auth.kind !== authKind) return false;
    if (needle === "") return true;
    return SEARCH_TEXT.get(provider.id)?.includes(needle) ?? false;
  });
}

/**
 * Compose the aggregate lane's id for one provider/model pair. Returns null when
 * the provider is unknown or the model id is empty, so a caller can never mint
 * an id that `parseProviderModelId` would refuse to read back.
 */
export function providerModelId(
  providerId: unknown,
  modelId: unknown,
): string | null {
  const provider =
    typeof providerId === "string" ? BY_ID.get(providerId.trim()) : undefined;
  const model = typeof modelId === "string" ? modelId.trim() : "";
  if (provider === undefined || model === "") return null;
  return `${provider.id}/${model}`;
}

/**
 * Read a composite id back. The prefix must name a registry provider — anything
 * else is null, which is what keeps the parser from claiming another lane's ids.
 */
export function parseProviderModelId(
  composite: unknown,
): { providerId: string; modelId: string } | null {
  if (typeof composite !== "string") return null;
  const text = composite.trim();
  const slash = text.indexOf("/");
  if (slash <= 0) return null;
  const providerId = text.slice(0, slash);
  const modelId = text.slice(slash + 1).trim();
  if (modelId === "" || !BY_ID.has(providerId)) return null;
  return { providerId, modelId };
}

/**
 * Minimal correct headers for one provider on its declared wire.
 *
 * Source-declared transport headers (the keyless OpenCode pool's
 * `x-opencode-client`, MiniMax's `anthropic-beta`) come first so the protocol
 * and credential headers below always win a collision. A key is only attached
 * for `apiKey` providers: `none` rows must not send an authorization header,
 * and `oauth`/`adc` credentials are minted by their own flow and injected by the
 * caller.
 */
export function defaultHeaders(
  provider: unknown,
  apiKey?: string,
): Record<string, string> {
  const record = resolve(provider);
  if (record === null) return {};
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(record.headers ?? {}))
    headers[name.toLowerCase()] = value;
  if (record.format === "anthropic-messages")
    headers["anthropic-version"] = "2023-06-01";
  headers["content-type"] = "application/json";
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  if (key !== "" && record.auth.kind === "apiKey") {
    if (record.format === "anthropic-messages") headers["x-api-key"] = key;
    else headers.authorization = `Bearer ${key}`;
  }
  return headers;
}

/** Wire suffix per format: where a completion is posted on an OpenAI-style base. */
const CHAT_PATHS = Object.freeze({
  "openai-chat": "/chat/completions",
  "openai-responses": "/responses",
  "anthropic-messages": "/messages",
});

/**
 * Full URL for one chat completion, or null when the record carries no base URL
 * (Azure OpenAI's endpoint is user-supplied).
 *
 * `modelId` is deliberately unused: every wire in this registry carries the model
 * in the body, but Azure-style deployments name it in the path, so the parameter
 * stays in the signature the aggregate lane already calls.
 */
export function chatEndpoint(
  provider: unknown,
  _modelId?: string,
): string | null {
  const record = resolve(provider);
  if (record === null) return null;
  const base =
    typeof record.baseUrl === "string"
      ? record.baseUrl.trim().replace(/\/+$/, "")
      : "";
  const suffix = CHAT_PATHS[record.format as keyof typeof CHAT_PATHS];
  if (base === "" || suffix === undefined) return null;
  return `${base}${suffix}`;
}

/**
 * Full URL for the provider's model listing, or null when the sources do not
 * declare one. Only listings that were read from a source are carried: a guessed
 * URL is worse than none, because the caller can always ask the provider for
 * nothing instead of asking the wrong host.
 */
export function modelsEndpoint(provider: unknown): string | null {
  const record = resolve(provider);
  if (record === null || typeof record.modelsUrl !== "string") return null;
  const url = record.modelsUrl.trim();
  return url === "" ? null : url;
}