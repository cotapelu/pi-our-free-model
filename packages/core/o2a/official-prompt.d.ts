/**
 * Port of opencode2api `internal/gateway/opencode_prompt.go` — the official CLI
 * system prompt the free tier's abuse checks expect.
 *
 * The free tier accepts only agent-shaped requests, and its checks validate
 * the system prompt the official CLI sends. `assets/opencode_prompt_v2.txt` is
 * the CLI's own wording, embedded upstream as `opencode_prompt_v2.txt`, and the
 * environment block plus the built-in skill listing are appended exactly as the
 * CLI assembles them. The marker (`opencodePromptMarker`) keeps a client that
 * already sends the prompt from getting a duplicate.
 *
 * Injection per wire (`injectOfficialPrompt` → the three injectors):
 * - Responses: the prompt is prepended to `instructions`.
 * - Anthropic: the prompt is prepended to the top-level `system`.
 * - Chat: the prompt is prepended to the first system/developer message.
 *
 * One documented deviation from the Go injector, in the Chat branch: the
 * reference folds every system/developer message's text into one rebuilt
 * message, which would drop block objects — and the plugin must preserve a
 * caller's blocks (their identity and any `cache_control` marking survive the
 * round trip). This port prepends the prompt to the first system/developer
 * message — a new text block for block content, a join for string content —
 * and leaves additional system messages in place. The marker check upstream
 * reads the prompt text, not the message count, so the gate is satisfied the
 * same way.
 *
 * @module src/o2a/official-prompt.js
 */
/** The CLI's base prompt, read once (`opencodePromptV2`). */
export declare function officialPrompt(): string;
/** Identifies a body that already carries the official prompt (`opencodePromptMarker`). */
export declare const OFFICIAL_PROMPT_MARKER = "You are opencode, an interactive CLI tool";
/** The built-in skill listing the CLI appends after its environment block (`opencodeSkills`). */
export declare const OFFICIAL_SKILLS = "Skills provide specialized instructions and workflows for specific tasks.\nUse the skill tool to load a skill when a task matches its description.\n<available_skills>\n  <skill>\n    <name>customize-opencode</name>\n    <description>Use ONLY when the user is editing or creating opencode's own configuration: opencode.json, opencode.jsonc, files under .opencode/, or files under ~/.config/opencode/. Also use when creating or fixing opencode agents, subagents, skills, plugins, MCP servers, or permission rules. Do not use for the user's own application code, or for any project that is not configuring opencode itself.</description>\n    <location>&lt;built-in&gt;</location>\n  </skill>\n</available_skills>";
/** The `<env>` block the CLI puts after its base prompt (`opencodeEnvironment`). */
export declare function officialEnvironment(model: any, directory?: string): string;
/** The full CLI system prompt for `model` (`opencodeSystemPrompt`). */
export declare function officialSystemPrompt(model: any, directory: any): string;
/** Flatten a value into its text fragments (`textFragments`): string, block list, or block object. */
export declare function textFragments(value: any): string[];
/** Whether any text inside `value` already contains the marker (`carriesOpenCodePrompt`). */
export declare function carriesOpenCodePrompt(value: any): boolean;
/**
 * Prepend the official CLI system prompt to a shaped payload
 * (`injectOfficialPrompt`). Reports whether the payload changed; a body that
 * already carries the marker is left untouched, so repeated shaping cannot
 * duplicate the prompt. See the module header for the Chat-branch deviation.
 *
 * @param {object} payload - request body, mutated in place
 * @param {'chat'|'flat'|'claude'} shape - the wire shape the body speaks
 * @param {object} [options]
 * @param {string} [options.workDir] - working directory for the env block
 * @param {string} [options.model] - model for the env block; defaults to payload.model
 * @returns {boolean}
 */
export declare function injectOfficialPrompt(payload: any, shape: any, { workDir, model }?: any): boolean;
//# sourceMappingURL=official-prompt.d.ts.map