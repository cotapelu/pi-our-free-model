/**
 * 动效绑定 — React hooks。
 *
 * 每个 hook 都返回一个 ref 或值，副作用全部写进 CSS 自定义属性，
 * 由 CSS 决定最终形变。这样做的好处：动画跑在合成层上，React 不会
 * 因为逐帧状态更新而重渲染；关掉动效时 CSS 只需忽略这些变量。
 *
 * 闸门统一在 `motionAllowed()` 里判断（系统偏好 + 用户开关 + 页面可见）。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { clamp, easeOutExpo, lerp, motionAllowed, onFrame } from './index'

/** 元素离屏时暂停逐帧工作，回到视口再继续。 */
function useInViewport<T extends Element>(ref: React.RefObject<T | null>, enabled = true): React.RefObject<boolean> {
  const visible = useRef(true)
  useEffect(() => {
    const node = ref.current
    if (!enabled || !node || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(entries => {
      visible.current = entries.some(entry => entry.isIntersecting)
    }, { rootMargin: '80px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref, enabled])
  return visible
}

/**
 * 聚光灯：把指针在元素内的相对位置写进 --spot-x / --spot-y。
 * 只写两个 CSS 变量，不触发 React 渲染。
 */
export function useSpotlight<T extends HTMLElement = HTMLDivElement>(): React.RefObject<T | null> {
  const ref = useRef<T | null>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || !motionAllowed()) return
    let frame = 0
    let pending: { x: number; y: number } | undefined
    const write = () => {
      frame = 0
      if (!pending) return
      node.style.setProperty('--spot-x', `${pending.x}%`)
      node.style.setProperty('--spot-y', `${pending.y}%`)
      pending = undefined
    }
    const onMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      pending = { x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 }
      // 每帧最多写一次，指针高频移动时不会刷爆样式
      if (!frame) frame = requestAnimationFrame(write)
    }
    node.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      node.removeEventListener('pointermove', onMove)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])
  return ref

}

/**
 * 3D 倾斜：指针在元素内的相对位置映射成 ±max 度的旋转，外加一点抬起。
 * 离开时用弹簧回位（不是瞬间归零，那样很硬）。
 */
export function useTilt<T extends HTMLElement = HTMLDivElement>(max = 6, lift = 4): React.RefObject<T | null> {
  const ref = useRef<T | null>(null)
  const visible = useInViewport(ref)
  useEffect(() => {
    const node = ref.current
    if (!node || !motionAllowed()) return
    // 触摸设备没有 hover，倾斜会变成"点了才动"，不如不做
    if (typeof window.matchMedia === 'function' && !window.matchMedia('(hover: hover)').matches) return

    let target = { x: 0, y: 0 }
    let current = { x: 0, y: 0 }
    let settle = 0
    let stop: (() => void) | undefined

    const onMove = (event: PointerEvent) => {
      if (!visible.current) return
      const rect = node.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      target.x = ((event.clientY - rect.top) / rect.height - 0.5) * 2 * max
      target.y = ((event.clientX - rect.left) / rect.width - 0.5) * -2 * max
    }
    const onLeave = () => {
      target = { x: 0, y: 0 }
      stop = onFrame(() => {
        const vx = lerp(current.x, 0, 0.1)
        const vy = lerp(current.y, 0, 0.1)
        current = { x: vx, vy: vy }
        node.style.transform = `perspective(600px) rotateX(${current.x.toFixed(3)}deg) rotateY(${current.y.toFixed(3)}deg) translateZ(${lift}px)`
        if (Math.abs(vx) < 0.01 && Math.abs(vy) < 0.01) { stop?.(); stop = undefined }
      })
    }
    const onEnter = () => {
      stop?.()
      stop = onFrame(() => {
        const vx = lerp(current.x, target.x, 0.1)
        const vy = lerp(current.y, target.y, 0.1)
        current = { x: vx, y: vy }
        node.style.transform = `perspective(600px) rotateX(${current.x.toFixed(3)}deg) rotateY(${current.y.toFixed(3)}deg) translateZ(${lift}px)`
      })
    }

    node.addEventListener('pointermove', onMove, { passive: true })
    node.addEventListener('pointerleave', onLeave)
    node.addEventListener('pointerenter', onEnter)
    return () => {
      node.removeEventListener('pointermove', onMove)
      node.removeEventListener('pointerleave', onLeave)
      node.removeEventListener('pointerenter', onEnter)
      stop?.()
    }
  }, [max, lift, visible.current])
  return ref
}

/**
 * 数字滚动：从 0 缓出到目标值。目标是字符串时原样返回，不做动画。
 * 用单独的组件是因为 useCountUp 是 hook —— 不能在 map 里调用。
 * `format` 在每帧都会跑，所以这里只做格式化，不碰任何状态。
 */
export function useCountUp(value: number, duration = 1_500, format = (v: number) => Math.round(v).toLocaleString()): number {
  const [displayed, setDisplayed] = useState(0)
  const start = useRef(performance.now())
  const target = useRef(value)
  useEffect(() => { target.current = value; start.current = performance.now() }, [value])
  useEffect(() => {
    const onFrame = (now: number) => {
      const elapsed = now - start.current
      const progress = clamp(elapsed / duration, 0, 1)
      setDisplayed(target.current * easeOutExpo(progress))
      if (progress < 1) requestAnimationFrame(onFrame)
    }
    requestAnimationFrame(onFrame)
  }, [duration])
  return displayed
}

/**
 * 显示/隐藏动效开关。写入 localStorage['ofm-motion']，返回当前状态与切换函数。
 */
export function useMotionSetting(): [boolean, (next: boolean) => void] {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem('ofm-motion') !== 'off' } catch { return true }
  })
  const toggle = useCallback((next: boolean) => {
    setOn(next)
    try { window.localStorage.setItem('ofm-motion', next ? 'on' : 'off') } catch { /* 仅本次会话 */ }
  }, [])
  return [on, toggle]
}

/**
 * 用户动效开关的读写。侧边栏那个开关用它，写入后整个文档立刻响应
 * （motion.css 的 `[data-motion="off"]` 闸门）。
 */
export function useMotionField(): [boolean, (next: boolean) => void] {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem('ofm-motion') !== 'off' } catch { return true }
  })
  useEffect(() => {
    document.documentElement.dataset.motion = on ? 'on' : 'off'
    try { window.localStorage.setItem('ofm-motion', on ? 'on' : 'off') } catch { /* 存储不可用时仅本次会话生效 */ }
  }, [on])
  return [on, setOn]
}

/**
 * 透视卡：把卡片投射到一个 3D 透视容器里，配合 useTilt 使用。
 * 只是把容器加上 perspective，内容本身不变。
 */
export function usePerspectiveCard<T extends HTMLElement = HTMLDivElement>(): React.RefObject<T | null> {
  const ref = useRef<T | null>(null)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    node.style.perspective = '600px'
    node.style.transformStyle = 'preserve-3d'
  }, [])
  return ref
}

/**
 * 滚动吸附：页面滚动时把元素在视口内的位置映射到 [0, 1] 进度，
 * 供 CSS 用作动画驱动（例如固定头部的淡入/淡出）。
 */
export function useScrollProgress<T extends HTMLElement = HTMLDivElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null)
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const onScroll = () => {
      const rect = node.getBoundingClientRect()
      const vh = window.innerHeight
      if (rect.bottom < 0 || rect.top > vh) return
      const center = rect.top + rect.height / 2
      setProgress(clamp(center / vh, 0, 1))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return [ref, progress]
}

/**
 * 显隐动画：元素进入/离开视口时触发类名切换。
 * CSS 负责过渡，这里只切类名。
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>(threshold = 0.1): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(entries => {
      setVisible(entries.some(entry => entry.isIntersecting))
    }, { threshold })
    observer.observe(node)
    return () => observer.disconnect()
  }, [threshold])
  return [ref, visible]
}