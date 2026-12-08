/**
 * The disclaimer copy both surfaces show: the plugin's settings page and the
 * standalone/desktop console.
 *
 * The product carries no WorkBuddy and no Huawei Cloud channel. Those two are
 * excluded mechanically (`packages/core/magpie-policy.ts`, and the aggregate
 * registry through it), but an exclusion with no explanation leaves a user
 * wondering whether the channel is broken. This copy answers the two questions
 * that matter instead: those channels are not part of what this build offers,
 * and anything a user does with a channel is their own responsibility.
 *
 * The copy is data, not markup: each surface renders it in its own idiom, so
 * there is exactly one place to change what the product says. It is deliberately
 * short — a wall of legal text is read by nobody — and states the project's
 * purpose plainly, because that is the honest description of what it is.
 *
 * Ported from dsh's `src/disclaimer.js`. That module is the browser half's copy:
 * it has no `node:fs` import, because the console page renders it directly.
 * This repo's node-side acknowledgement (`packages/core/disclaimer.ts`) reads
 * and writes the ack record; the copy itself lives here so the browser bundle
 * never pulls a filesystem module in.
 *
 * @module pi-extension/packages/standalone/frontend/disclaimer.js
 */

export const DISCLAIMER_VERSION = 2;

/** Channels this build does not offer, named for the reader. */
export const EXCLUDED_CHANNELS = Object.freeze([
  "WorkBuddy 国内版（workbuddy，亦称 CodeBuddy）",
  "WorkBuddy 国际版（workbuddy-ai）",
  "华为云 Huawei Cloud MaaS（huaweicloud，含 Token Plan）",
]);

/**
 * Disclaimer content structure with translation keys.
 * Components should use the `t()` function from react-i18next to get localized text.
 * The actual translations live in `locales/vi.json` and `locales/en.json`.
 */
export const DISCLAIMER = Object.freeze({
  version: DISCLAIMER_VERSION,
  title: 'disclaimer.title',
  subtitle: 'disclaimer.subtitle',
  intro: 'disclaimer.intro',
  sections: Object.freeze([
    {
      id: 'excluded',
      heading: 'disclaimer.sections.excluded.heading',
      body: 'disclaimer.sections.excluded.body',
    },
    {
      id: 'responsibility',
      heading: 'disclaimer.sections.responsibility.heading',
      body: 'disclaimer.sections.responsibility.body',
    },
    {
      id: 'accounts',
      heading: 'disclaimer.sections.accounts.heading',
      body: 'disclaimer.sections.accounts.body',
    },
    {
      id: 'no-warranty',
      heading: 'disclaimer.sections.noWarranty.heading',
      body: 'disclaimer.sections.noWarranty.body',
    },
    {
      id: 'lawful',
      heading: 'disclaimer.sections.lawful.heading',
      body: 'disclaimer.sections.lawful.body',
    },
  ]),
  accept: 'disclaimer.accept',
  reopen: 'disclaimer.reopen',
});

/** Whether a stored acknowledgement matches the current copy version. */
export function disclaimerAcknowledged(settings: any): boolean {
  return Number(settings?.disclaimerAck) === DISCLAIMER_VERSION;
}