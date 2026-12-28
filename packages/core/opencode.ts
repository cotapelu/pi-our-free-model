/**
 * The OpenCode lane, as a pi provider.
 *
 * Uses a per-user API key stored in the console settings (under the
 * `opencode_zen` / `opencode_go` provider entries) instead of the pooled public
 * credential and the client fingerprint gate. With a key, OpenCode does not
 * require the fake CLI fingerprint, so we can call it directly with a normal
 * Authorization header.
 *
 * @module pi-extension/opencode.js
 */
import {
  openAICompletionsApi,
  type Api,
  type Model,
  type SimpleStreamOptions,
  type TranscriptContext,
} from "@earendil-works/pi-ai/compat";
import {
  OPENECODE_CHAT_BASE,
  fetchOpencodeListing,
  opencodeModel,
  staticOpencodeModels,
} from "@ofm/core/catalog";
import { aggregateSettings } from "@ofm/core/aggregate-store";
import {
  composeFetches,
  restoreAliases,
  rotateOnQuota,
  sseGuard,
} from "@ofm/core/lane";
import { compressRequest } from "@ofm/core/token-saver/index";
import { readSaver } from "@ofm/core/saver-store";
import { recordSavings } from "@ofm/core/saver-stats";

/** Provider id, also the pi model prefix: `ofm-opencode/<model>`. */
export const PROVIDER_ID = "ofm-opencode";

/** DeepSeek v4 sometimes leaks DSML control markup into visible text. */
const DSML_FAMILY = /deepseek/i;

/** Read the OpenCode API key from saved console settings. */
function opencodeApiKey(): string {
  const settings = aggregateSettings();
  const providers = settings?.providers ?? {};
  const key =
    providers.opencode_zen?.apiKey ??
    providers.opencode_go?.apiKey ??
    "";
  if (!key || key.trim() === "") {
    throw new Error(
      "OpenCode API key is not set. Open the console (api/management), go to Providers, add opencode_zen or opencode_go with your API key, then retry.",
    );
  }
  return key.trim();
}

/** Standard headers for the OpenCode lane when a real API key is present. */
function opencodeHeaders(stream: boolean): Record<string, string> {
  return {
    authorization: `Bearer ${opencodeApiKey()}`,
    "content-type": "application/json",
    accept: stream ? "text/event-stream" : "*/*",
  };
}

/**
 * One turn on the OpenCode lane with a real API key.
 *
 * No fingerprint, no session minting, no `read`/`shell` tool aliasing. Just a
 * normal bearer key and the standard transport guards.
 */
export function streamOpencode(
  model: Model<Api>,
  context: TranscriptContext,
  options?: SimpleStreamOptions,
) {
  const aliases = new Map();
  const headers = opencodeHeaders(true);
  const inner = openAICompletionsApi().streamSimple(
    {
      ...model,
      baseUrl: model.baseUrl ?? OPENECODE_CHAT_BASE,
      api: "openai-completions",
    },
    context,
    {
      ...options,
      headers,
      fetch: composeFetches(options?.fetch ?? fetch, sseGuard),
      onPayload: async (params, current) => {
        const replaced = await options?.onPayload?.(params, current);
        const body: any = replaced ?? params;
        if (!readSaver().rtk) return body;
        recordSavings(
          PROVIDER_ID,
          compressRequest(body, "chat", { enabled: true }).stats,
        );
        return body;
      },
    },
  );
  return restoreAliases(inner, aliases, {
    onEvent: (event) => rotateOnQuota(event, "opencode-key"),
    scrubDsml: DSML_FAMILY.test(String(model.id)),
  });
}

/** Free models the gateway currently serves, or the offline snapshot on failure. */
export async function opencodeModels({
  signal,
}: { signal?: AbortSignal } = {}) {
  try {
    const listing = await fetchOpencodeListing(signal);
    const rows = Array.isArray(listing?.data) ? listing.data : [];
    const models = rows.map(opencodeModel).filter(Boolean);
    return models.length > 0 ? models : staticOpencodeModels();
  } catch {
    return staticOpencodeModels();
  }
}

/** Registration payload for `pi.registerProvider`. */
export function opencodeProvider({ models }: { models: Model<Api>[] }) {
  return {
    name: "Our Free Model · OpenCode",
    baseUrl: OPENECODE_CHAT_BASE,
    api: "ofm-free-api",
    apiKey: "console-settings",
    models,
    refreshModels: async (context: { signal?: AbortSignal }) =>
      opencodeModels({ signal: context?.signal }),
    streamSimple: streamOpencode,
  };
}
