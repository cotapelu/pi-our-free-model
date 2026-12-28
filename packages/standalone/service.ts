/**
 * The standalone product entry: one process that is an API provider, a console
 * host and a LAN relay at once.
 *
 * The shape is the plugin's core bound to a service entry instead of a host:
 * the same stores (`createRuntimeStores`), the same model runtime
 * (`createModelRuntime`), and the same turn loop — but the process decides its
 * own port, its own key, and its own data directory, and it refuses to bind
 * anything but a loopback address. A service that listened on all interfaces
 * would serve this machine's key to the network.
 *
 * Order matters and is not negotiable: the listener binds *before* the first
 * catalog refresh, because a refresh that cannot answer (a machine offline at
 * boot) must not stop the console from opening; the service lock is taken
 * before anything writes to the data directory, because two instances sharing
 * one directory share one credential file; and the LAN relay is reconciled from
 * the settings, never started on its own — a user who did not ask for it gets
 * no listener.
 *
 * Ported from dsh's `packages/standalone/service.mjs`.
 *
 * @module pi-extension/packages/standalone/service.js
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import { createRuntimeStores } from "@ofm/core/runtime";
import { createModelRuntime } from "@ofm/core/model-runtime";
import { generateKey } from "@ofm/gateway/protocol";
import { rankLanAddresses } from "@ofm/gateway/loopback";
import { startForwardServer, startLanRelay } from "@ofm/gateway/forward-server";
import { isLoopbackHost } from "@ofm/core/trust";
import { createManagement } from "./management.js";
import { createStandaloneEac } from "./eac.js";
import { createChannelRuntime } from "./channels/runtime.js";
import { createSubscriptions } from "@ofm/core/subscriptions";
import { createSubscriptionRuntime } from "@ofm/core/subscription-completion";
import { createMagpieEngine } from "@ofm/core/magpie-engine";
import {
  combineSubscriptionRuntimes,
  createMagpieModels,
} from "@ofm/core/magpie-models";
import { createExtensionRuntime } from "@ofm/core/extensions";
import { builtinDescriptors } from "@ofm/core/plugins";

const PRODUCT = "our-free-model-standalone";
const VERSION = JSON.parse(
  fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"),
).version;

export function resolveStandaloneDataDir(
  env = process.env,
  home = os.homedir(),
) {
  const configured =
    typeof env.OFM_HOME === "string" ? env.OFM_HOME.trim() : "";
  return configured === ""
    ? path.join(home, ".our-free-model")
    : path.resolve(configured);
}

/** 内核自动释放的互斥端点，串行化同一数据目录的锁检查与回收。 */
async function acquireProcessGuard(
  dataDir: string,
): Promise<(() => Promise<void>) | null> {
  // 其他平台保留原来的保守文件锁行为，不使用会遗留文件的 Unix Socket。
  if (process.platform !== "win32" && process.platform !== "linux") return null;
  let canonical = fs.realpathSync.native(dataDir);
  if (process.platform === "win32") canonical = canonical.toLowerCase();
  const id = crypto.createHash("sha256").update(canonical).digest("hex");
  const address =
    process.platform === "win32"
      ? `\\\\.\\pipe\\ofm-service-lock-${id}`
      : `\0ofm-service-lock-${id}`;
  const server = net.createServer((socket) => socket.destroy());
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(address, () => resolve());
    });
  } catch (error: any) {
    if (error.code === "EADDRINUSE") {
      throw Object.assign(new Error("Data directory already in use by service"), {
        code: "EEXIST",
        cause: error,
      });
    }
    throw error;
  }
  server.unref();
  return () =>
    new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
}

async function acquireServiceLock(dataDir: string) {
  const releaseGuard = await acquireProcessGuard(dataDir);
  const lockFile = path.join(dataDir, "service.lock");
  const token = crypto.randomUUID();
  let lock: number | undefined;
  let ownedStat: fs.Stats | undefined;
  const removeOwnedLock = () => {
    try {
      const current = fs.lstatSync(lockFile);
      if (
        current.isFile() &&
        ownedStat !== undefined &&
        current.dev === ownedStat.dev &&
        current.ino === ownedStat.ino
      ) {
        fs.unlinkSync(lockFile);
      }
    } catch (error: any) {
      if (error.code !== "ENOENT") throw error;
    }
  };
  try {
    try {
      lock = fs.openSync(lockFile, "wx", 0o600);
    } catch (error: any) {
      if (error.code !== "EEXIST" || !releaseGuard) throw error;
      const previousStat = fs.lstatSync(lockFile);
      if (!previousStat.isFile()) throw error;
      const previous = fs.readFileSync(lockFile, "utf8");
      let owner: any;
      try {
        owner = JSON.parse(previous);
      } catch {
        throw error;
      }
      if (
        owner?.product !== PRODUCT ||
        !Number.isSafeInteger(owner.pid) ||
        owner.pid <= 0
      )
        throw error;
      // 只有 ESRCH 能证明进程已经退出；无权限、PID 复用等情况均保留原锁。
      let exited = false;
      try {
        process.kill(owner.pid, 0);
      } catch (probeError: any) {
        exited = probeError.code === "ESRCH";
      }
      if (!exited) throw error;
      const current = fs.lstatSync(lockFile);
      if (
        current.dev !== previousStat.dev ||
        current.ino !== previousStat.ino ||
        fs.readFileSync(lockFile, "utf8") !== previous
      )
        throw error;
      fs.unlinkSync(lockFile);
      lock = fs.openSync(lockFile, "wx", 0o600);
    }
    ownedStat = fs.fstatSync(lock);
    fs.writeFileSync(
      lock,
      JSON.stringify({ pid: process.pid, product: PRODUCT, token }),
    );
  } catch (error) {
    try {
      if (lock !== undefined) {
        fs.closeSync(lock);
        if (ownedStat) removeOwnedLock();
      }
    } finally {
      await releaseGuard?.();
    }
    throw error;
  }
  return async () => {
    try {
      // 在关闭文件句柄前核对归属，避免异常替换的锁被本实例清理。
      const current = JSON.parse(fs.readFileSync(lockFile, "utf8"));
      if (
        current?.token === token &&
        current.pid === process.pid &&
        current.product === PRODUCT
      )
        removeOwnedLock();
    } catch (error: any) {
      if (error.code !== "ENOENT" && !(error instanceof SyntaxError))
        throw error;
    } finally {
      try {
        fs.closeSync(lock as number);
      } finally {
        await releaseGuard?.();
      }
    }
  };
}

/** 直接创建核心和 HTTP 服务，不加载插件入口、Cordis 或 DSH 凭据。 */
export async function startStandalone({
  dataDir = resolveStandaloneDataDir(),
  host = "127.0.0.1",
  port,
  logger = console,
  refresh = true,
  probe,
  lanEnabled,
  lanPort,
  startRelay = startLanRelay,
  workbenchOptions,
  subscriptionOptions,
  // The desktop updater judges the host it runs on (`win32` + `x64` only). It
  // already takes `platform`/`arch` at its own boundary, so they are threaded
  // through here rather than re-derived: a test runner is never a Windows x64
  // host, and the update flow has to be exercisable where CI actually runs.
  desktopPlatform = process.platform,
  desktopArch = process.arch,
}: any = {}) {
  if (!isLoopbackHost(host))
    throw new TypeError("the standalone service binds a loopback address only");
  if (typeof dataDir !== "string" || !path.isAbsolute(dataDir))
    throw new TypeError("dataDir must be an absolute path");
  if (
    port !== undefined &&
    (!Number.isInteger(port) || port < 0 || port > 65535)
  ) {
    throw new TypeError("port must be an integer between 0 and 65535");
  }
  if (lanEnabled !== undefined && typeof lanEnabled !== "boolean")
    throw new TypeError("lanEnabled must be a boolean");
  if (
    lanPort !== undefined &&
    (!Number.isInteger(lanPort) || lanPort < 0 || lanPort > 65535)
  ) {
    throw new TypeError("lanPort must be an integer between 0 and 65535");
  }
  if (typeof desktopPlatform !== "string" || desktopPlatform === "")
    throw new TypeError("desktopPlatform must be a non-empty string");
  if (typeof desktopArch !== "string" || desktopArch === "")
    throw new TypeError("desktopArch must be a non-empty string");
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const releaseLock = await acquireServiceLock(dataDir);
  let stores: any;
  let runtime: any;
  let listener: any;
  let management: any;
  let channels: any;
  let subscriptions: any;
  let magpieEngine: any;
  let magpieModels: any;
  /** The OFM extension platform: marketplace client, sandboxed channel host, lane. */
  let extensions: any;
  let eac: any;
  let timer: any;
  let refreshInFlight: Promise<any> | undefined;
  let closing: Promise<void> | undefined;
  let stopped = false;
  let relay: any;
  let relayTarget: any;
  let relayRequestedPort: number | undefined;
  let relayError: string | null = null;
  let relayChanges: Promise<any> = Promise.resolve();
  const lanState = () => {
    const value = stores.settings.get();
    const addresses = rankLanAddresses(os.networkInterfaces());
    return {
      enabled: value.standaloneLanEnabled === true,
      running: relay !== undefined,
      host: relay?.host ?? "0.0.0.0",
      requestedPort: value.standaloneLanPort ?? 0,
      port: relay?.port ?? null,
      addresses,
      baseUrls: relay
        ? addresses.map((address) => `http://${address}:${relay.port}/v1`)
        : [],
      error: relayError,
    };
  };
  async function closeRelay() {
    const current = relay;
    const target = relayTarget;
    relay = undefined;
    relayTarget = undefined;
    relayRequestedPort = undefined;
    await Promise.all([current?.close(), target?.close()]);
  }
  function reconcileRelay() {
    relayChanges = relayChanges.then(async () => {
      const value = stores.settings.get();
      const wantedPort = value.standaloneLanPort ?? 0;
      relayError = null;
      if (
        stopped ||
        value.enabled === false ||
        value.standaloneLanEnabled !== true
      ) {
        await closeRelay();
        return;
      }
      if (relay && relayRequestedPort === wantedPort) return;
      await closeRelay();
      try {
        if (
          typeof value.standaloneLanKey !== "string" ||
          value.standaloneLanKey === "" ||
          value.standaloneLanKey === value.forwardKey
        ) {
          settingsPersist({ standaloneLanKey: generateKey() });
        }
        // The shared relay targets IPv4 loopback. An IPv6 management bind needs
        // a separate inference-only loopback target, with no management handler.
        if (listener.server.address().address !== "127.0.0.1") {
          relayTarget = await startForwardServer({
            config: () => ({
              host: "127.0.0.1",
              port: 0,
              enabled: !stopped && stores.settings.get().enabled !== false,
              key: stores.settings.get().forwardKey,
            }),
            complete: runtime.complete,
            modelRows: runtime.publicModelRows,
          });
        }
        const targetPort = relayTarget?.port ?? listener.port;
        const started: any = await startRelay({
          config: () => ({
            enabled:
              !stopped &&
              stores.settings.get().enabled !== false &&
              stores.settings.get().standaloneLanEnabled === true,
            host: "0.0.0.0",
            port: wantedPort,
            targetPort,
            lanKey: stores.settings.get().standaloneLanKey,
            localKey: stores.settings.get().forwardKey,
          }),
          log: (message: string) =>
            logger.warn?.(`our-free-model standalone LAN: ${message}`),
        });
        relay = started;
        relayRequestedPort = wantedPort;
        if (
          stopped ||
          stores.settings.get().enabled === false ||
          stores.settings.get().standaloneLanEnabled !== true
        )
          await closeRelay();
      } catch (error: any) {
        await closeRelay();
        relayError = `LAN relay could not start (${/^[A-Z0-9_]+$/.test(error.code ?? "") ? error.code : "START_FAILED"})`;
        logger.warn?.(relayError);
      }
    });
    return relayChanges;
  }
  function settingsPersist(patch: Record<string, unknown>) {
    const previous = stores.settings.get();
    stores.settings.update(patch);
    stores.settings.flush();
    if (stores.settings.writeFailed) {
      stores.settings.value = previous;
      throw new Error("could not persist the standalone LAN settings");
    }
  }
  try {
    stores = createRuntimeStores({ dataDir, logger });
    const { settings } = stores;
    const savedPort = settings.get().standalonePort;
    const requestedPort =
      port ??
      (Number.isInteger(savedPort) && savedPort >= 0 && savedPort <= 65535
        ? savedPort
        : 18900);
    const existingKey = settings.get().forwardKey;
    const key =
      typeof existingKey === "string" && existingKey !== ""
        ? existingKey
        : generateKey();
    const savedLanPort = settings.get().standaloneLanPort;
    settings.update({
      forwardKey: key,
      managementKey:
        typeof settings.get().managementKey === "string" &&
        settings.get().managementKey !== "" &&
        settings.get().managementKey !== key
          ? settings.get().managementKey
          : generateKey(),
      standaloneLanEnabled:
        lanEnabled ?? settings.get().standaloneLanEnabled === true,
      standaloneLanPort:
        lanPort ??
        (Number.isInteger(savedLanPort) &&
        savedLanPort >= 0 &&
        savedLanPort <= 65535
          ? savedLanPort
          : 0),
      ...(probe === undefined ? {} : { standaloneProbe: probe === true }),
    });
    settings.flush();
    if (settings.writeFailed)
      throw new Error("could not persist the standalone API key");
    eac = createStandaloneEac({
      dataDir,
      ...(process.env.OFM_TEST_UPSTREAM
        ? { openExternal: async () => false }
        : {}),
      onSaved: () => {
        void runtime
          ?.refreshSealedLane()
          .catch((error: any) =>
            logger.warn?.(`EAC 清单刷新失败：${error.message}`),
          );
      },
    });
    subscriptions = createSubscriptions({ dataDir, ...subscriptionOptions });
    const subscriptionRuntime = createSubscriptionRuntime({
      subscriptions,
      stats: stores.stats,
      logger,
    });
    // The model workspace: the same embedded engine the plugin's settings page
    // uses, so both products answer "which providers, which models" the same way.
    magpieEngine = createMagpieEngine({ dataDir, logger });
    // The extension runtime is created just below; the lazy reference gives the
    // magpie lane the enhancement-hook seam without reordering boot.
    let extensionHookRuntime: any = null;
    magpieModels = createMagpieModels({
      engine: magpieEngine,
      stats: stores.stats,
      logger,
      onChanged: () => runtime?.syncAggregateCatalog?.(),
      extensionRuntime: () => extensionHookRuntime,
    });
    const combinedSubscriptionRuntime = combineSubscriptionRuntimes(
      magpieModels,
      subscriptionRuntime,
    );
    // The OFM extension platform, same as the plugin's: the marketplace client,
    // the sandboxed channel host, and the lane they contribute.
    extensions = createExtensionRuntime({
      dataDir,
      logger,
      hostVersion: VERSION,
      onCatalogChanged: () => {
        try {
          runtime?.syncExtensionCatalog?.();
        } catch {
          /* boot ordering */
        }
      },
    });
    extensionHookRuntime = extensions;
    // Built-ins register through the same kernel a third-party plugin uses: one
    // list in the plugin center, not two worlds.
    for (const descriptor of builtinDescriptors())
      extensions.registerBuiltin(descriptor);
    runtime = createModelRuntime({
      ...stores,
      logger,
      attributionUserAgent: `${PRODUCT}/${VERSION}`,
      sealedCredential: eac.credential,
      subscriptionRuntime: combinedSubscriptionRuntime,
      extensionRuntime: extensions,
    });
    channels = await createChannelRuntime({
      dataDir,
      logger,
      stats: stores.stats,
    });
    const core = runtime;
    runtime = {
      ...core,
      get egress() {
        return core.egress;
      },
      get gatewayLatency() {
        return core.gatewayLatency;
      },
      get catalog() {
        return [
          ...core.catalog,
          ...channels.publicModelRows().map((row: any) => ({
            ...row,
            contextWindow: row.context_window,
            maxOutput: row.max_tokens,
          })),
        ];
      },
      state: () => ({
        ...core.state(),
        catalog: [...core.catalog, ...channels.publicModelRows()],
      }),
      publicModelRows: () => {
        const rows = [
          ...core.publicModelRows(),
          ...channels.publicModelRows(),
        ];
        return rows.map((row: any) => {
          const id = String(row.id ?? "");
          const prefixed = /^ofm-/.test(id) ? id : `ofm-${row.channel ?? 'opencode'}/${id}`;
          return {
            ...row,
            id: prefixed,
            owned_by: "our-free-model",
          };
        });
      },
      complete: (request: any, onChunk: any) => {
        const model = String(request.model ?? "");
        const m = /^ofm-(kilo|opencode|eac|ext)\//.exec(model);
        if (m) request.model = model.slice(m[0].length);
        return channels.handles(request.model)
          ? channels.complete(request, onChunk)
          : core.complete(request, onChunk);
      },
      async refreshCatalog(options: any) {
        if (stopped) return;
        const [result, channelResult] = await Promise.all([
          core.refreshCatalog(options),
          channels.refresh(options).catch((error: any) => {
            if (!stopped) throw error;
          }),
        ]);
        if (options?.report)
          return {
            ...result,
            sources: { ...result.sources, ...channelResult?.sources },
          };
      },
    };
    management = createManagement({
      stores,
      runtime,
      channels,
      eac,
      subscriptions,
      workbenchOptions,
      magpieEngine,
      magpieModels,
      desktopPlatform,
      desktopArch,
      onEngineStarted: () => {
        settings.update({ magpieEnabled: true });
        settings.flush();
      },
      onSubscriptionsChanged: () => runtime?.syncAggregateCatalog?.(),
      info: () => ({
        product: PRODUCT,
        version: VERSION,
        dataDir,
        baseUrl: `http://${host === "::1" ? "[::1]" : host}:${listener?.port ?? requestedPort}`,
        automaticRefresh: refresh,
        networkMode: process.env.OFM_TEST_UPSTREAM ? "fixture" : "live",
        capabilities: {
          anonymous: true,
          kilo: true,
          eac: true,
          accountChannels: true,
          webUi: true,
          lan: true,
          modelWorkspace: true,
        },
        lan: lanState(),
      }),
      onSettingsChanged: async () => {
        if (!refreshInFlight) scheduleRefresh();
        await reconcileRelay();
      },
    });
    listener = await startForwardServer({
      config: () => ({
        host,
        port: requestedPort,
        enabled: settings.get().enabled !== false,
        key: settings.get().forwardKey,
      }),
      complete: runtime.complete,
      modelRows: runtime.publicModelRows,
      health: () => ({
        ok: true,
        service: PRODUCT,
        product: "standalone",
        version: VERSION,
        capabilities: {
          anonymous: true,
          kilo: true,
          eac: true,
          accountChannels: true,
          webUi: true,
        },
      }),
      handleRequest: async (req: any, res: any): Promise<boolean> => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (!url.pathname.startsWith("/api/management")) return false;
        await management.handleRequest(req, res);
        return true;
      },
      log: (message: string) =>
        logger.warn?.(`our-free-model standalone: ${message}`),
    });
    management.setPort(listener.port);
    settings.update({ standalonePort: listener.port });
    settings.flush();
    // Resume the workspace only when it was running at the last shutdown: the
    // engine is a child process, and starting one nobody asked for would spend
    // memory on every launch.
    if (settings.get().magpieEnabled === true) {
      void magpieEngine
        .start()
        .then(() => magpieModels.refresh())
        .catch(() => {
          logger.warn?.(
            "our-free-model standalone: model workspace could not resume",
          );
        });
    }
    await reconcileRelay();

    void extensions.init().catch((error: any) => {
      logger.warn?.(
        `our-free-model standalone: extension mount failed (${error?.message ?? error})`,
      );
    });
    if (!process.env.OFM_TEST_UPSTREAM)
      extensions.startWatching({ intervalMs: 2000 });
    void extensions.refreshRegistry().catch(() => {});
    // The marketplace index refreshes on its own cadence too: an update that
    // lands upstream should reach the Installed tab without the user opening
    // the market first. The TTL cache keeps ticks cheap; failures are silent.
    const registryTimer = setInterval(
      () => {
        void extensions.refreshRegistry().catch(() => {});
        // Same contract as the plugin side: the automatic updater rides the
        // registry tick and only ever installs a soaked, still-enabled update.
        if (settings.get().autoUpdateExtensions === true)
          void extensions.autoUpdate().catch(() => {});
      },
      6 * 60 * 60 * 1000,
    );
    registryTimer.unref?.();

    const scheduleRefresh = () => {
      clearTimeout(timer);
      if (stopped || !refresh) return;
      const minutes = Number(settings.get().probeIntervalMinutes);
      timer = setTimeout(
        () => {
          void refreshModels();
        },
        (Number.isFinite(minutes) && minutes > 0 ? Math.max(1, minutes) : 15) *
          60_000,
      );
      timer.unref?.();
    };
    const refreshModels = (force = false) => {
      if (refreshInFlight) return refreshInFlight;
      // Automatic availability probing is disabled by owner policy: periodic and
      // boot refreshes only reload the listing. The management "probe" action
      // still asks for an explicit probe through the runtime API.
      refreshInFlight = runtime
        .refreshCatalog({ probe: false, force })
        .catch((error: any) => {
          if (!stopped)
            logger.warn?.(
              `our-free-model standalone: catalog refresh failed (${error?.message ?? error})`,
            );
        })
        .finally(() => {
          refreshInFlight = undefined;
          scheduleRefresh();
        });
      return refreshInFlight;
    }
    // 启动与周期刷新只更新清单，不自动探测；手动“探测可用性”仍走运行时 API。
    const ready = Promise.all([
      channels.ready,
      refresh ? refreshModels(false) : Promise.resolve(),
    ]);
    return {
      product: PRODUCT,
      version: VERSION,
      dataDir,
      url: `http://${host === "::1" ? "[::1]" : host}:${listener.port}`,
      managementUrl: `http://${host === "::1" ? "[::1]" : host}:${listener.port}/${management.bootstrapFragment}`,
      port: listener.port,
      keyFile: path.join(dataDir, "settings.json"),
      runtime,
      channels,
      ready,
      get lan() {
        return lanState();
      },
      close() {
        if (closing !== undefined) return closing;
        stopped = true;
        clearTimeout(timer);
        clearInterval(registryTimer);
        const managementClosing = management.dispose();
        eac.dispose();
        magpieModels?.close();
        const engineClosing = magpieEngine?.close();
        extensions?.dispose();
        runtime.dispose();
        closing = (async () => {
          try {
            await relayChanges;
            await Promise.all([
              managementClosing,
              closeRelay(),
              listener.close(),
              channels.close(),
              engineClosing,
            ]);
          } finally {
            try {
              stores.dispose();
            } finally {
              await releaseLock();
            }
          }
        })();
        return closing;
      },
    };
  } catch (error) {
    stopped = true;
    clearTimeout(timer);
    await management?.dispose();
    eac?.dispose();
    magpieModels?.close();
    await magpieEngine?.close();
    runtime?.dispose();
    await relayChanges;
    await closeRelay();
    if (listener) await listener.close();
    await channels?.close();
    try {
      stores?.dispose();
    } finally {
      await releaseLock();
    }
    throw error;
  }
}
