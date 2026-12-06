/**
 * Unit checks for the exit-pool *walk* — what the free lane does when one exit
 * is spent.
 *
 * These checks start a real CONNECT+TLS stand-in per exit, because the walk's
 * whole point is what happens *between* exits: a 429 on exit A must move to exit
 * B inside the same turn, a shape refusal must not, and a cooled exit must not
 * be dialled again. Asserting that through a stand-in rather than a mock means
 * the dial, the framing and the cooldown are all exercised for real.
 *
 * The stand-in answers CONNECT and then serves the tunnelled HTTPS request
 * itself, so nothing leaves the machine and no quota is spent — the same
 * discipline `tests/egress-relay.test.ts` uses. Because the lane's own host name
 * is fixed to `opencode.ai` (that name is what routes a request onto the pool),
 * the stand-in's certificate is self-signed for that name and verification is
 * switched off **inside this process only**: this suite dials nothing else, and
 * the setting is read by Node at connect time rather than at startup, so it can
 * be scoped this narrowly.
 *
 * Usage: node tests/egress-pool-walk.test.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";

// Read at connect time by Node's TLS stack; scoped to this process, which dials
// only its own stand-ins.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const {
  egressFetch,
  freeLaneExitSnapshot,
  setFreeLaneProxies,
} = await import("../dist/packages/gateway/egress.js");

let failures = 0;
const checks: { label: string; fn: () => void | Promise<void> }[] = [];
const check = (label: string, fn: () => void | Promise<void>) => {
  checks.push({ label, fn });
};

/** A self-signed certificate for the lane's own host, minted per run. */
function selfSigned(): { key: string; cert: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ofm-pool-cert-"));
  const key = path.join(dir, "key.pem");
  const cert = path.join(dir, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-nodes",
      "-subj",
      "/CN=opencode.ai",
    ],
    { stdio: "ignore" },
  );
  return { key: fs.readFileSync(key, "utf8"), cert: fs.readFileSync(cert, "utf8") };
}

const CERT = selfSigned();

/** What one exit answers, and what it saw. */
interface Exit {
  port: number;
  status: number;
  body: string;
  headers: Record<string, string>;
  hits: { method: string; target: string }[];
  close: () => Promise<void>;
}

/**
 * A CONNECT stand-in that also answers the HTTPS request tunnelled through it.
 *
 * The walk dials each exit exactly once per attempt, so `hits` is the record of
 * which exits were actually used — the assertion target for "did the walk move
 * on, or did it spend the same exit twice".
 */
async function exit(
  status: number,
  body: string,
  headers: Record<string, string> = {},
): Promise<Exit> {
  const hits: { method: string; target: string }[] = [];
  const server = net.createServer((socket: net.Socket) => {
    let tunneled = false;
    let buffer = "";
    const answer = (secure: tls.TLSSocket) => {
      const reason =
        status === 429
          ? "Too Many Requests"
          : status === 403
            ? "Forbidden"
            : status === 400
              ? "Bad Request"
              : "OK";
      const head = [
        `HTTP/1.1 ${status} ${reason}`,
        ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`),
        "content-length: " + Buffer.byteLength(body),
        "connection: close",
        "",
        "",
      ].join("\r\n");
      secure.end(head + body);
    };
    socket.on("data", (chunk: Buffer) => {
      if (!tunneled) {
        const text = chunk.toString("latin1");
        const at = text.indexOf("\r\n\r\n");
        if (at === -1) return;
        // The 200 is what a working CONNECT proxy answers; the rest of the chunk
        // is the first bytes of the ClientHello the walk tunnels through it.
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        tunneled = true;
        const rest = text.slice(at + 4);
        if (rest !== "") socket.unshift(Buffer.from(rest, "latin1"));
        const secure = new tls.TLSSocket(socket, {
          isServer: true,
          key: CERT.key,
          cert: CERT.cert,
        });
        secure.on("error", () => socket.destroy());
        secure.on("data", (secured: Buffer) => {
          buffer += secured.toString("latin1");
          const end = buffer.indexOf("\r\n\r\n");
          if (end === -1) return;
          const request = buffer.slice(0, end);
          buffer = buffer.slice(end + 4);
          const [method, target] = request.split(" ");
          if (method !== undefined && target !== undefined)
            hits.push({ method, target });
          answer(secure);
        });
        return;
      }
    });
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as net.AddressInfo;
  return {
    port,
    status,
    body,
    headers,
    hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** The lane URL. Only this host and path take the exit pool. */
const LANE = "https://opencode.ai/inference/v1/models";
const ABUSE_BODY =
  '{"error":{"message":"Your IP was flagged: abusive traffic detected"}}';

/**
 * Which exits the walk actually used, and how the pool priced each one.
 *
 * The first pick is round-robin for a sessionless turn and hash-stable for a
 * session, so *which* exit is tried first is policy, not the point of these
 * checks: what matters is that exactly the exits that deserved a verdict got
 * one, and that no exit was spent twice.
 */
const pricing = () =>
  freeLaneExitSnapshot().map((row) => ({
    label: row.label,
    coolingMs: row.coolingMs,
    lastError: row.lastError,
  }));

const dials = (exits: Exit[]) =>
  exits.reduce((total, one) => total + one.hits.length, 0);

/** Seed the pool and put the transport on Node, so no Bun is required. */
const usePool = async (exits: Exit[]) => {
  setFreeLaneProxies([]);
  setFreeLaneProxies(exits.map((one) => `http://127.0.0.1:${one.port}`));
};

check("a 429 moves to the next exit inside the same turn", async () => {
  // Both exits answer 429, so wherever the round-robin starts, the walk must
  // spend a second exit before answering. One dial would mean it gave up.
  const first = await exit(429, '{"error":"quota"}', { "retry-after": "120" });
  const second = await exit(429, '{"error":"quota"}', { "retry-after": "120" });
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([first, second]);
    const response = await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    assert.equal(
      dials([first, second]),
      2,
      "the walk did not spend a second exit on a 429",
    );
    // The caller gets the last exit's own verdict, not a synthesized one.
    assert.equal(response.status, 429);
    const cooled = pricing().filter((row) => row.coolingMs > 0);
    assert.equal(cooled.length, 2, "the 429s did not cool both exits");
    for (const row of cooled)
      assert.match(row.lastError, /quota window is closed/);
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await first.close();
    await second.close();
  }
});

check("a fresh exit ends the walk, and only the spent one is priced", async () => {
  const spent = await exit(429, '{"error":"quota"}', { "retry-after": "120" });
  const fresh = await exit(200, '{"ok":true}');
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([spent, fresh]);
    const response = await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    // Which exit the round-robin picked first is policy, so both shapes are
    // accepted — but they are the only two: either the walk started on the good
    // exit and stopped after one dial, or it started on the spent one, cooled
    // it and moved on. Anything else is a walk that spent an exit twice or
    // answered with a spent exit's verdict.
    assert.equal(response.status, 200, "the walk did not reach the fresh exit");
    const used = dials([spent, fresh]);
    const cooled = pricing().filter((row) => row.coolingMs > 0);
    assert.ok(
      (used === 1 && cooled.length === 0) || (used === 2 && cooled.length === 1),
      `the walk behaved as neither shape (dials=${used}, cooled=${cooled.length})`,
    );
    if (cooled.length === 1)
      assert.match(cooled[0].lastError, /quota window is closed/);
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await spent.close();
    await fresh.close();
  }
});

check("a huge Retry-After is clamped, so the pool never empties", async () => {
  // The measured live value: 70411 seconds is most of a day, and an unclamped
  // cooldown removes a good exit from the pool for all of it — and when every
  // exit is cooling the pool is bypassed entirely, which is the one outcome the
  // pool exists to prevent.
  const first = await exit(429, '{"error":"quota"}', {
    "retry-after": "70411",
  });
  const second = await exit(429, '{"error":"quota"}', {
    "retry-after": "70411",
  });
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([first, second]);
    await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    const cooled = pricing().filter((row) => row.coolingMs > 0);
    assert.equal(cooled.length, 2, "not every 429 cooled its exit");
    for (const row of cooled) {
      // The ceiling is 30 minutes: a cooldown longer than that is the bug.
      assert.ok(
        row.coolingMs <= 30 * 60 * 1000,
        `the cooldown was not clamped: ${row.coolingMs}ms`,
      );
      // And it must still be a cooldown: a clamp that removed it entirely
      // would leave a spent exit in the rotation, which is the same bug
      // wearing a different hat.
      assert.ok(row.coolingMs > 0, "the clamp removed the cooldown entirely");
    }
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await first.close();
    await second.close();
  }
});

check("a shape refusal is returned as-is and cools nothing", async () => {
  const first = await exit(400, '{"error":"bad request shape"}');
  const second = await exit(400, '{"error":"bad request shape"}');
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([first, second]);
    const response = await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    // A 400 is about the request, not the route: spending the remaining exits
    // on it would only produce the same answer from a different address.
    assert.equal(response.status, 400);
    assert.equal(dials([first, second]), 1, "a shape refusal burned a second exit");
    assert.equal(
      pricing().filter((row) => row.coolingMs > 0).length,
      0,
      "a shape refusal cooled the exit",
    );
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await first.close();
    await second.close();
  }
});

check("an IP-level 403 moves on and is priced by its own cooldown", async () => {
  const first = await exit(403, ABUSE_BODY);
  const second = await exit(403, ABUSE_BODY);
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([first, second]);
    const response = await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    // Both exits are flagged, so both are spent: the walk must have used both.
    assert.equal(dials([first, second]), 2, "the abuse refusal did not move on");
    assert.equal(response.status, 403);
    const cooled = pricing().filter((row) => row.coolingMs > 0);
    assert.equal(cooled.length, 2, "the abuse refusals did not cool both exits");
    for (const row of cooled) {
      // Abuse is not quota: it carries its own window, not the 429's.
      assert.match(row.lastError, /abusive traffic/);
    }
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await first.close();
    await second.close();
  }
});

check("a 403 that is not about the IP is returned whole, not peeked away", async () => {
  // The same status, a different meaning: a shape refusal must reach the caller
  // with its body intact, which is why the walk reads only a bounded prefix
  // before deciding whether the verdict is about the exit.
  const first = await exit(403, '{"error":"tool_choice is not allowed here"}');
  const second = await exit(403, '{"error":"tool_choice is not allowed here"}');
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([first, second]);
    const response = await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    assert.equal(response.status, 403);
    assert.equal(dials([first, second]), 1, "a shape 403 burned a second exit");
    const text = await response.text();
    assert.match(
      text,
      /tool_choice is not allowed here/,
      "the replayed body lost the upstream's message",
    );
    assert.equal(
      pricing().filter((row) => row.coolingMs > 0).length,
      0,
      "a shape 403 cooled the exit",
    );
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await first.close();
    await second.close();
  }
});

check("every exit spent still answers, with the last one's own verdict", async () => {
  const quota = await exit(429, '{"error":"quota"}', { "retry-after": "60" });
  const abuse = await exit(403, ABUSE_BODY);
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([quota, abuse]);
    const response = await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    // Two different reasons to be spent, so both exits are used wherever the
    // walk starts; the caller gets a real verdict either way, never an
    // invented "pool exhausted" error it cannot act on.
    assert.equal(dials([quota, abuse]), 2);
    assert.ok(
      response.status === 429 || response.status === 403,
      `the walk answered ${response.status}`,
    );
    const cooled = pricing().filter((row) => row.coolingMs > 0);
    assert.equal(cooled.length, 2, "the spent exits were not both cooled");
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await quota.close();
    await abuse.close();
  }
});

check("a session keeps its exit; a sessionless turn round-robins", async () => {
  const a = await exit(200, '{"ok":true}');
  const b = await exit(200, '{"ok":true}');
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([a, b]);
    // Turns of one session must land on the same exit: the quota accounting
    // for a conversation is per exit IP.
    for (let turn = 0; turn < 3; turn += 1) {
      await egressFetch(LANE, {
        method: "GET",
        headers: {
          accept: "application/json",
          "x-opencode-session": "conv-abc",
        },
      });
    }
    assert.equal(
      a.hits.length === 3 || b.hits.length === 3,
      true,
      "a session's turns were split across exits",
    );
    a.hits.length = 0;
    b.hits.length = 0;
    // Sessionless turns spread instead.
    for (let turn = 0; turn < 4; turn += 1) {
      await egressFetch(LANE, {
        method: "GET",
        headers: { accept: "application/json" },
      });
    }
    assert.equal(
      a.hits.length > 0 && b.hits.length > 0,
      true,
      `sessionless turns did not round-robin (a=${a.hits.length} b=${b.hits.length})`,
    );
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await a.close();
    await b.close();
  }
});

check("a pool endpoint is never cooled, because it rotates its own IP", async () => {
  const pool = await exit(429, '{"error":"quota"}', { "retry-after": "300" });
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    setFreeLaneProxies([]);
    // The same dial URL with the `#pool` marker: every connection already
    // leaves from a different address, so a 429 says nothing durable about it.
    setFreeLaneProxies([`http://127.0.0.1:${pool.port}#pool`]);
    const response = await egressFetch(LANE, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    assert.equal(response.status, 429);
    const [first] = freeLaneExitSnapshot();
    assert.equal(first.pool, true, "the exit was not recognised as a pool");
    assert.equal(first.coolingMs, 0, "a pool exit was cooled");
    assert.equal(first.lastError, "", "a pool exit was given a reason");
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
    await pool.close();
  }
});

check("an unreachable exit is priced as a transport fault, not a verdict", async () => {
  // A dial to a closed port fails fast, which is the transport branch of the
  // walk: the exit is cooled briefly, because an unreachable proxy is not the
  // same thing as an exhausted quota window, and the caller gets the last
  // exit's own error rather than a synthesized "pool exhausted" one. Both exits
  // are dead so the shape is the same wherever the round-robin starts.
  const closedPort = async () => {
    const server = net.createServer();
    return await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const { port: bound } = server.address() as net.AddressInfo;
        server.close(() => resolve(bound));
      });
    });
  };
  const deadOne = await closedPort();
  const deadTwo = await closedPort();
  // A closed port's "Exit" only needs the fields the assertions read: a `hits`
  // record that stays empty, because a dead port records nothing — the cooling
  // it produces is the observable.
  const dead = (port: number): Exit => ({
    port,
    status: 0,
    body: "",
    headers: {},
    hits: [],
    close: async () => {},
  });
  try {
    process.env.OFM_FREE_TRANSPORT = "node";
    await usePool([dead(deadOne), dead(deadTwo)]);
    // Neither exit can answer, so the walk ends by handing the caller the last
    // exit's real transport error — the one thing that tells the user which
    // address to look at.
    await assert.rejects(
      () =>
        egressFetch(LANE, {
          method: "GET",
          headers: { accept: "application/json" },
        }),
      /ECONNREFUSED|refused|closed/,
      "the walk did not surface a dead exit's own error",
    );
    const cooled = pricing().filter((row) => row.coolingMs > 0);
    assert.equal(cooled.length, 2, "the dead exits were not both cooled");
    for (const row of cooled)
      assert.match(row.lastError, /could not be reached/);
  } finally {
    delete process.env.OFM_FREE_TRANSPORT;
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
