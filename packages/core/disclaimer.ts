/**
 * The one-time notice the free lanes owe the user.
 *
 * Both lanes this extension registers are somebody else's free tier, and each
 * has a property a user must know before typing anything they care about:
 * Kilo's free pool states on its own model cards that prompts may be logged by
 * the upstream provider and used to improve its services, and OpenCode's free
 * lane meters per session/IP, so a shared egress can spend it. That is not a
 * bug report, it is the price of the lane — but it has to be said once, in the
 * session where the models first appear, not buried in a README.
 *
 * The copy is versioned for the same reason dsh versions its disclaimer: when
 * the wording or the lanes change, the notice must be able to come back.
 *
 * @module pi-extension/disclaimer.js
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Bump to re-show the notice after the copy or the lanes change. */
export const NOTICE_VERSION = 1;

const FILE_NAME = "notice-ack.json";

/** `<dataDir or $OFM_DATA_DIR or ~/.our-free-model>/notice-ack.json`. */
export function ackPath(dataDir?: string) {
  const root =
    dataDir ??
    process.env.OFM_DATA_DIR ??
    path.join(os.homedir(), ".our-free-model");
  return path.join(root, FILE_NAME);
}

/** The stored acknowledgement's version, or 0 when there is none. */
export function readAck(dataDir?: string) {
  try {
    const parsed = JSON.parse(fs.readFileSync(ackPath(dataDir), "utf8"));
    return Number.isFinite(parsed?.version) ? parsed.version : 0;
  } catch {
    return 0;
  }
}

/** Whether this machine has not yet seen the current notice. */
export function shouldNotice(dataDir?: string) {
  return readAck(dataDir) < NOTICE_VERSION;
}

/** Record that the notice was shown, so it does not come back every session. */
export function writeAck(dataDir?: string) {
  const file = ackPath(dataDir);
  const directory = path.dirname(file);
  const temp = `${file}.tmp`;
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    temp,
    `${JSON.stringify({ version: NOTICE_VERSION, at: Date.now() }, undefined, 2)}\n`,
    { mode: 0o600 },
  );
  fs.renameSync(temp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* the rename already carried the temp file's mode on every platform that has one */
  }
  return NOTICE_VERSION;
}

/**
 * The disclaimer copy the console shows, ported verbatim from dsh's
 * `src/disclaimer.js`.
 *
 * This is *not* the notice above: that one is the free lanes' own price, shown
 * once where the models first appear. This copy is the standalone/desktop
 * console's first-run dialog — the three channels this build mechanically
 * excludes (see `magpie-policy.ts`), and where responsibility sits for
 * everything a user does with a third party. Both DSH surfaces show it, so the
 * console serves the same object through `GET /api/management/disclaimer`.
 *
 * The copy is data, not markup: each surface renders it in its own idiom, so
 * there is exactly one place to change what the product says.
 */
export const DISCLAIMER_VERSION = 2;

/** Channels this build does not offer, named for the reader. */
export const EXCLUDED_CHANNELS = Object.freeze([
  "WorkBuddy CN (workbuddy, aka CodeBuddy)",
  "WorkBuddy Intl (workbuddy-ai)",
  "Huawei Cloud MaaS (huaweicloud, incl. Token Plan)",
]);

export const DISCLAIMER = Object.freeze({
  version: DISCLAIMER_VERSION,
  title: "Disclaimer",
  subtitle: "About channels not provided by this plugin, and responsibility boundaries you should know",
  intro:
    "This plugin is a personal learning and technical research project for studying model gateways, protocol adaptation and local routing implementations. Provided \"as is\", no commercial service or product warranty.",
  sections: Object.freeze([
    {
      id: "excluded",
      heading: "This plugin does not provide these three channels",
      body: "This plugin does not include, nor provide WorkBuddy CN (workbuddy, aka CodeBuddy), WorkBuddy Intl (workbuddy-ai), or Huawei Cloud MaaS (huaweicloud, incl. Token Plan). All three are removed from plugin & desktop: channel list, presets, login entries, plugin market & model catalog will not show them, nor can they be enabled via import config or third-party plugins. Not seeing them is not a bug, it's a deliberate choice, and future updates will not re-introduce them.",
    },
    {
      id: "responsibility",
      heading: "Using third-party channels is not our responsibility",
      body: "If you use the above channels or other third-party services outside this plugin, including configuring addresses yourself, importing credentials, installing third-party software or logging into others' accounts, that is your personal action, unrelated to this project's authors or team. We do not participate, endorse, provide support, nor are we responsible for their availability, compliance or any consequences.",
    },
    {
      id: "accounts",
      heading: "You are responsible for your accounts and credentials",
      body: "This plugin only saves credentials you actively import on your machine, never uploads to any server. Ensure your use of these accounts complies with the provider's terms and local laws; any bans, charges, data risks or other losses are yours to bear.",
    },
    {
      id: "no-warranty",
      heading: "No warranties",
      body: "This project makes no express or implied warranties of correctness, stability, merchantability or fitness for a particular purpose. Any direct or indirect loss from using this plugin is not the responsibility of the authors or team. Assess your own risks and comply with local laws and provider agreements.",
    },
    {
      id: "lawful",
      heading: "Please use legally and compliantly",
      body: "This project is for personal learning and technical research only. Do not use it to violate provider terms, bypass auth limits, bulk-abuse quotas or other illegal purposes. Any disputes, claims or legal liability from misuse are yours to bear.",
    },
  ]),
  accept: "I have read and understood",
  reopen: "View disclaimer",
});

/**
 * Whether a stored acknowledgement matches the current copy version.
 *
 * The acknowledgement rides the settings store (`disclaimerAck`), not a private
 * file: the console writes it through the same atomic settings path as every
 * other preference, so a user who acknowledged on the console is acknowledged
 * on the desktop shell too — the two surfaces share one setting.
 */
export function disclaimerAcknowledged(settings: unknown): boolean {
  return (
    Number(
      (settings as { disclaimerAck?: unknown } | null | undefined)
        ?.disclaimerAck,
    ) === DISCLAIMER_VERSION
  );
}

/**
 * The notice itself — short on purpose, and factual: what is free, what it
 * costs, and what not to send.
 */
export function noticeText() {
  return [
    "Our Free Model: free models from two third-party lanes.",
    "ofm-kilo — the upstream states free-pool prompts may be logged and used to improve its services.",
    "ofm-opencode — free tier metered per session/IP, so a shared network can spend it.",
    "Do not send passwords, keys, personal data or anything you would not hand to a third party.",
    "Each lane's terms are yours to follow. Details: pi-extension/README.md",
  ].join("\n");
}