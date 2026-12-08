/**
 * The aggregate lane's management surface: which third-party providers this
 * build offers, and which ones the user has keyed.
 *
 * Two rules run through every write:
 * - a channel this build does not offer is *unknown* here (`isDeniedChannel`),
 *   exactly as it is absent from the directory — not a broken entry;
 * - the stored key never leaves: the public view carries a hint and a redacted
 *   test message, never the key itself, so a console read cannot become a leak.
 *
 * A changed endpoint or credential invalidates the old connectivity verdict
 * (`lastTest` is dropped) — a green check against a URL the user just replaced
 * is a lie the settings page would tell on the next open.
 *
 * Ported from dsh's `packages/standalone/providers.mjs`.
 *
 * @module pi-extension/packages/standalone/providers.js
 */

import { listProviders, getProvider } from "@ofm/core/providers";
import { aggregateModels } from "@ofm/core/aggregate-lane";
import { fetchProviderModels, testProvider } from "@ofm/core/aggregate";
import { isDeniedChannel } from "@ofm/core/magpie-policy";

const fail = (message: string) =>
  Object.assign(new Error(message), { statusCode: 400 });
const modelsOf = (value: unknown): string[] => {
  if (
    !Array.isArray(value) ||
    value.length > 300 ||
    value.some(
      (id) =>
        typeof id !== "string" ||
        !id.trim() ||
        id.length > 300 ||
        /[\0\r\n]/.test(id),
    )
  ) {
    throw fail("Model list must be an array of at most 300 model names");
  }
  return [...new Set(value.map((id) => id.trim()))];
};

export function publicProviders(section: any) {
  return Object.fromEntries(
    Object.entries(section?.providers ?? {}).map(
      ([id, value]: [string, any]) => [
        id,
        {
          enabled: value.enabled !== false,
          hasKey: typeof value.apiKey === "string" && value.apiKey !== "",
          keyHint: value.apiKey ? `…${value.apiKey.slice(-4)}` : "",
          baseUrl: value.baseUrl ?? "",
          models: value.models ?? [],
          discovered: value.discovered ?? [],
          lastTest: value.lastTest
            ? {
                ...value.lastTest,
                message: String(value.lastTest.message ?? "").replaceAll(
                  value.apiKey || "\0",
                  "[redacted]",
                ),
              }
            : undefined,
        },
      ],
    ),
  );
}

export function createProviderManagement({ stores, runtime, persist }: any) {
  const get = (id: unknown) => {
    if (typeof id !== "string") throw fail("Please select a provider");
    // A channel this build does not offer is unknown here, exactly as it is
    // absent from the directory above.
    if (isDeniedChannel(id, id)) throw fail("This channel is not within this app's offering scope");
    const provider = getProvider(id);
    if (!provider) throw fail("Unknown provider");
    return provider;
  };
  function write(id: string, value: any) {
    const section = stores.settings.get().aggregate ?? {};
    const providers = { ...section.providers };
    if (value === null) delete providers[id];
    else providers[id] = value;
    persist({ aggregate: { ...section, providers } });
    runtime.syncAggregateCatalog();
    return { configured: publicProviders(stores.settings.get().aggregate) };
  }
  return {
    list() {
      return {
        registry: listProviders().map((provider: any) => ({
          id: provider.id,
          name: provider.name,
          category: provider.category,
          format: provider.format,
          authKind: provider.auth.kind,
          baseUrl: provider.baseUrl ?? "",
          modelCount: provider.models.length,
          models: provider.models.map((model: any) => model.id),
          website: provider.website ?? "",
          notes: provider.notes ?? "",
          credentialUrl: provider.auth.url ?? "",
          local: provider.local === true,
        })),
        configured: publicProviders(stores.settings.get().aggregate),
      };
    },
    save(patch: any) {
      const provider = get(patch.providerId) as any;
      if (!["apiKey", "none"].includes(provider.auth.kind))
        throw fail("This channel requires subscription account import");
      for (const name of Object.keys(patch))
        if (
          !["providerId", "enabled", "apiKey", "baseUrl", "models"].includes(
            name,
          )
        )
          throw fail("Unsupported provider settings field");
      const previous =
        stores.settings.get().aggregate?.providers?.[provider.id] ?? {};
      const next: any = {
        enabled: true,
        ...previous,
        addedAt: previous.addedAt ?? Date.now(),
      };
      if (patch.enabled !== undefined) {
        if (typeof patch.enabled !== "boolean")
          throw fail("enabled must be boolean");
        next.enabled = patch.enabled;
      }
      if (patch.apiKey !== undefined) {
        if (
          typeof patch.apiKey !== "string" ||
          patch.apiKey.length > 8192 ||
          /[\0\r\n]/.test(patch.apiKey)
        )
          throw fail("Invalid API Key format");
        next.apiKey = patch.apiKey.trim();
      }
      if (patch.baseUrl !== undefined) {
        if (typeof patch.baseUrl !== "string" || patch.baseUrl.length > 2048)
          throw fail("Invalid API URL");
        const raw = patch.baseUrl.trim();
        if (raw) {
          let parsed: URL;
          try {
            parsed = new URL(raw);
          } catch {
            throw fail("Please enter a valid HTTP or HTTPS URL");
          }
          if (
            !["http:", "https:"].includes(parsed.protocol) ||
            parsed.username ||
            parsed.password ||
            parsed.hash ||
            parsed.search
          )
            throw fail("API URL cannot contain credentials, query parameters, or fragments");
        }
        next.baseUrl = raw.replace(/\/+$/, "");
      }
      if (patch.models !== undefined) next.models = modelsOf(patch.models);
      // A changed endpoint or credential invalidates the old connectivity verdict.
      if (next.baseUrl !== previous.baseUrl || next.apiKey !== previous.apiKey)
        delete next.lastTest;
      return write(provider.id, next);
    },
    remove({ providerId }: { providerId?: string }) {
      get(providerId);
      return write(providerId as string, null);
    },
    async test({ providerId }: { providerId?: string }, signal?: AbortSignal) {
      get(providerId);
      const started =
        stores.settings.get().aggregate?.providers?.[providerId as string];
      const result = await testProvider(
        stores.settings.get().aggregate,
        providerId as string,
        { signal },
      );
      const current =
        stores.settings.get().aggregate?.providers?.[providerId as string];
      if (current && current === started && !signal?.aborted)
        write(providerId as string, {
          ...current,
          lastTest: { ...result, at: Date.now() },
        });
      return result;
    },
    async discover(
      { providerId }: { providerId?: string },
      signal?: AbortSignal,
    ) {
      get(providerId);
      const started =
        stores.settings.get().aggregate?.providers?.[providerId as string];
      const ids = await fetchProviderModels(
        stores.settings.get().aggregate,
        providerId as string,
        { signal },
      );
      if (ids === null)
        return { models: null, note: "Provider has no available model list endpoint" };
      const current =
        stores.settings.get().aggregate?.providers?.[providerId as string];
      if (current && current === started && !signal?.aborted)
        write(providerId as string, {
          ...current,
          discovered: ids.slice(0, 300),
        });
      return { models: ids };
    },
  };
}
