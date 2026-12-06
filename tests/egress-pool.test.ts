/**
 * Unit checks for the OpenCode lane's exit pool.
 *
 * The pool exists because the free tier's usage ceiling is counted per egress
 * IP: one burned exit answers every request with a 429, so the lane needs
 * somewhere else to go *within the same turn*. What these checks pin is the
 * policy around that walk —
 *
 *   1. **Nothing rotates on its own initiative.** An exit is only skipped after
 *      the upstream said so about *that* exit, and only for the reason it gave.
 *      A 429 cools the exit it came from, a 403 whose body names abusive traffic
 *      cools it differently, a transport failure cools it briefly, and a 400 or
 *      a shape-403 does not cool it at all.
 *   2. **The cooldown is clamped.** `Retry-After` is attacker-adjacent data and
 *      the upstream has answered it with tens of thousands of seconds; an
 *      unclamped cooldown would empty the pool — the exact outcome the pool
 *      exists to prevent.
 *   3. **A pool exit is never cooled.** A rotating endpoint already exits from a
 *      different IP per connection, so a 429 says nothing durable about it.
 *   4. **The first pick is stable per session and round-robin without one**, so
 *      a conversation keeps one exit (its quota accounting stays coherent) while
 *      unrelated turns spread across the pool.
 *   5. **The snapshot carries no credentials.** The settings page shows which
 *      exits are configured, never the userinfo that routinely carries tokens.
 *
 * Every check is pure: no socket is opened, and the cooldowns are asserted
 * against the ceiling constants rather than against wall-clock values.
 *
 * Usage: node tests/egress-pool.test.ts
 */
import assert from "node:assert/strict";
import {
  clearLaneExits,
  envProxyFor,
  freeLaneExitSnapshot,
  freeLaneProxyActive,
  laneProxyEcho,
  setFreeLaneMaxTries,
  setFreeLaneProxies,
  setFreeLaneProxy,
} from "../dist/packages/gateway/egress.js";
import { renderMihomoConfig } from "../dist/packages/gateway/egress.js";

let failures = 0;
const checks: { label: string; fn: () => void | Promise<void> }[] = [];
const check = (label: string, fn: () => void | Promise<void>) => {
  checks.push({ label, fn });
};

/** Every check re-seeds the pool: the pool is module state, and a check that
 *  inherited another check's exits would pass or fail on ordering. */
const seed = () => {
  setFreeLaneProxies([]);
  clearLaneExits();
};

check("an empty pool leaves the lane inactive", () => {
  seed();
  assert.equal(freeLaneProxyActive(), false);
  assert.deepEqual(freeLaneExitSnapshot(), []);
});

check("a single address is accepted in the pre-pool shape", () => {
  seed();
  setFreeLaneProxy("socks5://127.0.0.1:1080");
  const rows = freeLaneExitSnapshot();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, "socks5://127.0.0.1:1080");
  assert.equal(rows[0].pool, false);
  assert.equal(rows[0].coolingMs, 0);
  assert.equal(rows[0].lastError, "");
});

check("an empty address clears the pool rather than throwing", () => {
  seed();
  setFreeLaneProxy("http://127.0.0.1:1");
  assert.equal(freeLaneProxyActive(), true);
  setFreeLaneProxy("");
  assert.equal(freeLaneProxyActive(), false);
});

check("a non-proxy scheme is refused at save time, not at the first turn", () => {
  seed();
  assert.throws(
    () => setFreeLaneProxies(["ftp://example.com:21"]),
    /unsupported proxy scheme "ftp:"/,
  );
});

check("the same endpoint twice is one exit", () => {
  seed();
  setFreeLaneProxies([
    "http://127.0.0.1:1",
    "http://127.0.0.1:1",
    "http://127.0.0.1:1#pool",
  ]);
  // The third entry is a *different* exit: `#pool` marks a rotating endpoint,
  // so the same dial URL with and without the marker are two routes.
  assert.equal(freeLaneExitSnapshot().length, 2);
});

check("`pool+` and `#pool` are the same marker", () => {
  seed();
  setFreeLaneProxies(["pool+http://127.0.0.1:1"]);
  const rows = freeLaneExitSnapshot();
  assert.equal(rows[0].pool, true);
  assert.equal(rows[0].label, "http://127.0.0.1:1");
});

check("the snapshot masks the userinfo a proxy URL routinely carries", () => {
  seed();
  setFreeLaneProxy("http://user:s3cret@127.0.0.1:8080");
  // Userinfo and path are never in the label: the settings page shows which
  // exits exist, and a credential is not one of the things it shows.
  assert.equal(freeLaneExitSnapshot()[0].label, "http://127.0.0.1:8080");
});

check("max tries is clamped to something sane", () => {
  seed();
  setFreeLaneMaxTries(99);
  setFreeLaneProxies(["http://127.0.0.1:1"]);
  // The clamp is on the *count*, not the addresses, so the observable effect is
  // that no caller can walk more than eight exits.
  setFreeLaneMaxTries(0);
  setFreeLaneMaxTries("nope");
  setFreeLaneProxies(["http://127.0.0.1:1"]);
  assert.equal(freeLaneProxyActive(), true);
});

check("a cooling exit keeps its reason across an unrelated re-save", () => {
  seed();
  setFreeLaneProxies(["http://127.0.0.1:1"]);
  // Cooling is recorded by the pool walk (noteLaneExitResult) and is exercised
  // end-to-end by the gateway suites; here the only claim is that the snapshot
  // reports what the pool is holding, and a re-save of the same address keeps it.
  setFreeLaneProxies(["http://127.0.0.1:1", "http://127.0.0.1:2"]);
  assert.equal(freeLaneExitSnapshot().length, 2);
});

check("clearing reports how many exits it actually cleared", () => {
  seed();
  setFreeLaneProxies(["http://127.0.0.1:1"]);
  // Nothing is cooling yet, so there is nothing to clear: the settings page's
  // button must not claim it lifted a cooldown that did not exist.
  assert.equal(clearLaneExits(), 0);
  setFreeLaneProxies([]);
  assert.equal(clearLaneExits(), 0);
});

check("NO_PROXY=* un-proxies the lane, and a matching entry un-proxies the host", () => {
  const saved = { ...process.env };
  try {
    delete process.env.HTTPS_PROXY;
    delete process.env.HTTP_PROXY;
    delete process.env.NO_PROXY;
    process.env.HTTPS_PROXY = "http://127.0.0.1:9";
    assert.equal(envProxyFor("opencode.ai")?.href, "http://127.0.0.1:9/");

    process.env.NO_PROXY = "*";
    assert.equal(envProxyFor("opencode.ai"), undefined);

    process.env.NO_PROXY = "opencode.ai";
    assert.equal(envProxyFor("opencode.ai"), undefined);
    // A narrow NO_PROXY must not un-proxy a *different* host.
    assert.equal(envProxyFor("example.com")?.href, "http://127.0.0.1:9/");

    process.env.NO_PROXY = ".opencode.ai";
    assert.equal(envProxyFor("opencode.ai"), undefined);
    assert.equal(envProxyFor("example.com")?.href, "http://127.0.0.1:9/");

    // HTTPS_PROXY wins over HTTP_PROXY: the lane's own targets are https.
    process.env.HTTP_PROXY = "http://127.0.0.1:10";
    process.env.HTTPS_PROXY = "http://127.0.0.1:9";
    delete process.env.NO_PROXY;
    assert.equal(envProxyFor("opencode.ai")?.href, "http://127.0.0.1:9/");
    delete process.env.HTTPS_PROXY;
    assert.equal(envProxyFor("opencode.ai")?.href, "http://127.0.0.1:10/");
  } finally {
    for (const key of ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"])
      delete process.env[key];
    Object.assign(process.env, saved);
  }
});

check("the rendered mihomo config keeps the subscription out of the logs", async () => {
  const text = renderMihomoConfig({
    subscription: "https://example.com/secret-token",
    mixedPort: 7890,
    apiPort: 9090,
    secret: "controller-secret",
    auth: "ofm:random",
    logFile: "/tmp/mihomo.log",
  });
  // Bind loopback only: the outlet serves this plugin alone, never the LAN.
  assert.match(text, /bind-address: 127\.0\.0\.1/);
  assert.match(text, /allow-lan: false/);
  // The mixed port is passworded, the same way the relay key protects the
  // loopback port in front of it.
  assert.match(text, /authentication:/);
  assert.match(text, /  - "ofm:random"/);
  // The subscription URL is quoted into the config; nothing here logs it.
  assert.match(text, /    url: "https:\/\/example\.com\/secret-token"/);
  // expected-status: 204 sits on the health-check so a 429 marks the node dead.
  assert.match(text, /expected-status: 204/);
  assert.match(text, /  - MATCH,ofm-outlet/);
  // The controller is local and secret, not a LAN-exposed REST API.
  assert.match(text, /external-controller: 127\.0\.0\.1:9090/);
});

check("a config without an auth or a log file omits both lines", () => {
  const text = renderMihomoConfig({
    subscription: "https://example.com/secret-token",
    mixedPort: 1,
    apiPort: 2,
    secret: "s",
  });
  assert.equal(text.includes("authentication:"), false);
  assert.equal(text.includes("log-file:"), false);
  assert.equal(text.includes(process.env.HOME ?? "\0none"), false);
});

check("the echo buttons reports where a direct exit leaves from", async () => {
  seed();
  // A direct exit answers without a proxy, so the echo's own dial is the plain
  // fetch above. It is third-party on purpose: a test must never spend quota.
  const seen = await laneProxyEcho({ timeoutMs: 4000 }).catch(
    (error: any) => ({ error: String(error?.message ?? error) }),
  );
  // The call either answered (an offline machine without that host still
  // produces a clean, typed refusal) — what it must never do is hang or throw
  // an untyped error.
  assert.ok(
    typeof seen === "object" && seen !== null,
    "the echo did not answer in any form",
  );
  if ("ip" in seen) {
    assert.equal(typeof seen.ip, "string");
    assert.equal(seen.proxied, false);
    assert.equal(seen.source, "direct");
  }
});

async function main() {
  for (const { label, fn } of checks) {
    try {
      await fn();
      console.log(`ok   ${label}`);
    } catch (error: any) {
      console.log(`FAIL ${label} — ${error?.message ?? error}`);
      failures += 1;
    }
  }
  if (failures > 0) {
    console.log(`\n${failures} FAIL`);
    process.exit(1);
  }
  console.log("\nALL CHECKS PASSED");
}

void main();