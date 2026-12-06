/**
 * The second transport: one request made inside a Bun subprocess.
 *
 * This is a *separate* transport from `packages/core/loopback-fetch.ts`, and the
 * difference is the whole reason both exist. Loopback is Node's own `http` stack
 * pointed at 127.0.0.1 — no subprocess, no second runtime, and no way to speak
 * anything but what Node's fetch speaks. Bun is a different HTTP client with a
 * different TLS/user-agent fingerprint and, crucially, a `proxy` option *per
 * request*: a local proxy plugin rewrites and corrupts the request body on the
 * OpenCode inference lane, and only Bun escapes it. `src/egress.js` therefore
 * chooses per lane, and a lane that rides Bun gets a streamed body plus the
 * proxy the lane picked, while everything else keeps Node.
 *
 * Why the worker is a **file** and not `bun -e`: dsh memoized the path into
 * `tmpdir()`, so a temp sweep that deleted `ofm-bun-worker-*` left every later
 * request in that process failing — bun exits 1 on a missing entry script,
 * before it can reach the network — until the whole plugin restarted. So the
 * file lives under this install's own data directory (not the OS temp, which
 * anything may sweep) and its existence is re-checked on *every* call, which
 * makes the sweep self-healing. An unwritable home still falls back to a temp
 * directory, so the lane degrades to the old behaviour rather than failing to
 * start.
 *
 * The channel between the two processes is deliberately narrow: one JSON line
 * on stdin (url, method, headers, base64 body, optional proxy), one metadata
 * line on stdout (status, statusText, filtered headers) and then the raw
 * response bytes. Nothing larger than a frame crosses a pipe, a request body is
 * never evaluated, and the worker's stderr is drained but never surfaced — it
 * routinely carries URLs, credentials and bodies, none of which belong in an
 * error the user or a log can read.
 *
 * Ported from dsh's `src/bun-fetch.js`.
 *
 * @module pi-extension/bun-fetch.js
 */

import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { PassThrough, Readable } from "node:stream";
import { dataDir } from "./store.js";

/**
 * The worker source, inlined so the published package stays inside the
 * historical updater's 80-file ceiling (a second file overran it).
 *
 * It is written once to the plugin data directory and reused for the process
 * lifetime, re-created when an external sweep deletes it. It speaks one JSON
 * line on stdin and returns one metadata line plus raw response bytes on
 * stdout; no request content is evaluated.
 */
const WORKER_SOURCE = `import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
try {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const init = { method: request.method, headers: request.headers, redirect: request.redirect ?? 'error' };
  if (request.body !== null) init.body = Buffer.from(request.body, 'base64');
  if (request.proxy !== undefined) init.proxy = request.proxy;
  const response = await fetch(request.url, init);
  const headers = [...response.headers].filter(([key]) => ![
    'content-encoding', 'content-length', 'transfer-encoding', 'connection',
    'keep-alive', 'trailer', 'upgrade',
  ].includes(key.toLowerCase()));
  const metadata = Buffer.from(JSON.stringify({ status: response.status, statusText: response.statusText, headers }) + '\\n');
  await pipeline(Readable.from((async function* () {
    yield metadata;
    if (response.body) for await (const chunk of response.body) yield chunk;
  }()), process.stdout);
} catch {
  process.exitCode = 1;
}
`;

let workerPath: string | undefined;

/**
 * Materialize the inlined worker; never executes request content.
 *
 * The file lives under the plugin's own data directory rather than the OS temp
 * directory, and its existence is re-checked on every call. Both details are
 * load-bearing: the path used to be memoized into `tmpdir()`, so a temp sweep
 * that deleted `ofm-bun-worker-*` left every later request in that process
 * failing with `Bun worker failed before completing the response` — bun exits 1
 * on a missing entry script, before it can reach the network — until the whole
 * plugin was restarted. Re-materializing a missing file makes the sweep
 * self-healing, and an unwritable home still falls back to temp so the lane
 * degrades to the previous behavior rather than failing to start.
 */
export function bunWorkerPath(): string {
  if (workerPath !== undefined && existsSync(workerPath)) return workerPath;
  try {
    // `dataDir()` is already the install's own directory (`~/.our-free-model`,
    // or `$OFM_DATA_DIR` when relocated), which is what upstream spelled
    // `resolveDshHome() + DATA_DIR_NAME`.
    const dir = join(dataDir(), "run");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "worker.mjs");
    writeFileSync(file, WORKER_SOURCE, { mode: 0o600 });
    workerPath = file;
  } catch {
    // mkdir may succeed for an existing directory even when writing the worker
    // fails. Both operations must be covered by the fallback.
    const dir = mkdtempSync(join(tmpdir(), "ofm-bun-worker-"));
    workerPath = join(dir, "worker.mjs");
    writeFileSync(workerPath, WORKER_SOURCE, { mode: 0o600 });
  }
  return workerPath;
}

/**
 * Locate a native executable, never a shell shim. No installation or download.
 *
 * The walk is ordered so an explicit setting wins, then Bun's own install
 * prefix, then the user's `~/.bun`, then every `PATH` entry, and finally the
 * global npm-managed copy. Each candidate must be a *file* and must carry the
 * execute bit — a directory or a non-executable hit is skipped rather than
 * returned, because spawning either fails with an error that reads as "the
 * worker broke" instead of "Bun is not installed".
 *
 * Two variable names are accepted for the explicit path: dsh's
 * `OUR_FREE_MODEL_BUN`, which is what the lane's own error sentence tells a user
 * to set, and the `OFM_BUN` this port used before that sentence was ported. Both
 * spellings are read so an existing install keeps working; the port must not
 * quietly retire a knob the user was already told about.
 */
export function findBunExecutable(): string | undefined {
  const name = process.platform === "win32" ? "bun.exe" : "bun";
  const candidates = [
    process.env.OUR_FREE_MODEL_BUN ?? process.env.OFM_BUN,
    process.env.BUN_INSTALL && join(process.env.BUN_INSTALL, "bin", name),
    join(homedir(), ".bun", "bin", name),
    ...(process.env.PATH || "")
      .split(delimiter)
      .filter(Boolean)
      .map((entry) => join(entry.replace(/^"|"$/g, ""), name)),
    process.env.APPDATA &&
      join(process.env.APPDATA, "npm", "node_modules", "bun", "bin", name),
  ];
  for (const candidate of candidates.filter(Boolean)) {
    try {
      const found = resolve(candidate as string);
      if (
        process.platform === "win32" &&
        !found.toLowerCase().endsWith(".exe")
      )
        continue;
      if (!statSync(found).isFile()) continue;
      accessSync(found, constants.X_OK);
      return found;
    } catch {
      /* try next native executable */
    }
  }
  return undefined;
}

export interface BunRequestInit {
  method?: string;
  headers?: Record<string, string> | Headers;
  body?: string | Uint8Array | null;
  signal?: AbortSignal;
  redirect?: string;
}

/**
 * One request through the Bun subprocess, answered as a streaming `Response`.
 *
 * `init.signal` controls the entire response lifetime, not just the dial: the
 * child is killed and the body destroyed the moment the caller aborts, because
 * a turn the user cancelled must not keep a Bun process (and a socket) alive
 * behind it. `options.proxy` is passed only over stdin — omit it and the worker
 * inherits this process's `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`, which Bun
 * honours natively. Redirects default to `error` and there are no retries: a
 * second request on this path may already have spent tokens.
 *
 * Errors never include worker stderr or the request input — that stream is
 * where URLs, credentials and bodies live.
 */
export async function bunFetch(
  url: string | URL,
  init: BunRequestInit = {},
  options: { executable?: string; proxy?: string } = {},
): Promise<Response> {
  const { signal } = init;
  signal?.throwIfAborted();
  const executable = options.executable || findBunExecutable();
  if (!executable)
    throw new Error(
      "Bun executable not found; set OFM_BUN to a native executable.",
    );
  if (
    init.body != null &&
    typeof init.body !== "string" &&
    !(init.body instanceof Uint8Array)
  ) {
    throw new TypeError("bunFetch body must be a string or Uint8Array.");
  }
  let payload: string;
  try {
    payload = JSON.stringify({
      url: String(url),
      method: init.method || "GET",
      headers: [...new Headers(init.headers)],
      body:
        init.body == null
          ? null
          : Buffer.from(init.body as string | Uint8Array).toString("base64"),
      proxy: options.proxy,
      redirect: init.redirect ?? "error",
    });
  } catch {
    throw new TypeError("Invalid bunFetch request.");
  }
  return new Promise<Response>((resolveResponse, reject) => {
    let child: ReturnType<typeof spawn> | undefined;
    let body: PassThrough | undefined;
    let header: Buffer = Buffer.alloc(0);
    let receivedHeaders = false;
    let stopped = false;
    const stop = () => {
      if (child && child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
    };
    const fail = (error: unknown) => {
      if (stopped) return;
      stopped = true;
      reject(error);
      body?.destroy(error instanceof Error ? error : undefined);
      stop();
    };
    const onAbort = () =>
      fail(
        signal?.reason ?? new DOMException("The operation was aborted.", "AbortError"),
      );
    try {
      child = spawn(executable, [bunWorkerPath()], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      }) as ReturnType<typeof spawn>;
    } catch {
      reject(new Error("Bun worker failed to start."));
      return;
    }
    // `stdio: 'pipe'` guarantees all three handles, but the types still carry
    // `| null`; binding them once keeps every later use honest.
    const workerIn = child.stdin!;
    const workerOut = child.stdout!;
    const workerErr = child.stderr!;
    signal?.addEventListener("abort", onAbort, { once: true });
    child?.on("error", () => fail(new Error("Bun worker failed to start.")));
    workerIn.on("error", () => fail(new Error("Bun worker input failed.")));
    // Never surface diagnostics containing URLs, credentials or bodies.
    workerErr.resume();
    workerOut.on("error", () => fail(new Error("Bun worker output failed.")));
    child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (!stopped) {
        if (code !== 0 || !receivedHeaders)
          fail(new Error("Bun worker failed before completing the response."));
        else {
          stopped = true;
          body?.end();
        }
      }
    });
    const onData = (chunk: Buffer) => {
      if (stopped) return;
      header = Buffer.concat([header, chunk]);
      const newline = header.indexOf(10);
      // A 1 MB header line means the worker is not speaking this protocol; a
      // run-on line means the same. Either way there is no recoverable response.
      if (newline > 1024 * 1024 || (newline < 0 && header.length > 1024 * 1024)) {
        fail(new Error("Invalid Bun worker response headers."));
        return;
      }
      if (newline < 0) return;
      workerOut.pause();
      workerOut.removeListener("data", onData);
      try {
        const meta = JSON.parse(header.subarray(0, newline).toString("utf8"));
        if (
          !Number.isInteger(meta.status) ||
          meta.status < 200 ||
          meta.status > 599 ||
          !Array.isArray(meta.headers)
        )
          throw new Error();
        const headers = new Headers(meta.headers);
        // Framing and compression are re-derived by this side of the pipe:
        // forwarding the worker's values would double-frame and double-decode.
        for (const key of [
          "content-encoding",
          "content-length",
          "transfer-encoding",
          "connection",
          "keep-alive",
          "trailer",
          "upgrade",
        ])
          headers.delete(key);
        const empty =
          init.method?.toUpperCase() === "HEAD" ||
          [204, 205, 304].includes(meta.status);
        const rest = header.subarray(newline + 1);
        header = Buffer.alloc(0);
        if (!empty) {
          body = new PassThrough();
          // toWeb propagates cancel() to destroy(); destroy terminates the worker.
          body.on("close", () => {
            if (!stopped) {
              stopped = true;
              stop();
            }
          });
          const webBody = Readable.toWeb(body, {
            strategy: { highWaterMark: 64 * 1024, size: (chunk) => chunk.byteLength },
          });
          const response = new Response(webBody as any, {
            status: meta.status,
            statusText: meta.statusText,
            headers,
          });
          receivedHeaders = true;
          if (rest.length) workerOut.unshift(rest);
          workerOut.pipe(body, { end: false });
          resolveResponse(response);
        } else {
          receivedHeaders = true;
          resolveResponse(
            new Response(null, {
              status: meta.status,
              statusText: meta.statusText,
              headers,
            }),
          );
          workerOut.resume();
        }
      } catch {
        fail(new Error("Invalid Bun worker response headers."));
      }
    };
    workerOut.on("data", onData);
    if (signal?.aborted) onAbort();
    if (!stopped) workerIn.end(payload);
  });
}