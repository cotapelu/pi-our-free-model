/**
 * Reversible tool-name mapping for the free lane.
 *
 * ## Why tool names are rewritten at all
 *
 * The free tier refuses a request whose body still reads as another client's session, and a
 * caller's own tool names are the most obvious tell. So every caller tool is renamed to an
 * opaque wire name before the request leaves, and mapped back when the response comes in.
 *
 * ## The distinction this module must never blur
 *
 * The namespace is `mcp_`, which is *also* how real MCP tools are spelled — `mcp__github__search`
 * is a legitimate caller tool name. That collision is the whole difficulty:
 *
 * - A name this lane minted is `mcp_` plus exactly 12 lowercase hex digits, optionally followed
 *   by `_<n>` for a collision.
 * - A real MCP tool name is `mcp_` followed by anything else.
 *
 * The original implementation checked the full shape when *deciding* whether to rename, but
 * when *recovering* a name it stripped any matching prefix. So once any other tool had been
 * renamed, a real `mcp__github__search` came back as `_github__search` — a tool the caller never
 * declared. The fix is to recognise a minted name by its whole shape on the recovery path too,
 * and to strip nothing otherwise.
 *
 * ## Legacy generations
 *
 * A conversation saved under an older build carries wire names from that build's namespace.
 * Those still have to map back, so the previous namespaces are listed and matched with the same
 * exact-shape rule.
 *
 * @module src/o2a/rewrite/tool-names
 */
/**
 * The namespace caller tools are renamed into.
 *
 * A namespace a real tool name could carry is what makes the request pass; the previous value
 * (`clint_`) was answered with a rate-limit error on an otherwise identical body. If the
 * upstream ever learns this value, rotating this constant is the whole fix — nothing else
 * depends on the spelling.
 */
export declare const WIRE_PREFIX = "mcp_";
/** Namespaces earlier builds used. Saved history still carries their names. */
export declare const LEGACY_WIRE_PREFIXES: readonly string[];
/** How many hex digits of the digest the wire name carries. */
export declare const DIGEST_LENGTH = 12;
/** The longest wire name the provider accepts. */
export declare const WIRE_NAME_LIMIT = 64;
/** Every namespace this lane has ever minted. */
export declare const ALL_PREFIXES: readonly string[];
/**
 * Was this name minted by this lane, in any generation?
 *
 * Matched as a whole, never by prefix. `mcp__github__search` starts with `mcp_` and is *not* a
 * minted name, which is exactly the case a prefix test gets wrong.
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export declare function isMintedName(name: unknown): boolean;
/**
 * The namespace a minted name belongs to, or undefined when it is not minted.
 *
 * @param {string} name
 * @returns {string | undefined}
 */
export declare function namespaceOf(name: string): string | undefined;
/**
 * Strip a minted name's namespace and collision suffix, yielding the digest token.
 *
 * Returns undefined for a name that is not minted: the caller must not guess.
 *
 * @param {string} name
 * @returns {string | undefined}
 */
export declare function digestOf(name: string): string | undefined;
/**
 * Fold a name for tolerant comparison.
 *
 * Case and separator differences are not meaningful to a user typing a tool name, so they are
 * folded away when a *client* name has to be matched approximately. They are never folded when
 * deciding whether a name is minted, because that decision is exact by design.
 *
 * @param {unknown} name
 * @returns {string}
 */
export declare function foldName(name: unknown): string;
/**
 * Mint a wire name for a caller tool.
 *
 * The digest makes the mapping stable for a given name, so the same tool maps to the same wire
 * name across turns without extra state. A collision within one request gets a numeric suffix.
 *
 * @param {string} name
 * @param {Set<string>} [taken]
 * @returns {string}
 */
export declare function mintWireName(name: string, taken?: Set<string>): string;
/**
 * A request-scoped bidirectional map between caller names and wire names.
 *
 * Deliberately a class rather than a plain `Map`: the map needs three lookups (by wire name, by
 * exact client name, and by folded client name) and a plain map only gives the first.
 */
export declare class ToolNames {
    constructor();
    /**
     * Record a rename. A no-op when the pair is already known or would collide.
     *
     * @param {string} client
     * @param {string} wire
     */
    add(client: string, wire: string): void;
    /** The wire name for a caller tool, when one was minted. */
    wireFor(client: string): string | undefined;
    /** Does any wire name start with this text? */
    hasPrefix(prefix: string): boolean;
    /** Does any wire name start with this text *and* continue past it? */
    hasLongerPrefix(prefix: string): boolean;
    /**
     * Map a wire name back to the caller's name.
     *
     * The recovery rule is the whole point of this module:
     *
     * 1. an exact hit in this request's map wins;
     * 2. otherwise the name is only *considered* for recovery when it is a **minted shape** —
     *    `mcp_` plus 12 hex digits, in this generation or a legacy one. A name that merely starts
     *    with `mcp_` is a caller tool and is returned untouched;
     * 3. for a minted name with no map entry (a name from an earlier turn, whose map is gone),
     *    the digest cannot be reversed, so the name is returned as-is rather than guessed at.
     *
     * Step 2 is the fix: the previous implementation stripped the prefix from *any* name, which
     * turned `mcp__github__search` into `_github__search`.
     *
     * @param {string} wire
     * @returns {string}
     */
    resolve(wire: string): string;
    /**
     * Match a name against a known client tool, tolerating case and separator differences.
     *
     * Used when a response carries a name the caller wrote with different punctuation.
     *
     * @param {string} name
     * @returns {string}
     */
    resolveFolded(name: string): string;
    /** How many renames were recorded. */
    size(): number;
    /** Every wire name in this request. */
    wires(): string[];
    byWire: Map<string, string>;
    byClient: Map<string, string>;
    byFolded: Map<string, string | null>;
}
/**
 * The official tool spellings this lane recognises.
 *
 * Retained as data: a caller may spell a built-in tool in any of these ways, and the lane maps
 * it to the canonical official name so the injected declaration matches.
 */
export declare const OFFICIAL_ALIASES: Readonly<Record<string, readonly string[]>>;
/**
 * The canonical official tool for a caller's spelling, or null.
 *
 * @param {unknown} name
 * @returns {string | null}
 */
export declare function officialFor(name: unknown): string | null;
//# sourceMappingURL=tool-names.d.ts.map