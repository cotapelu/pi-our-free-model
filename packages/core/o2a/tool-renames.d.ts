/**
 * Port of opencode2api `internal/protocol/tools.go` — the opaque renaming of
 * client tools that keeps another client's vocabulary off the free-tier wire.
 *
 * Upstream fact (`ClientToolWireName`): the free tier refuses a shaped body
 * that still carries a foreign client's tool vocabulary — Claude Code's
 * `ReportFindings` and `ScheduleWakeup` together are enough, and dropping
 * either name lifts the refusal — so **no** client tool name may reach the
 * wire, whatever the client is. Every named client tool is therefore renamed
 * to `clint_` + 12 hex of its name digest; the digest keeps one client tool on
 * one wire name across requests, and collisions take a `_2`, `_3`, … suffix.
 * The rename is invertible and the response side maps wire names back.
 *
 * The plugin's legacy `read_client`-style aliases and its two-entry
 * compatibility table (2026-10-30) are superseded by this: renaming everything
 * is the general form of the same fix.
 *
 * @module src/o2a/tool-renames.js
 */
/** Marks every client tool the shaper renames (`ClientToolPrefix`). */
export declare const CLIENT_TOOL_PREFIX = "clint_";
/** How many hex characters of the digest a wire name carries (`clientToolDigestLength`). */
export declare const CLIENT_TOOL_DIGEST_LENGTH = 12;
/** The longest tool name the upstreams accept (`toolWireNameLimit`). */
export declare const TOOL_WIRE_NAME_LIMIT = 64;
export declare function foldToolName(name: any): string;
/** The opaque wire name for one client tool (`ClientToolWireName`). */
export declare function clientToolWireName(name: any, used: any): string;
/**
 * The official tool each common client tool binds to (`BindOfficial`,
 * opencode2api v1.4.7).
 *
 * Before 1.4.7 every client tool was renamed into opaque `clint_` wire names
 * and the full official set appended beside them. That keeps the vocabulary
 * clean, but it also means the model can only call the *official* spellings —
 * a `Bash` the caller declared comes back as a call to `shell`, and the model
 * routinely prefers the official tool that sits right next to the renamed one.
 * The upstream fix binds a client tool whose folded name matches one of the
 * known client spellings to that official name directly: the caller's own
 * definition rides the wire under the official name, the official definition
 * is not appended a second time, and the response side maps the official name
 * back to the caller's spelling through the same rename map as before.
 *
 * Keys are official names; values are the client spellings that bind, compared
 * after {@link foldToolName} (case and separators ignored). Only spellings the
 * reference actually binds are listed — `execute` has no client candidate in
 * the captured CLI, and `todowrite` is not one of this lane's 13 captured
 * definitions, so neither appears here.
 */
export declare const OFFICIAL_TOOL_ALIASES: Readonly<{
    edit: string[];
    glob: string[];
    grep: string[];
    question: string[];
    read: string[];
    shell: string[];
    skill: string[];
    subagent: string[];
    webfetch: string[];
    websearch: string[];
    write: string[];
    patch: string[];
}>;
/**
 * The official name one declared client tool binds to, or null (`Bind`).
 * Matching is folded, so `WebFetch`, `webfetch` and `web_fetch` all bind to
 * `webfetch`; a name two officials could claim keeps its first declaration
 * order win because each official is bound at most once per request (the
 * caller checks that).
 */
export declare function officialForClientName(name: any): any;
/**
 * The rename set of one shaped request (`ToolRenames`), as a `Map` from wire
 * name back to client name so existing consumers keep working — the plugin's
 * stream decoder has always received exactly such a map. The extra methods are
 * the Go API: forward lookup, response-side {@link resolve} with the folded
 * fallbacks, and prefix probes for streaming.
 */
export declare class ToolRenameMap extends Map {
    #private;
    constructor();
    /** Records one client→wire mapping (`Add`). Conflicts keep the first allocation. */
    add(client: any, wire: any): void;
    /** The wire name registered for an exact client name (`Wire`). */
    wireOf(client: any): any;
    /** Whether any wire name starts with `prefix` (`HasPrefix`). */
    hasPrefix(prefix: any): boolean;
    /** Whether a wire name is longer than `prefix` and starts with it (`HasLongerPrefix`). */
    hasLongerPrefix(prefix: any): boolean;
    /**
     * Map a name the upstream reported back to the name the client declared
     * (`Resolve`): an exact wire name restores; a `clint_` prefix is stripped as
     * best-effort recovery; a name that differs from exactly one declared client
     * tool in case, or in case and separators, folds onto that tool. A name two
     * tools fold to is never guessed between.
     */
    resolve(wire: any): any;
}
//# sourceMappingURL=tool-renames.d.ts.map