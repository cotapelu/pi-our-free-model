/**
 * Account channels this build does not offer.
 *
 * WorkBuddy is sold under two names and ships in two builds: the China build
 * ("workbuddy", also marketed as CodeBuddy) and the international build
 * ("workbuddy-ai"). Neither is offered: the community plugin that serves them
 * signs requests as WorkBuddy's own desktop client, which is a risk this
 * product will not carry. The engine is a pinned binary whose plugin market is
 * fetched at run time, so the exclusion is enforced here, at the management
 * boundary this application owns, rather than in the engine.
 *
 * Huawei Cloud MaaS ("huaweicloud", its Token Plan preset) is likewise not
 * offered: this build carries no Huawei channel, and the engine's pinned preset
 * list is the one surface that would otherwise reintroduce it.
 *
 * A channel is denied by its subscription id, by the preset that names it, by
 * the package that serves it, and by any name carrying one of the aliases below
 * — a third-party plugin can sign in to the same provider under any package
 * name, and the China build is listed under "CodeBuddy" as often as under
 * "WorkBuddy".
 *
 * Ported from dsh's `src/magpie-policy.js`.
 *
 * @module pi-extension/magpie-policy.js
 */

const DENIED_IDS = new Set([
  "workbuddy",
  "workbuddy-ai",
  "huaweicloud",
  "codebuddy",
  "codebuddy-cn",
  "codearts",
]);
// Aliases, not a product name filter: every spelling a package, preset, agent
// or provider row could carry for one of these channels. "CodeArts" is Huawei
// Cloud's own coding plan, served by a community plugin rather than a preset.
const DENIED_TEXT =
  /workbuddy|codebuddy|huaweicloud|huawei[\s-]*cloud|华为云|华为\s*cloud|modelarts|codearts|Huawei Cloud|CodeArts/i;
export const POLICY_REFUSED =
  "WorkBuddy and Huawei Cloud are not offered by this build";

/** A JSON object row from the engine. */
interface JsonRow {
  id?: string;
  pid?: string;
  spec?: string;
  name?: string;
  package?: string;
  owned_by?: string;
  short?: string;
  providers?: unknown[];
  moved?: unknown[];
  [key: string]: unknown;
}

/** A usage card from the engine. */
interface UsageCard {
  provider?: string;
  agent?: string;
}

/** The engine's plugins/state payload shape. */
interface PluginsState {
  plugins?: unknown[];
  movable?: unknown[];
  presets?: unknown[];
  providers?: unknown[];
  unmoved?: unknown[];
  onPlugins?: string[];
  movesTo?: Record<string, unknown>;
}

/** The engine's providers payload shape. */
interface ProvidersState {
  presets?: unknown[];
  providers?: unknown[];
  plugins?: unknown[];
  unmoved?: unknown[];
  onPlugins?: string[];
  movesTo?: Record<string, unknown>;
  movable?: unknown[];
}

/** Whether an account channel is excluded from this build. Both the embedded
 *  engine (via the filters below) and the desktop provider directory (via the
 *  aggregate registry) answer this same question, so the two surfaces cannot
 *  disagree about which channels this product offers. */
export function isDeniedChannel(id: string, text: string): boolean {
  return deniedId(id) || deniedText(text) || deniedText(id);
}

function idOf(value: string | undefined): string {
  return typeof value === "string"
    ? value
        .replace(/^plugin:/i, "")
        .replace(/-plugin$/i, "")
        .toLowerCase()
    : "";
}

const deniedId = (value: string | undefined): boolean =>
  DENIED_IDS.has(idOf(value));
const deniedText = (value: string | undefined): boolean =>
  typeof value === "string" && DENIED_TEXT.test(value);
const deniedAny = (list: unknown[] | undefined): boolean =>
  Array.isArray(list) &&
  list.some((value) => typeof value === "string" && (deniedId(value) || deniedText(value)));
const deniedListing = (listing: JsonRow | undefined): boolean =>
  deniedText(listing?.package) ||
  deniedAny(listing?.providers as unknown[] | undefined);
const deniedEntry = (entry: JsonRow | undefined): boolean =>
  deniedText(entry?.spec) ||
  deniedText(entry?.package) ||
  deniedText(entry?.name) ||
  deniedAny(entry?.providers as unknown[] | undefined) ||
  deniedAny(entry?.moved as unknown[] | undefined);
const deniedSub = (sub: JsonRow | undefined): boolean =>
  deniedId(sub?.pid) ||
  deniedId(sub?.id) ||
  deniedText(sub?.spec) ||
  deniedText(sub?.name);
const deniedCard = (card: UsageCard | undefined): boolean =>
  deniedId(card?.provider) || deniedId(card?.agent);

function filterPluginsState(state: unknown): unknown {
  if (!state || typeof state !== "object") return state;
  const s = state as PluginsState;
  if (Array.isArray(s.plugins))
    s.plugins = s.plugins.filter(
      (entry) => !deniedEntry(entry as JsonRow | undefined),
    );
  if (Array.isArray(s.movable))
    s.movable = s.movable.filter(
      (row) => !deniedId((row as JsonRow | undefined)?.id),
    );
  return state;
}

function filterProviders(state: unknown): unknown {
  if (!state || typeof state !== "object") return state;
  const s = state as ProvidersState;
  // The pinned preset list is where Huawei Cloud's Token Plan would otherwise
  // reappear as an addable vendor; an account already added keeps working and
  // stays listed, so only the way onto the channel is withdrawn.
  if (Array.isArray(s.presets)) {
    s.presets = s.presets.filter(
      (preset) =>
        !deniedId((preset as JsonRow | undefined)?.id) &&
        !deniedText((preset as JsonRow | undefined)?.name) &&
        !deniedText((preset as JsonRow | undefined)?.short),
    );
  }
  // An account already signed in keeps working and stays listed; only its way
  // onto the excluded plugin is withdrawn.
  for (const provider of Array.isArray(s.providers) ? s.providers : []) {
    const p = provider as JsonRow | undefined;
    if (!p) continue;
    const move = p.move as JsonRow | undefined;
    if (deniedText(move?.package)) delete p.move;
  }
  if (Array.isArray(s.plugins))
    s.plugins = s.plugins.filter((sub) => !deniedSub(sub as JsonRow | undefined));
  if (Array.isArray(s.unmoved))
    s.unmoved = s.unmoved.filter(
      (row) => !deniedId((row as JsonRow | undefined)?.id),
    );
  if (Array.isArray(s.onPlugins))
    s.onPlugins = s.onPlugins.filter((id: string) => !deniedId(id));
  if (s.movesTo && typeof s.movesTo === "object") {
    for (const id of Object.keys(s.movesTo))
      if (deniedId(id)) delete s.movesTo[id];
  }
  // state.movable is kept whole on purpose: the page reads it to decide a
  // built-in is deprecated and hidden, so dropping the id would surface the very
  // tile it is meant to hide. The way *onto* it is withdrawn above (`movesTo`,
  // `plugins`, `unmoved`), which is what a user can act on.
  return state;
}

/** Vendor-status answers are keyed by provider id, so the excluded id goes too. */
function filterUpstream(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  const b = body as Record<string, unknown>;
  const providers = b.providers;
  if (!providers || typeof providers !== "object") return body;
  const providersObj = providers as Record<string, unknown>;
  for (const id of Object.keys(providersObj))
    if (deniedId(id) || deniedText(id)) delete providersObj[id];
  return body;
}

/**
 * Third-party prose can name the excluded channels without offering them: a
 * market listing for an unrelated plugin may mention that it can read the
 * session files of "WorkBuddy and CodeBuddy". The structural filters above
 * rightly keep such a plugin, but the names still must not reach the user, so
 * every string of a third-party answer has them rewritten out. Id-bearing
 * surfaces (/api/providers, /api/upstream, /api/importapps) are exempt — the
 * deprecation list and the add sheet need the exact ids to stay whole.
 */
const DENIED_TEXT_GLOBAL = new RegExp(DENIED_TEXT.source, "gi");
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
const redactString = (value: string): string =>
  DENIED_TEXT.test(value)
    ? value.replace(
        DENIED_TEXT_GLOBAL,
        CJK.test(value) ? "某桌面编码工具" : "a desktop coding tool",
      )
    : value;
function redactExcludedNames(value: unknown): unknown {
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++)
      value[index] = redactExcludedNames(value[index]);
    return value;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj))
      obj[key] = redactExcludedNames(obj[key]);
    return value;
  }
  return value;
}
const redacted = (filter: (body: unknown) => unknown) => (body: unknown) =>
  redactExcludedNames(filter(body));

type ResponseFilter = (body: unknown) => unknown;

const RESPONSE_FILTERS: Record<string, ResponseFilter> = {
  "/api/plugins/listings": redacted((body) => {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.listings))
      b.listings = b.listings.filter(
        (listing) => !deniedListing(listing as JsonRow | undefined),
      );
    return body;
  }),
  "/api/plugins/market": redacted((body) => {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.listings))
      b.listings = b.listings.filter(
        (listing) => !deniedListing(listing as JsonRow | undefined),
      );
    filterPluginsState(b.state);
    return body;
  }),
  "/api/plugins": redacted((body) => {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.plugins))
      b.plugins = b.plugins.filter(
        (entry) => !deniedEntry(entry as JsonRow | undefined),
      );
    return body;
  }),
  "/api/plugins/check": redacted((body) => {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.plugins)) {
      b.plugins = b.plugins.filter(
        (row) =>
          !deniedText((row as JsonRow | undefined)?.spec) &&
          !deniedText((row as JsonRow | undefined)?.package),
      );
    }
    filterPluginsState(b.state);
    return body;
  }),
  "/api/plugins/updates": redacted((body) => {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.waiting)) {
      b.waiting = b.waiting.filter(
        (row) =>
          !deniedText((row as JsonRow | undefined)?.spec) &&
          !deniedText((row as JsonRow | undefined)?.package),
      );
    }
    if (Array.isArray(b.updated))
      b.updated = b.updated.filter(
        (row) => !deniedText((row as JsonRow | undefined)?.package),
      );
    return body;
  }),
  "/api/plugins/search": redacted((body) => {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.hits))
      b.hits = b.hits.filter(
        (hit) => !deniedText((hit as JsonRow | undefined)?.package),
      );
    return body;
  }),
  "/api/plugins/npm": redacted((body) => {
    const b = body as Record<string, unknown>;
    const npm = b.npm;
    if (npm && typeof npm === "object") {
      const npmObj = npm as Record<string, unknown>;
      for (const name of Object.keys(npmObj))
        if (deniedText(name)) delete npmObj[name];
    }
    return body;
  }),
  "/api/plugins/github": redacted((body) => {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.repos)) {
      b.repos = b.repos.filter(
        (repo) =>
          !deniedText(((repo as JsonRow | undefined)?.package) as string | undefined) &&
          !deniedText(((repo as JsonRow | undefined)?.spec) as string | undefined) &&
          !deniedText(((repo as JsonRow | undefined)?.repo) as string | undefined),
      );
    }
    return body;
  }),
  "/api/providers": filterProviders,
  "/api/upstream": filterUpstream,
  "/api/plugin-pages": redacted((body) =>
    Array.isArray(body)
      ? body.filter(
          (page) =>
            !deniedText((page as JsonRow | undefined)?.spec),
        )
      : body,
  ),
  "/api/plugin-panels": redacted((body) =>
    Array.isArray(body)
      ? body.filter(
          (panel) =>
            !deniedText((panel as JsonRow | undefined)?.spec),
        )
      : body,
  ),
  "/api/login/usage": (body) =>
    Array.isArray(body)
      ? body.filter((card) => !deniedCard(card as UsageCard | undefined))
      : body,
  "/api/usage/quotas": (body) =>
    Array.isArray(body)
      ? body.filter((card) => !deniedCard(card as UsageCard | undefined))
      : body,
  "/api/importapps": (body) =>
    Array.isArray(body)
      ? body.map((source) => {
          const s = source as Record<string, unknown>;
          const items = s.items;
          return {
            ...source,
            items: Array.isArray(items)
              ? items.filter(
                  (item) => {
                    const it = item as JsonRow | undefined;
                    const prov = it?.provider as JsonRow | undefined;
                    return !deniedId(prov?.id);
                  },
                )
              : [],
          };
        })
      : body,
};

/** Whether an engine response for this route has to be rewritten. */
export function policyResponse(pathname: string): boolean {
  return Object.hasOwn(RESPONSE_FILTERS, pathname);
}

/** The same answer with the excluded channel left out; other routes pass through. */
export function filterEngineJSON(pathname: string, value: unknown): unknown {
  const filter = RESPONSE_FILTERS[pathname];
  if (!filter || !value || typeof value !== "object") return value;
  return filter(value) ?? value;
}

/** A plugin detail page is a lookup by name, refused before the engine is asked. */
export function deniedLookup(
  pathname: string,
  params: URLSearchParams | undefined,
): boolean {
  const name = params?.get?.("name") ?? undefined;
  return pathname === "/api/plugins/page" && deniedText(name);
}

/** A gateway model row serving the excluded channel. Its provider is the row's
 *  `owned_by`; the id carries it too for a namespaced listing. */
export function deniedModel(row: JsonRow | undefined): boolean {
  return (
    deniedId(row?.owned_by) ||
    deniedText(row?.owned_by) ||
    deniedText(row?.id)
  );
}

// Turning the channel off and removing it stay open: a plugin installed before
// this change has to be removable, or hiding it would trap it.
const PLUGIN_OPS = /^\/api\/plugins\/(?:add|upgrade|options|prefer)$/;
const MUTATION_ROUTES: RegExp[] = [
  PLUGIN_OPS,
  /^\/api\/plugins\/off$/,
  /^\/api\/plugin-signin(?:\/prompt)?$/,
  /^\/api\/signin(?:\/import)?$/,
  /^\/api\/login\/[^/]+$/,
  /^\/api\/provider\/(?:move|moveback|save)$/,
];

/**
 * Whether this route's request body decides if the channel is involved. These
 * are the only bodies buffered before forwarding; every other request streams.
 */
export function policyMutation(method: string, pathname: string): boolean {
  const verb = String(method || "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return false;
  return MUTATION_ROUTES.some((route) => route.test(pathname));
}

/** Refuses an engine mutation that would install, enable or sign in the channel. */
export function assertEngineMutation(
  method: string,
  pathname: string,
  input: unknown,
): void {
  const verb = String(method || "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return;
  const body =
    input !== null && typeof input === "object" && !ArrayBuffer.isView(input)
      ? input
      : {};
  const bodyRecord = body as Record<string, unknown>;
  const refuse = () => {
    throw Object.assign(new Error(POLICY_REFUSED), { statusCode: 403 });
  };
  if (PLUGIN_OPS.test(pathname) && deniedText((bodyRecord.spec as unknown) as string | undefined)) refuse();
  // Re-enabling is a way in; switching off is the way out and stays allowed.
  if (
    pathname === "/api/plugins/off" &&
    bodyRecord.off === false &&
    deniedText(bodyRecord.spec as string | undefined)
  )
    refuse();
  if (
    /^\/api\/plugin-signin(?:\/prompt)?$/.test(pathname) &&
    deniedId(bodyRecord.provider as string | undefined)
  )
    refuse();
  if (
    (pathname === "/api/signin" || pathname === "/api/signin/import") &&
    deniedId(bodyRecord.agent as string | undefined)
  )
    refuse();
  if (/^\/api\/login\/[^/]+$/.test(pathname) && deniedId(bodyRecord.agent as string | undefined)) refuse();
  if (
    /^\/api\/provider\/(?:move|moveback)$/.test(pathname) &&
    deniedId(bodyRecord.id as string | undefined)
  )
    refuse();
  // A save built from an excluded preset, or one naming the channel itself,
  // is the other way onto it.
  if (
    pathname === "/api/provider/save" &&
    (deniedId(bodyRecord.preset as string | undefined) ||
      deniedId(bodyRecord.id as string | undefined) ||
      deniedText(bodyRecord.name as string | undefined))
  )
    refuse();
}
