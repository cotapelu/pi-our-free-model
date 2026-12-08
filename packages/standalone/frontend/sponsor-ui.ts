/**
 * The sponsor surface, as a React factory the standalone console mounts.
 *
 * The copy and the once-per-day rule are data (`packages/core/sponsor.ts`,
 * browser-safe: no `node:fs`); this is the render half — the full page and the
 * fold-away notice — ported from dsh's `src/sponsor.js`. `createSponsorUI(React,
 * image, createPortal, variant)` returns the two surfaces so no half holds its
 * own copy of the wording or the layout.
 *
 * Why this lives in the standalone frontend and not in `packages/console/`:
 * that package's `sponsor-ui.tsx` is a duplicate that cannot compile — it
 * imports `../sponsor.js` (the ported module is `packages/core/sponsor.ts`), it
 * references `SPONSOR_DAY_KEY`/`sponsorLocalDay`/`claimSponsorDay` without
 * importing them, and its parameters are untyped — and it is excluded from its
 * own package's build (`packages/console/tsconfig.json`). Until that copy is
 * repaired or removed, this module is the one the console actually imports.
 *
 * @module pi-extension/packages/standalone/frontend/sponsor-ui.js
 */

import {
  SPONSOR,
  SPONSOR_DAY_KEY,
  claimSponsorDay,
  sponsorLocalDay,
} from "../../core/sponsor.js";

/** Two-end shared React component; plugin inlines via build script, standalone imports directly. */
export function createSponsorUI(
  React: any,
  image: string,
  createPortal: any,
  variant = "plugin",
) {
  const { createElement: h, useState, useEffect, useRef } = React;
  const surfaceClass = `ofm-sponsor ofm-sponsor-${variant}`;
  const icon = (name: string, size = 18) =>
    h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.6,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true,
      },
      name === "arrow"
        ? h("path", { d: "M7 17 17 7M7 7h10v10" })
        : name === "close"
          ? h("path", { d: "m6 6 12 12M6 18 18 6" })
          : [
              h("path", {
                key: 1,
                d: "M20 8v5a3 3 0 0 1-3 3H8a4 4 0 0 1-4-4V8zM20 9h1a2 2 0 0 1 0 4h-1M8 4v1m5-1v1",
              }),
              h("path", { key: 2, d: "M4 20h16" }),
            ],
    );

  function SponsorArticle() {
    const [copied, setCopied] = useState("");
    const copyTimer = useRef(null);
    useEffect(() => () => clearTimeout(copyTimer.current), []);
    const copy = async (value: string, label: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied(`${label} copied`);
      } catch {
        setCopied("Copy incomplete, please select text and copy manually.");
      }
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(""), 3000);
    };
    const paragraph = (index: number) =>
      h("p", { key: index }, SPONSOR.paragraphs[index]);
    return h(
      "article",
      { className: "ofm-sponsor-article" },
      h(
        "div",
        { className: "ofm-sponsor-intro" },
        h(
          "div",
          null,
          h("h2", null, SPONSOR.title),
          h("p", null, SPONSOR.subtitle),
        ),
        h(
          "span",
          { className: "ofm-sponsor-seal", "aria-hidden": true },
          icon("cup", 26),
        ),
      ),
      h(
        "div",
        { className: "ofm-sponsor-letter" },
        h("p", { className: "ofm-sponsor-greeting" }, SPONSOR.greeting),
        paragraph(0),
        paragraph(1),
        paragraph(2),
        h(
          "div",
          { className: "ofm-sponsor-contact" },
          h("p", null, "Here's the link with invite code:"),
          h(
            "a",
            { className: "ofm-sponsor-url", href: SPONSOR.url, target: "_blank", rel: "noopener noreferrer" },
            SPONSOR.url,
            icon("arrow", 16),
          ),
          h("p", null, "Visit Beichen API"),
          h("p", null, "Sponsor site · with invite code"),
          h("p", null, "Beichen API × OFM · Read full text here anytime."),
          h("p", null, "Thanks for your understanding and company"),
          h("strong", null, "OFM Team"),
          h("hr", null),
          h("p", null, "Also: Pelican relay test"),
          h("p", null, "Found issues? Call us directly · below are the original images"),
          h("img", { src: image, alt: "Provided generation samples: three images showing cycling pelican and landscape scenes, with model name, generation time and duration below.", loading: "lazy", decoding: "async" }),
          h("p", null, "Willing to learn, one step further."),
        ),
        h(
          "div",
          { className: "ofm-sponsor-copy" },
          h("p", null, "Invite code "),
          h(
            "button",
            {
              type: "button",
              className: "ofm-sponsor-invite",
              onClick: () => copy(SPONSOR.invite, "Invite code"),
              disabled: copied !== "",
            },
            SPONSOR.invite,
          ),
          copied ? h("span", { className: "ofm-sponsor-copied" }, copied) : null,
        ),
      ),
    );
  }

  function SponsorNotice() {
    const [copied, setCopied] = useState("");
    const copyTimer = useRef(null);
    useEffect(() => () => clearTimeout(copyTimer.current), []);
    const copy = async (value: string, label: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied(`${label} copied`);
      } catch {
        setCopied("Copy incomplete, please select text and copy manually.");
      }
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(""), 3000);
    };
    const [open, setOpen] = useState(false);
    const day = sponsorLocalDay();
    const claimed = sessionStorage.getItem(SPONSOR_DAY_KEY) === day;
    useEffect(() => {
      if (claimed) return
      const timer = setTimeout(() => { if (!claimed) setOpen(true) }, 500)
      return () => clearTimeout(timer)
    }, [claimed])
    const dismiss = () => {
      claimSponsorDay()
      setOpen(false)
    }
    const toFull = () => {
      setOpen(false)
      window.dispatchEvent(new CustomEvent("ofm:open-sponsor"))
    }
    if (!open) return null
    return createPortal(
      h(
        "div",
        { className: "ofm-sponsor-notice ofm-sponsor-enter" },
        h(
          "div",
          { className: "ofm-sponsor-notice-inner" },
          h("h2", null, SPONSOR.title),
          h("p", null, SPONSOR.subtitle),
          h(
            "div",
            { className: "ofm-sponsor-notice-copy" },
            h("p", null, "Invite code "),
            h(
              "button",
              { type: "button", className: "ofm-sponsor-invite", onClick: () => copy(SPONSOR.invite, "Invite code"), disabled: copied !== "" },
              SPONSOR.invite,
            ),
            copied ? h("span", { className: "ofm-sponsor-copied" }, copied) : null,
          ),
          h("div", { className: "ofm-sponsor-notice-actions" },
            h("button", { type: "button", className: "ofm-sponsor-full", onClick: toFull }, "Read more"),
            h("button", { type: "button", className: "ofm-sponsor-dismiss", onClick: dismiss }, "Dismiss"),
          ),
        ),
      ),
      document.body,
    )
  }

  return { SponsorArticle, SponsorNotice };
}