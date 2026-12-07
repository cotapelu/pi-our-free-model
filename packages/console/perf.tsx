/**
 * Performance charts and figures for the model roster.
 *
 * Ported from dsh's `client.js` (usePerfFigures, PerfCharts, PerfTrendChart,
 * usePerfSeries, perfTone, niceCeil, formatLatency, formatSpeed).
 *
 * @module pi-extension/client/perf.js
 */

import { createElement: h, useEffect, useState } from "react";
import { api } from "./api.js";

/**
 * The site's own per-model performance figures, for the roster's capsules.
 *
 * One read per roster mount, keyed by catalog id. It is best-effort by
 * design: a failure leaves the map empty and every card renders exactly as
 * it did before this feature — a card must never fail to draw because a
 * metrics endpoint was slow. The server hop exists because the site's
 * endpoint sends no CORS headers.
 */
export function usePerfFigures() {
  const [figures, setFigures] = useState({});
  useEffect(() => {
    let alive = true;
    api("/perf")
      .then((payload) => {
        if (!alive) return;
        const models = payload?.models;
        setFigures(models !== null && typeof models === "object" ? models : {});
      })
      .catch(() => {
        /* no figures: every card renders without a capsule */
      });
    return () => {
      alive = false;
    };
  }, []);
  return figures;
}

/**
 * One model's hourly series, fetched when its 详情 is opened.
 *
 * Lazy on purpose: the roster shows twelve strips, and the charts behind
 * them would cost twelve extra requests to draw something nobody has asked
 * to see. `enabled` is false until the card expands.
 */
export function usePerfSeries(modelId: string, enabled: boolean) {
  const [state, setState] = useState({ status: "idle", series: null });
  useEffect(() => {
    if (enabled !== true || typeof modelId !== "string" || modelId === "") return undefined;
    let alive = true;
    setState({ status: "loading", series: null });
    api(`/perf/series?model=${encodeURIComponent(modelId)}`, { timeout: 12_000 })
      .then((payload) => {
        if (!alive) return;
        const series = Array.isArray(payload?.series) ? payload.series : null;
        setState({ status: series === null ? "none" : "ready", series });
      })
      .catch(() => {
        if (alive) setState({ status: "none", series: null });
      });
    return () => {
      alive = false;
    };
  }, [modelId, enabled]);
  return state;
}

/**
 * The panel 详情 opens: the site's two trend charts.
 *
 * Latency over time (blue) and availability over time (green, with the
 * sub-band samples marked red). Both read one hourly series; when the site
 * has none, a single line says so rather than an empty box.
 */
export function PerfCharts(props: { modelId: string; t: any }) {
  const { modelId, t } = props;
  const { status, series } = usePerfSeries(modelId, true);
  if (status === "loading") return h("p", { className: "ofm_perfnote" }, t("perf.loading"));
  if (series === null) return h("p", { className: "ofm_perfnote" }, t("perf.noSeries"));
  return h("div", { className: "ofm_charts" },
    h("div", { className: "ofm_chartblock" },
      h("div", { className: "ofm_charthead" },
        h("span", { className: "ofm_charttitle" }, t("perf.latencyTrend")),
        h("span", { className: "ofm_chartsub" }, t("perf.latencySub"))),
      h(PerfTrendChart, {
        points: series,
        pick: (point) => point.latencyMs,
        min: 0,
        unit: " ms",
        color: "#2563eb",
        t,
        label: t("perf.latencyTrend"),
      })),
    h("div", { className: "ofm_chartblock" },
      h("div", { className: "ofm_charthead" },
        h("span", { className: "ofm_charttitle" }, t("perf.rateTrend")),
        h("span", { className: "ofm_chartsub" }, t("perf.rateSub"))),
      h(PerfTrendChart, {
        points: series,
        pick: (point) => point.rate,
        min: 0,
        max: 100,
        unit: "%",
        color: "#10b981",
        t,
        label: t("perf.rateTrend"),
        tone: (point) => (point.rate !== null && point.rate < 90 ? "#ef4444" : "#10b981"),
      })));
}

/**
 * The site's two trend charts, drawn as SVG.
 *
 * The site renders them to a canvas; SVG is used here so the lines stay
 * crisp at any density and the theme's own text colours apply. The shape
 * matches: 60px of Y-axis labels, horizontal gridlines, a line with a dot
 * per sample, and hour labels along the bottom. The availability chart
 * marks the samples that fell below the healthy band in the error colour,
 * which is how the site shows an incident at a glance.
 */
export function PerfTrendChart(props: {
  points: any[];
  pick: (point: any) => number | null;
  min?: number;
  max?: number;
  unit: string;
  color: string;
  t: any;
  tone?: (point: any) => string;
  label: string;
}) {
  const { points, pick, min, max, unit, color, t, tone, label } = props;
  const W = 300;
  const H = 116;
  const pad = { left: 34, right: 6, top: 8, bottom: 18 };
  const rows = points.filter((point) => pick(point) !== null && pick(point) !== undefined);
  if (rows.length < 2) return h("p", { className: "ofm_perfnote" }, t("perf.noSeries"));
  const lo = min === undefined ? 0 : min;
  const hi = max === undefined ? Math.max(...rows.map(pick)) : max;
  const top = max === undefined ? niceCeil(hi) : hi;
  const span = top - lo || 1;
  const x = (i: number) => pad.left + (i / (rows.length - 1)) * (W - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (v - lo) / span) * (H - pad.top - pad.bottom);
  const path = rows.map((point, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(pick(point)).toFixed(1)}`).join(" ");
  const ticks = Array.from({ length: 5 }, (_, i) => lo + (span * i) / 4);
  const tickLabel = (value: number) =>
    unit === "%" ? `${Math.round(value)}%` : value >= 1000 ? `${Math.round(value / 1000)}k ms` : `${Math.round(value)} ms`;
  const hourLabel = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${String(d.getHours()).padStart(2, "0")}:00`;
  };
  return h("svg", { className: "ofm_chart", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label },
    ticks.map((tick, i) => h("g", { key: i },
      h("line", { x1: pad.left, x2: W - pad.right, y1: y(tick), y2: y(tick), className: "ofm_chartgrid", strokeDasharray: i === 0 ? undefined : "3 3" }),
      h("text", { x: pad.left - 5, y: y(tick) + 3, className: "ofm_chartaxis", textAnchor: "end" }, tickLabel(tick)))),
    h("path", { d: path, fill: "none", stroke: color, strokeWidth: 1.6, strokeLinejoin: "round", strokeLinecap: "round" }),
    rows.map((point, i) => h("circle", {
      key: i, cx: x(i), cy: y(pick(point)), r: 1.9,
      fill: tone === undefined ? color : tone(point),
      className: "ofm_chartdot",
    })),
    [0, Math.floor(rows.length / 3), Math.floor((rows.length * 2) / 3), rows.length - 1].map((idx, i) => h("text", {
      key: `x${i}`, x: x(idx), y: H - 5, className: "ofm_chartaxis",
      textAnchor: i === 0 ? "start" : i === 3 ? "end" : "middle",
    }, hourLabel(rows[idx].ts))));
}

/**
 * One bar's colour, using the site's own thresholds.
 *
 * The model square colours each hourly tick emerald at 99 and above, amber
 * from 90, red below — and grey for an hour with no sample. Copying those
 * cut-offs is the point: the same day must look the same in both places.
 */
export function perfTone(rate: any): string {
  if (rate === null || rate === undefined) return "none";
  const n = Number(rate);
  if (!Number.isFinite(n)) return "none";
  if (n >= 99) return "good";
  if (n >= 90) return "fair";
  return "poor";
}

/**
 * The next round number at or above `value`, for an axis top.
 *
 * 60908 → 70000, 300000 → 300000, 96 → 100. One significant-figure step
 * above the data, so the top gridline is always a number a reader can hold
 * in their head rather than the exact peak of the sample.
 */
export function niceCeil(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(n));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const candidate = step * magnitude;
    if (candidate >= n) return candidate;
  }
  return 10 * magnitude;
}

/** The strip's latency figure, in the site's own spelling (`144.96s`). */
export function formatLatency(ms: number): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return "—";
  return `${(n / 1000).toFixed(2)}s`;
}

/** The strip's throughput figure, in the site's own spelling (`55.9t/s`). */
export function formatSpeed(tps: number): string {
  const n = Number(tps);
  if (!Number.isFinite(n) || n < 0) return "—";
  return `${n.toFixed(1)}t/s`;
}

/** Whether a model belongs to the anonymous / kilo / extension free pool. */
export function isFreePoolModel(model: any): boolean {
  return !model.channel || model.channel === "anonymous" || model.channel === "kilo" || model.channel === "extension";
}