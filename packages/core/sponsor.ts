/**
 * Sponsor copy and the once-per-day claim.
 *
 * The copy is data and the day rule is arithmetic; both are portable to any
 * surface (the plugin's settings page, the standalone console, an API response).
 * `createSponsorUI` — the React page and the fold-away dialog, ~200 lines of
 * `createElement` — is **browser-only** and stays in the browser half; it is not
 * ported here and there is no stub pretending it is. See `../GOAL.md` §3 and the
 * console task in `../docs/TODO.md` §3-A.
 *
 * Two rules in the claim are the whole reason this module exists:
 *
 * 1. **A local calendar day, not a UTC one.** `toISOString()` would roll "today"
 *    over at UTC midnight, so every viewer east of Greenwich would see the
 *    notice twice a day and every viewer west of the international date line
 *    would miss one. `sponsorLocalDay` reads the machine's own calendar.
 * 2. **The write has to succeed before the show.** A storage write that fails —
 *    a privacy-mode window, a full quota — must suppress the notice rather than
 *    let a refresh re-show it forever. And a `show()` that throws rolls the
 *    storage back, so a failed render does not spend a day.
 *
 * Ported from dsh's `src/sponsor.js`.
 *
 * @module pi-extension/sponsor.js
 */

/** The sponsor copy, verbatim. Frozen: no surface edits the text it shows. */
export const SPONSOR = Object.freeze({
  title: "Ad from Sponsor",
  name: "Beichen API",
  url: "https://beichenapi.com/register?aff=DL49WAC2DQNG",
  invite: "DL49WAC2DQNG",
  greeting: "Dear friends, we're sorry:",
  paragraphs: Object.freeze([
    "To afford servers (super expensive, we're just broke students...), to keep the plugin running, we had to take some ads and commissions. Really sorry, it's all to boost server concurrency and account pool (100% for UX and ops) (suddenly went viral, our tiny server crashed, had to pay for a bigger one), truly no choice. If ads ruin your experience, please understand.",
    "This plugin aims to give everyone free compute for learning; responses may be slow but we've tried our best. (Def not for farming stars, the viral spike was unexpected) If it's slow, might be concurrent users, please bear with us.",
    "About ads: ads fund servers and ops, revenue from your middle station usage. (So if you can, please use our invite code ʕ  •ᴥ•ʔ)",
    "This is our partner's middle station, find group link on homepage for trial, provides quality foreign model compute (definitely quality guaranteed, wouldn't partner otherwise). Want to test foreign SOTA models (pelican test big time), consider using our link. (Please don't skip the invite code, a certain member would do anything for it ( •̥́ ˍ •̀ू ))",
    "(•‾̑⌣‾‑•)✧˖ If you want paid compute, consider our channel (actually pretty good, price and quality solid). Project stays running, stays free. Running this ad is truly forced... (Trust us, really don't want to milk money, just want to run this well (rented expensive server), (ó﹏ò｡) For ad-haters, really sorry)",
    "Anyway, thanks for the support (using our middle station or not, starring and using already makes us happy) and company. With this implicit sponsorship, OFM service will only get better. Once more, sincere thanks.",
  ]),
});

/** Where the last-shown day is remembered. Versioned, so a policy change re-shows once. */
export const SPONSOR_DAY_KEY = "ofm.sponsor.last-shown.v1";

/**
 * The machine's own calendar day, `YYYY-MM-DD`.
 *
 * Not `toISOString()`: that rolls over at UTC midnight, which double-shows the
 * notice for anyone east of Greenwich and skips one for anyone west of the
 * international date line. `getFullYear`/`getMonth`/`getDate` are local by
 * definition, so no timezone arithmetic is needed (or wanted — a fixed offset
 * would break for the same reason in the other direction).
 */
export function sponsorLocalDay(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** What the claim needs, all injectable so the rule is testable without a window. */
export interface SponsorClaim {
  /** Where the day is remembered. A `setItem` that throws means "do not show". */
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** A same-origin Web Lock, so two windows cannot both show. */
  locks?: {
    request: (
      name: string,
      callback: () => boolean | Promise<boolean>,
    ) => Promise<boolean>;
  };
  now?: () => Date;
  eligible?: () => boolean;
  show?: () => void;
}

/**
 * Claim today's one showing.
 *
 * @returns whether the caller just showed it — `false` for "already shown",
 *   "not eligible", "storage refused", or "another window holds the lock".
 */
export async function claimSponsorDay({
  storage,
  locks,
  now = () => new Date(),
  eligible = () => true,
  show = () => {},
}: SponsorClaim): Promise<boolean> {
  const claim = (): boolean => {
    if (eligible() !== true) return false;
    const day = sponsorLocalDay(now());
    try {
      if (storage.getItem(SPONSOR_DAY_KEY) === day) return false;
      // The write happens *before* the show, so a storage that refuses the write
      // also refuses the notice: a privacy-mode window would otherwise re-show
      // it on every refresh and every re-mount.
      const previous = storage.getItem(SPONSOR_DAY_KEY);
      storage.setItem(SPONSOR_DAY_KEY, day);
      try {
        show();
      } catch (error) {
        // A failed render must not spend the day: restore what was there before,
        // which is `null` for a first-time showing.
        if (previous === null) storage.removeItem(SPONSOR_DAY_KEY);
        else storage.setItem(SPONSOR_DAY_KEY, previous);
        throw error;
      }
      return true;
    } catch {
      // Any storage failure means "do not show", never "show twice".
      return false;
    }
  };
  try {
    return locks?.request !== undefined
      ? await locks.request("ofm-sponsor-daily", claim)
      : claim();
  } catch {
    return false;
  }
}

/** A sponsor row for an API response: the copy minus the internal bookkeeping. */
export function sponsorView(): {
  title: string;
  name: string;
  url: string;
  paragraphs: readonly string[];
} {
  return {
    title: SPONSOR.title,
    name: SPONSOR.name,
    url: SPONSOR.url,
    paragraphs: SPONSOR.paragraphs,
  };
}
