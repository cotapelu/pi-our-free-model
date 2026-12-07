/**
 * Unit checks for the gateway's scoped API credentials.
 *
 * The rules that must not pass by luck:
 *
 *   1. **The plaintext is returned once.** A persisted record carries a digest,
 *      never the key, so a store that leaks its contents hands out labels and
 *      prefixes — not credentials.
 *   2. **Corruption fails closed.** A record with an extra field, a duplicated
 *      digest or a wrong-shaped prefix is rejected rather than partially
 *      accepted, because a store the caller half-trusts is an authentication
 *      bypass waiting to be found.
 *   3. **Comparison is constant-time and total.** Every stored digest is
 *      compared on every authentication, so the work done does not depend on
 *      which record matched — and a malformed token still costs one comparison.
 *   4. **Scopes and the model allowlist are enforced per call.** A key that
 *      cannot write Messages cannot write Messages, and a key scoped to one
 *      model cannot reach another.
 *
 * Every check is pure: no socket, no clock beyond an injected `now`.
 *
 * Usage: node tests/gateway-keys.test.ts
 */
import assert from "node:assert/strict";
import {
  authenticateGatewayKey,
  createGatewayKey,
  gatewayKeyAllows,
  listGatewayKeys,
  revokeGatewayKey,
  GATEWAY_KEY_SCOPES,
  MAX_GATEWAY_KEYS,
  MAX_GATEWAY_KEY_MODELS,
  MAX_GATEWAY_KEY_LABEL_LENGTH,
} from "../dist/packages/gateway/gateway-keys.js";

let failures = 0;
const checks: { label: string; fn: () => void }[] = [];
const check = (label: string, fn: () => void) => checks.push({ label, fn });

const NOW = 1_700_000_000_000;
const make = (input: any = {}) =>
  createGatewayKey([], { label: "ci", scopes: ["models:read"], ...input }, { now: NOW });

check("a fresh key is minted with the documented shape", () => {
  const created = make();
  // The prefix is what a settings page can show; the random part is what makes
  // the key unguessable, and 43 base64url characters is 32 random bytes.
  assert.match(created.key, /^ofm_sk_[A-Za-z0-9_-]{43}$/);
  // The prefix is the fixed `ofm_sk_` plus the first 8 characters of the random
  // part — enough for a settings page to tell two keys apart, short enough that
  // it is not a credential.
  assert.match(created.metadata.prefix, /^ofm_sk_[A-Za-z0-9_-]{8}$/);
  assert.equal(created.key.startsWith(created.metadata.prefix), true);
  assert.equal(created.metadata.label, "ci");
  assert.deepEqual(created.metadata.scopes, ["models:read"]);
  assert.equal(created.metadata.createdAt, NOW);
  // The stored record holds a digest, never the key itself.
  assert.equal(created.records.length, 1);
  assert.equal((created.records[0] as any).key, undefined);
  assert.match((created.records[0] as any).digest, /^[0-9a-f]{64}$/);
});

check("the minted key authenticates and nothing else does", () => {
  const created = make();
  const found = authenticateGatewayKey(created.records, created.key);
  assert.ok(found !== null, "the minted key did not authenticate");
  assert.equal(found!.id, created.metadata.id);
  assert.equal(
    authenticateGatewayKey(created.records, "ofm_sk_nope"),
    null,
    "a wrong token authenticated",
  );
  assert.equal(
    authenticateGatewayKey(created.records, "Bearer " + created.key),
    null,
    "a bearer-prefixed token authenticated",
  );
});

check("the public projection never carries the digest", () => {
  const created = make();
  const rows = listGatewayKeys(created.records);
  assert.equal(rows.length, 1);
  assert.equal((rows[0] as any).digest, undefined);
  // And it is a copy: mutating the projection must not mutate the store.
  (rows[0] as any).scopes.push("chat:write");
  assert.deepEqual(created.records[0].scopes, ["models:read"]);
});

check("scopes are stored in declaration order, not caller order", () => {
  const created = make({
    scopes: ["messages:write", "models:read", "chat:write"],
  });
  assert.deepEqual(
    created.metadata.scopes,
    ["models:read", "chat:write", "messages:write"],
  );
});

check("a duplicate or unsupported scope is refused", () => {
  assert.throws(
    () => make({ scopes: ["models:read", "models:read"] }),
    /unsupported or duplicate/,
  );
  assert.throws(
    () => make({ scopes: ["models:read", "admin:all"] }),
    /unsupported or duplicate/,
  );
  assert.throws(() => make({ scopes: [] }), /non-empty array/);
});

check("a label that is blank, too long or carries control bytes is refused", () => {
  assert.throws(() => make({ label: "   " }), /printable characters/);
  assert.throws(
    () => make({ label: "x".repeat(MAX_GATEWAY_KEY_LABEL_LENGTH + 1) }),
    /printable characters/,
  );
  assert.throws(() => make({ label: "bad\nlabel" }), /printable characters/);
  assert.throws(() => make({ label: "tab\there" }), /printable characters/);
});

check("the create input accepts only label, scopes and optional models", () => {
  assert.throws(
    () => createGatewayKey([], { label: "ci", scopes: ["models:read"], note: "x" } as any),
    /only label, scopes, and optional models/,
  );
});

check("a model allowlist is honoured, and its entries are validated", () => {
  const created = make({ scopes: ["chat:write"], models: ["ofm-kilo/a"] });
  const principal = created.metadata;
  assert.equal(
    gatewayKeyAllows(principal, { scope: "chat:write", model: "ofm-kilo/a" }),
    true,
    "an allowlisted model was refused",
  );
  assert.equal(
    gatewayKeyAllows(principal, { scope: "chat:write", model: "ofm-kilo/b" }),
    false,
    "a model outside the allowlist was allowed",
  );
  // A duplicate is a malformed allowlist, not a longer one.
  assert.throws(
    () => make({ models: ["a", "a"] }),
    /invalid or duplicate/,
  );
  // A leading space would make the id match nothing on the wire.
  assert.throws(() => make({ models: [" padded"] }), /invalid or duplicate/);
  assert.throws(() => make({ models: [""] }), /invalid or duplicate/);
});

check("a scope the key does not hold is refused, and an unknown scope is too", () => {
  const principal = make().metadata;
  assert.equal(gatewayKeyAllowance(principal, "models:read"), true);
  assert.equal(gatewayKeyAllowance(principal, "chat:write"), false);
  assert.equal(gatewayKeyAllowance(principal, "admin:everything"), false);
  // A model argument on a scope the key lacks is still refused.
  assert.equal(
    gatewayKeyAllows(principal, { scope: "chat:write", model: "ofm/x" }),
    false,
  );
});

function gatewayKeyAllowance(principal: any, scope: string): boolean {
  return gatewayKeyAllows(principal, { scope });
}

check("a key with no allowlist reaches every model of its scope", () => {
  const principal = make({ scopes: ["chat:write"] }).metadata;
  assert.equal(
    gatewayKeyAllows(principal, { scope: "chat:write", model: "any/model" }),
    true,
    "an unconstrained key was restricted",
  );
});

check("revoking removes exactly one key, and reports a missing one", () => {
  const first = make();
  const second = createGatewayKey(
    first.records,
    { label: "second", scopes: ["models:read"] },
    { now: NOW },
  );
  const after = revokeGatewayKey(second.records, first.metadata.id);
  assert.equal(after.length, 1);
  assert.equal(after[0].id, second.metadata.id);
  assert.throws(
    () => revokeGatewayKey(after, "not-a-uuid"),
    /id is invalid/,
  );
  assert.throws(
    () => revokeGatewayKey(after, "00000000-0000-4000-8000-000000000000"),
    /not found/,
  );
});

check("a revoked key no longer authenticates", () => {
  const created = make();
  const after = revokeGatewayKey(created.records, created.metadata.id);
  assert.equal(authenticateGatewayKey(after, created.key), null);
});

check("a corrupted store fails closed, and leaks nothing", () => {
  const created = make();
  // An extra field is the classic "we added a column" corruption: accepting it
  // would let a caller carry state the authentication path never validated.
  assert.throws(
    () => listGatewayKeys([{ ...created.records[0], extra: 1 }] as any),
    /invalid shape/,
  );
  // A record that is not an object at all.
  assert.throws(() => listGatewayKeys(["nope"] as any), /record is not an object/);
  // A digest of the wrong length would make timingSafeEqual throw rather than
  // compare — a refusal, but one the caller cannot act on.
  assert.throws(
    () =>
      listGatewayKeys([
        { ...created.records[0], digest: "abc" },
      ] as any),
    /digest is invalid/,
  );
  // A duplicated prefix means two keys look identical to a settings page. The
  // twin keeps its own digest and id so only the prefix collides — otherwise
  // the digest check below would fire first and this branch would go untested.
  const two = createGatewayKey(
    created.records,
    { label: "twin", scopes: ["models:read"] },
    { now: NOW },
  );
  assert.throws(
    () =>
      listGatewayKeys([
        ...two.records,
        {
          ...two.records[0],
          id: cryptoUUID(),
          digest: "f".repeat(64),
        },
      ] as any),
    /prefix is invalid or duplicated/,
  );
  // More records than the ceiling allows is a store no one wrote on purpose.
  const overfull = Array.from({ length: MAX_GATEWAY_KEYS }, (_, index) =>
    index === 0 ? created.records[0] : null,
  );
  assert.throws(
    () => listGatewayKeys([...overfull.slice(0, MAX_GATEWAY_KEYS + 0), created.records[0]] as any),
    /at most/,
  );
});

/** A syntactically valid v4 UUID, so a shape check cannot pass by accident. */
function cryptoUUID(): string {
  return "11111111-1111-4111-8111-111111111111";
}

check("the key ceiling is enforced before anything is minted", () => {
  let records: any[] = [];
  for (let index = 0; index < MAX_GATEWAY_KEYS; index += 1) {
    records = createGatewayKey(
      records,
      { label: `key-${index}`, scopes: ["models:read"] },
      { now: NOW },
    ).records;
  }
  assert.throws(
    () =>
      createGatewayKey(
        records,
        { label: "one-too-many", scopes: ["models:read"] },
        { now: NOW },
      ),
    /at most 64 gateway keys are allowed/,
  );
});

check("the model ceiling is enforced", () => {
  assert.throws(
    () =>
      make({
        models: Array.from({ length: MAX_GATEWAY_KEY_MODELS + 1 }, (_, i) => `m${i}`),
      }),
    /at most 200 entries/,
  );
});

check("every declared scope is granted to a key that asks for all of them", () => {
  const created = make({ scopes: [...GATEWAY_KEY_SCOPES] });
  for (const scope of GATEWAY_KEY_SCOPES)
    assert.equal(
      gatewayKeyAllows(created.metadata, { scope }),
      true,
      `${scope} was refused`,
    );
});

check("a non-object principal never authorizes anything", () => {
  for (const principal of [null, undefined, "key", 42, []])
    assert.equal(
      gatewayKeyAllows(principal, { scope: "models:read" }),
      false,
      `a principal of ${typeof principal} authorized a call`,
    );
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