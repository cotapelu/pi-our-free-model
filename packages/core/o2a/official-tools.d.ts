/**
 * Port of opencode2api `internal/gateway/toolshape.go` — the official OpenCode
 * toolset that makes a shaped body read as a genuine CLI session.
 *
 * The free tier validates agent-shaped traffic per lane generation. The
 * reference appends the **complete** official tool set of the 2.x client
 * (13 tools, captured verbatim in `assets/opencode_tools.json`, embedded
 * upstream as `opencode_tools.json`) after renaming every client tool. The
 * plugin's earlier two-tool gate (`read` + `shell` only) is a strict subset:
 * those two definitions in the captured file are byte-identical to the ones
 * the plugin used to hardcode.
 *
 * Rendering per wire shape (`officialTool`): the 2.x Chat shape marks every
 * tool `strict: false`, as the client does; the flat Responses shape and the
 * Anthropic Messages shape carry the captured definitions verbatim. The shell
 * description names the shell the host actually has — a Windows host says
 * powershell where a Unix host says bash (`v2ShellDescription`).
 *
 * @module src/o2a/official-tools.js
 */
/** Tool order of the captured file, made explicit because JSON key order is (`v2OfficialToolOrder`). */
export declare const V2_OFFICIAL_TOOL_ORDER: readonly string[];
/** The captured definition for one official name (`officialToolDefinition`). */
export declare function officialToolDefinition(name: any): any;
/**
 * Render the shell tool description for the host platform (`v2ShellDescription`).
 * The 2.x client describes the shell it actually has.
 */
export declare function v2ShellDescription(base: any, platform?: NodeJS.Platform): any;
/** Render one official definition in the wire shape the protocol expects (`officialTool`). */
export declare function officialTool(shape: any, name: any): {
    name: any;
    description: string;
    input_schema: {
        type: string;
        properties: {};
    };
    type?: undefined;
    parameters?: undefined;
    function?: undefined;
} | {
    type: string;
    name: any;
    description: string;
    parameters: {
        type: string;
        properties: {};
    };
    input_schema?: undefined;
    function?: undefined;
} | {
    type: string;
    function: {
        name: any;
        description: string;
        parameters: {
            type: string;
            properties: {};
        };
        strict: boolean;
    };
    name?: undefined;
    description?: undefined;
    input_schema?: undefined;
    parameters?: undefined;
};
/** The full official set for a wire shape, in captured order (`officialToolset`). */
export declare function officialToolset(shape: any): ({
    name: any;
    description: string;
    input_schema: {
        type: string;
        properties: {};
    };
    type?: undefined;
    parameters?: undefined;
    function?: undefined;
} | {
    type: string;
    name: any;
    description: string;
    parameters: {
        type: string;
        properties: {};
    };
    input_schema?: undefined;
    function?: undefined;
} | {
    type: string;
    function: {
        name: any;
        description: string;
        parameters: {
            type: string;
            properties: {};
        };
        strict: boolean;
    };
    name?: undefined;
    description?: undefined;
    input_schema?: undefined;
    parameters?: undefined;
})[];
/**
 * The client tool name of one definition, or null when the entry is a built-in
 * the shaper must leave alone (`renamableToolName`): Responses built-in tools
 * (web search and similar) and Anthropic server tools carry a `type` outside
 * the function/custom spellings and have no client name.
 */
export declare function renamableToolName(shape: any, entry: any): string | null;
//# sourceMappingURL=official-tools.d.ts.map