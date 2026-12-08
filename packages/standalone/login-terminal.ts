/**
 * Fetch the local login token by opening a terminal that reads it off disk and
 * puts it on the clipboard.
 *
 * This route fires *before* login, so it cannot be driven by a webpage: the
 * command is fixed here in source, the token travels only through the
 * clipboard, and the settings path is the one directory this service owns. A
 * request body cannot name a path or a command — `management.ts` rejects any
 * non-empty one.
 *
 * macOS uses Terminal + `pbcopy`; Windows uses a hidden PowerShell that reads
 * the JSON with `ConvertFrom-Json` and calls `Set-Clipboard`. Every other
 * platform refuses, because there is no fixed, non-interactive terminal to open.
 *
 * Ported from dsh's `packages/standalone/login-terminal.mjs`.
 *
 * @module pi-extension/packages/standalone/login-terminal.js
 */

import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const encode = (command: string) =>
  Buffer.from(command, "utf16le").toString("base64");
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export interface LoginTerminalOptions {
  platform?: string;
  exec?: typeof runFile;
  execPath?: string;
  systemRoot?: string;
}

/** 只运行固定的本机取令牌动作，不接受网页传入的路径或命令。 */
export async function openLoginTerminal(
  dataDir: string,
  {
    platform = process.platform,
    exec = runFile,
    execPath = process.execPath,
    systemRoot = process.env.SystemRoot ?? "C:\\Windows",
  }: LoginTerminalOptions = {},
): Promise<void> {
  const keyFile = (platform === "win32" ? path.win32 : path.posix).join(
    dataDir,
    "settings.json",
  );
  if (platform === "darwin") {
    const copy = [
      'const fs = require("node:fs");',
      'const { execFileSync } = require("node:child_process");',
      'const settings = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); const key = settings.managementKey ?? settings.forwardKey;',
      'if (typeof key !== "string" || !key.trim()) throw new Error("missing login token");',
      'execFileSync("/usr/bin/pbcopy", [], { input: key, timeout: 5000, stdio: ["pipe", "ignore", "ignore"] });',
    ].join(" ");
    // 命令行只包含固定脚本和配置路径；令牌只经 stdin 传给 pbcopy。
    const command = [
      `if ${shellQuote(execPath)} -e ${shellQuote(copy)} ${shellQuote(keyFile)} 2>/dev/null; then`,
      `  printf '%s\\n' ${shellQuote("登录令牌已复制。回到网页，粘贴到登录令牌输入框即可。")}`,
      `  printf '%s\\n' ${shellQuote("完成后可以关闭此窗口，请勿向他人分享令牌。")}`,
      "else",
      `  printf '%s\\n' ${shellQuote("获取令牌失败，请检查本地 settings.json 或使用页面的手动入口。")}`,
      "fi",
    ].join("\n");
    const script = [
      "on run argv",
      '  tell application "Terminal"',
      "    do script (item 1 of argv)",
      "    activate",
      "  end tell",
      "end run",
    ].join("\n");
    await exec(
      "/usr/bin/osascript",
      ["-e", script, `/bin/sh -c ${shellQuote(command)}`],
      { timeout: 10000 },
    );
    return;
  }
  if (platform !== "win32") {
    throw Object.assign(
      new Error(
        "Auto-open terminal only supports Windows and macOS, please follow page instructions to get token manually.",
      ),
      { statusCode: 400 },
    );
  }
  const powershell = path.win32.join(
    systemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const command = [
    "$Host.UI.RawUI.WindowTitle = 'Our Free Model - Get Login Token'",
    "$ErrorActionPreference = 'Stop'",
    "try {",
    `  $ofmLoginSettings = Get-Content -LiteralPath ${quote(keyFile)} -Raw -Encoding UTF8 | ConvertFrom-Json`,
    "  $ofmLoginKey = $ofmLoginSettings.managementKey",
    "  if ([string]::IsNullOrWhiteSpace($ofmLoginKey)) { $ofmLoginKey = $ofmLoginSettings.forwardKey }",
    "  if ([string]::IsNullOrWhiteSpace($ofmLoginKey)) { throw 'Config file has no login token' }",
    "  Set-Clipboard -Value $ofmLoginKey",
    "  $ofmLoginKey = $null",
    "  Write-Host 'Login token copied. Return to web page and paste into token input.' -ForegroundColor Green",
    "  Write-Host 'You can close this window after pasting. Do not share the token with anyone.'",
    "} catch { Write-Host 'Failed to get token, check local settings.json or use manual entry on page.' -ForegroundColor Red }",
  ].join("\n");
  const launch = `Start-Process -FilePath ${quote(powershell)} -WindowStyle Normal -ArgumentList '-NoProfile -STA -NoExit -EncodedCommand ${encode(command)}' -ErrorAction Stop`;
  await exec(
    powershell,
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encode(launch)],
    {
      windowsHide: true,
      timeout: 10000,
    },
  );
}
