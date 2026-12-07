/**
 * Open an external URL in the system browser, and the two file-permission
 * helpers the stores lean on.
 *
 * Ported from dsh's `src/open-external.js`.
 *
 * @module pi-extension/open-external.js
 */
export declare const MAX_EXTERNAL_URL_LENGTH = 2048;
export declare function externalUrl(value: string): string | null;
/**
 * Await the launcher so a missing browser or process failure remains recoverable.
 *
 * `exec` is injectable so the offline suites can replace
 * `childProcess.execFile`; it is resolved at call time, not import time, because
 * the suites re-export the builtin and a promisified copy captured at import
 * would ignore that stub.
 */
export declare function openExternal(value: string, { platform, exec, systemRoot, }?: {
    platform?: string;
    exec?: (...args: any[]) => any;
    systemRoot?: string;
}): Promise<boolean>;
/**
 * Owner-only, on every platform (`restrictPermissions`).
 *
 * POSIX is a mode; Windows is a DACL rebuilt from scratch — inherited ACEs are
 * removed before the grantee's own ACE is added, or the inherited entries stay
 * next to it and the restriction is decorative.
 */
export declare function restrictPermissions(file: string, directory?: boolean): void;
//# sourceMappingURL=open-external.d.ts.map