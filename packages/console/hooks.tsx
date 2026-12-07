/**
 * The one data-loading hook every console page shares.
 *
 * A page's three states are "loading / ready / error", and the difference
 * between this hook and a hand-rolled one is the `alive` flag: a page unmounted
 * while its request was in flight must not set state on a dead component, which
 * is the warning React logs and the state leak that follows it.
 *
 * Motion hooks: ported from dsh's `packages/standalone/frontend/motion/hooks.ts`.
 *
 * @module pi-extension/client/hooks.js
 */

import { useCallback, useEffect, useRef, useState } from "react";

export function useAsync(loader: () => Promise<any>, deps: any[]) {
  const [state, setState] = useState({
    status: "loading",
    data: undefined,
    error: "",
  });
  const run = useCallback(() => {
    let alive = true;
    setState((current) => ({ ...current, status: "loading" }));
    loader()
      .then((data) => {
        if (alive) setState({ status: "ready", data, error: "" });
      })
      .catch((error) => {
        if (alive)
          setState({
            status: "error",
            data: undefined,
            error: String(error?.message ?? error),
          });
      });
    return () => {
      alive = false;
    };
  }, deps);
  useEffect(() => run(), [run]);
  return { ...state, reload: run };
}

// ── Motion helpers (ported from packages/standalone/frontend/motion/index.ts) ──

export const clamp = (value: number, min: number, max: number) =>
  value < min ? min : value > max ? max : value;

export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

/** 系统的减少动效偏好。每次调用都重新读取，用户改系统设置后无需刷新。 */
export function reduced(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 用户的动效开关，存在 localStorage['ofm-motion']（'off' 表示关闭，缺省为开）。 */
export function motionPreference(): boolean {
  try {
    return window.localStorage?.getItem("ofm-motion") !== "off";
  } catch {
    return true;
  }
}

export function saveMotionPreference(on: boolean): void {
  try {
    window.localStorage?.setItem("ofm-motion", on ? "on" : "off");
  } catch {
    /* 存储不可用时仅本次会话生效 */
  }
}

/** 动效是否应该运行：系统允许 + 用户允许 + 页面可见。 */
export function motionAllowed(): boolean {
  if (reduced() || !motionPreference()) return false;
  if (typeof document !== "undefined" && document.hidden) return false;
  return true;
}

/**
 * 共享 rAF 循环。
 *
 * 所有动画订阅同一个循环，而不是每个组件各开一个 —— 十几张卡片同时
 * 倾斜时，一个循环比十几个循环省一个数量级的调度开销。没有订阅者时
 * 自动停表，不会在空闲页面里空转。
 */
type Tick = (now: number) => void;
const ticks = new Set<Tick>();
let frame = 0;
let last = 0;

function loop(now: number) {
  const delta = last ? Math.min(now - last, 48) : 16;
  last = now;
  for (const tick of ticks) {
    try {
      tick(delta);
    } catch {
      ticks.delete(tick);
    }
  }
  frame = ticks.size ? requestAnimationFrame(loop) : 0;
  if (!ticks.size) last = 0;
}

/** 订阅共享循环，返回退订函数。 */
export function onFrame(tick: Tick): () => void {
  ticks.add(tick);
  if (!frame) frame = requestAnimationFrame(loop);
  return () => {
    ticks.delete(tick);
    if (!ticks.size && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }
  };
}

/**
 * 临界阻尼弹簧，用于"松手回位"这类需要一点过冲的动作。
 * 返回 0..1 的进度；调用方按需乘上幅度。
 */
export function spring(elapsed: number, duration = 420): number {
  const t = clamp(elapsed / duration, 0, 1);
  return 1 - Math.exp(-6.2 * t) * Math.cos(9.4 * t);
}

/** 把 0..1 的进度映射成一次"按下再回弹"的形变，用于按钮。 */
export function pressScale(progress: number): number {
  const t = clamp(progress, 0, 1);
  return t < 0.35 ? lerp(1, 0.965, t / 0.35) : lerp(0.965, 1, spring((t - 0.35) * 900, 620));
}

/** 数字滚动用的缓出曲线（指数衰减），比线性自然。 */
export function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t, 0, 1));
}

// ── Motion hooks (ported from packages/standalone/frontend/motion/hooks.ts) ──

/** 元素离屏时暂停逐帧工作，回到视口再继续。 */
function useInViewport<T extends Element>(
  ref: React.RefObject<T | null>,
  enabled = true,
): React.RefObject<boolean> {
  const visible = useRef(true);
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver((entries) => {
      visible.current = entries.some((entry) => entry.isIntersecting);
    }, { rootMargin: "80px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return visible;
}

/**
 * 聚光灯：把指针在元素内的相对位置写进 --spot-x / --spot-y。
 * 只写两个 CSS 变量，不触发 React 渲染。
 */
export function useSpotlight<T extends HTMLElement = HTMLDivElement>(): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !motionAllowed()) return;
    let frame = 0;
    let pending: { x: number; y: number } | undefined;
    const write = () => {
      frame = 0;
      if (!pending) return;
      node.style.setProperty("--spot-x", `${pending.x}%`);
      node.style.setProperty("--spot-y", `${pending.y}%`);
      pending = undefined;
    };
    const onMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pending = {
        x: ((event.clientX - rect.left) / rect.width) * 100,
        y: ((event.clientY - rect.top) / rect.height) * 100,
      };
      if (!frame) frame = requestAnimationFrame(write);
    };
    node.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      node.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return ref;
}

/**
 * 3D 倾斜：指针在元素内的位置映射成 ±max 度的旋转，外加一点抬起。
 * 离开时用弹簧回位（不是瞬间归零，那样很硬）。
 */
export function useTilt<T extends HTMLElement = HTMLDivElement>(max = 6, lift = 4): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const visible = useInViewport(ref);
  useEffect(() => {
    const node = ref.current;
    if (!node || !motionAllowed()) return;
    if (typeof window.matchMedia === "function" && !window.matchMedia("(hover: hover)").matches) return;

    let target = { x: 0, y: 0 };
    let current = { x: 0, y: 0 };
    let settle = 0;
    let stop: (() => void) | undefined;

    const apply = () => {
      node.style.setProperty("--tilt-x", `${current.x.toFixed(2)}deg`);
      node.style.setProperty("--tilt-y", `${current.y.toFixed(2)}deg`);
      node.style.setProperty("--tilt-lift", `${(-Math.abs(current.x) - Math.abs(current.y)) / max * (lift / 2) * -1}px`);
      node.style.setProperty("--sheen-a", `${(Math.abs(current.y) / max * 0.8 + 0.2).toFixed(2)}`);
    };

    const tick = (delta: number) => {
      const k = 1 - Math.pow(0.001, delta / 1000);
      current.x = lerp(current.x, target.x, k);
      current.y = lerp(current.y, target.y, k);
      apply();
      if (Math.abs(current.x - target.x) < 0.02 && Math.abs(current.y - target.y) < 0.02) {
        current = { ...target };
        apply();
        stop?.();
        stop = undefined;
      }
    };

    const start = () => {
      if (stop) return;
      node.classList.add("is-tracking");
      stop = onFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      if (!visible.current) return;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      target = {
        x: clamp(-((event.clientY - rect.top) / rect.height - 0.5) * 2 * max, -max, max),
        y: clamp(((event.clientX - rect.left) / rect.width - 0.5) * 2 * max, -max, max),
      };
      start();
    };
    const onLeave = () => {
      target = { x: 0, y: 0 };
      settle = window.setTimeout(() => node.classList.remove("is-tracking"), 220);
      start();
    };

    node.addEventListener("pointermove", onMove, { passive: true });
    node.addEventListener("pointerleave", onLeave, { passive: true });
    return () => {
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerleave", onLeave);
      stop?.();
      if (settle) clearTimeout(settle);
      node.classList.remove("is-tracking");
    };
  }, [max, lift, visible]);
  return ref;
}

/**
 * 逐项入场：容器进入视口后加 `.is-revealed`，子项按 --i 依次升起。
 * 只触发一次（入场是"第一印象"，反复播放会烦）。
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>(count = 0): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (!motionAllowed() || typeof IntersectionObserver !== "function") {
      node.classList.add("is-revealed");
      return;
    }
    node.classList.add("is-armed");
    const fallback = window.setTimeout(() => node.classList.add("is-revealed"), 400);
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        node.classList.add("is-revealed");
        window.clearTimeout(fallback);
        observer.disconnect();
      }
    }, { rootMargin: "0px 0px 300% 0px" });
    observer.observe(node);
    return () => {
      window.clearTimeout(fallback);
      observer.disconnect();
    };
  }, [count]);
  return ref;
}

/** 数字滚动：从 0 缓出到目标值。目标是字符串时原样返回，不做动画。 */
export function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(() => (motionAllowed() ? 0 : target));
  const from = useRef(0);
  useEffect(() => {
    if (!motionAllowed() || !Number.isFinite(target)) {
      setValue(target);
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let stop: (() => void) | undefined;
    const tick = () => {
      const elapsed = performance.now() - start;
      const progress = clamp(elapsed / duration, 0, 1);
      const next = lerp(origin, target, easeOutExpo(progress));
      setValue(next);
      if (progress >= 1) {
        from.current = target;
        stop?.();
        stop = undefined;
      }
    };
    stop = onFrame(tick);
    return () => stop?.();
  }, [target, duration]);
  return value;
}

/**
 * 磁吸：指针靠近时元素朝光标方向偏移（最多 max 像素）。
 * 幅度刻意做得极小 —— 大到能"看见在动"，小到不会让按钮跑出点击区。
 */
export function useMagnetic<T extends HTMLElement = HTMLButtonElement>(max = 3): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !motionAllowed()) return;
    if (typeof window.matchMedia === "function" && !window.matchMedia("(hover: hover)").matches) return;
    const onMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const dy = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      node.style.setProperty("--mag-x", `${clamp(dx, -1, 1) * max}px`);
      node.style.setProperty("--mag-y", `${clamp(dy, -1, 1) * max}px`);
    };
    const reset = () => {
      node.style.setProperty("--mag-x", "0px");
      node.style.setProperty("--mag-y", "0px");
    };
    node.addEventListener("pointermove", onMove, { passive: true });
    node.addEventListener("pointerleave", reset, { passive: true });
    return () => {
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerleave", reset);
    };
  }, [max]);
  return ref;
}

/**
 * 视差：元素随页面滚动做极小幅位移，制造前后层次。
 * 只在元素处于视口内时计算。
 */
export function useParallax<T extends HTMLElement = HTMLDivElement>(strength = 12): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const visible = useInViewport(ref);
  useEffect(() => {
    const node = ref.current;
    if (!node || !motionAllowed()) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!visible.current) return;
      const rect = node.getBoundingClientRect();
      const offset = (rect.top + rect.height / 2 - window.innerHeight / 2) / window.innerHeight;
      node.style.setProperty("--par-y", `${clamp(offset, -1, 1) * strength}px`);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [strength, visible]);
  return ref;
}

/**
 * 用户动效开关的读写。侧边栏那个开关用它，写入后整个文档立刻响应
 * （motion.css 的 `[data-motion="off"]` 闸门）。
 */
export function useMotionSetting(): [boolean, (next: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage?.getItem("ofm-motion") !== "off";
    } catch {
      return true;
    }
  });
  const toggle = useCallback((next: boolean) => {
    setOn(next);
    try {
      window.localStorage?.setItem("ofm-motion", next ? "on" : "off");
    } catch {
      /* 仅本次会话 */
    }
  }, []);
  useEffect(() => {
    document.documentElement.dataset.motion = on ? "on" : "off";
  }, [on]);
  return [on, toggle];
}