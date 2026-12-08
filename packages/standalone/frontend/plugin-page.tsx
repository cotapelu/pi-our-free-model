import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react'
import { Button } from './components/ui'
import type { PluginPage as PluginPageRecord } from './types'

interface ThemeMessage {
  __ofm: 1
  type: 'theme'
  theme: 'light' | 'dark'
  tokens: Record<string, string>
}

function themeMessage(): ThemeMessage {
  const root = getComputedStyle(document.documentElement)
  const body = getComputedStyle(document.body)
  const read = (name: string, fallback: string) => {
    const value = root.getPropertyValue(name).trim()
    return value === '' ? fallback : value
  }
  return {
    __ofm: 1,
    type: 'theme',
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    tokens: {
      '--ofm-bg': body.backgroundColor || read('--dsw-alias-bg-layer-1', '#ffffff'),
      '--ofm-panel': read('--dsw-alias-bg-layer-2', body.backgroundColor || '#ffffff'),
      '--ofm-text': body.color || read('--dsw-alias-label-primary', '#111827'),
      '--ofm-muted': read('--dsw-alias-label-secondary', '#6b7280'),
      '--ofm-accent': read('--accent', '#0d9488'),
      '--ofm-border': read('--dsw-alias-border-l1', 'rgba(0,0,0,.12)'),
      '--ofm-radius': '14px',
    },
  }
}

/**
 * One page plugin, rendered in a sandboxed iframe.
 *
 * `sandbox="allow-scripts"` gives the frame an opaque origin: it cannot reach
 * this document, its storage, or its cookies. Everything it asks for crosses
 * the postMessage bridge, and this parent validates the sender and forwards
 * only the allowlisted RPC methods to the management API.
 */
export function PluginPage({ page, onNotice }: { page: PluginPageRecord; onNotice?: (message: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(640)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [generation, setGeneration] = useState(0)
  /* An iframe fires `load` even for the host's 404 body, so `onLoad` alone can
     never tell "loaded fine" from "the asset is gone" (a plugin uninstalled
     while its page was open). The page bridge announces `ready` on boot; if it
     never does, the frame shows the failure state instead of a spinner that
     runs forever. */
  const readyRef = useRef(false)

  const post = (message: unknown) => {
    frame.current?.contentWindow?.postMessage(message, '*')
  }

  const sendTheme = () => post(themeMessage())

  useEffect(() => {
    const target = frame.current
    if (target === null) return
    readyRef.current = false
    const deadline = window.setTimeout(() => { if (!readyRef.current) setState('failed') }, 10_000)
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== target.contentWindow) return
      const data = event.data
      if (data === null || typeof data !== 'object' || data.__ofm !== 1) return
      if (data.type === 'ready') {
        readyRef.current = true
        window.clearTimeout(deadline)
        setState('ready')
        sendTheme()
        return
      }
      if (data.type === 'resize') {
        const next = Number(data.height)
        if (Number.isFinite(next) && next > 0) setHeight(Math.max(320, Math.min(2400, Math.round(next))))
        return
      }
      if (data.type === 'notice') {
        const text = typeof data.message === 'string' ? data.message.trim() : ''
        if (text) onNotice?.(data.message)
        return
      }
      if (data.type === 'rpc') {
        const response = await fetch('/api/management/channels/rpc', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(data.payload), credentials: 'same-origin',
        })
        const result = await response.json()
        post({ __ofm: 1, type: 'rpc-reply', id: data.id, ok: response.ok, ...result })
        return
      }
    }
    target.addEventListener('load', () => { if (!readyRef.current) window.clearTimeout(deadline) })
    target.addEventListener('message', onMessage)
    return () => { target.removeEventListener('message', onMessage) }
  }, [])

  useEffect(() => {
    const style = document.createElement('style')
    style.textContent = `
      @media (prefers-color-scheme: dark) {
        :root { color-scheme: dark; }
      }
    `
    document.head.appendChild(style)
    return () => document.head.removeChild(style)
  }, [])

  const [height, setHeight] = useState(640)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [generation, setGeneration] = useState(0)
  const readyRef = useRef(false)

  const post = (message: unknown) => {
    frame.current?.contentWindow?.postMessage(message, '*')
  }

  const sendTheme = () => post(themeMessage())

  useEffect(() => {
    const target = frame.current
    if (target === null) return
    readyRef.current = false
    const deadline = window.setTimeout(() => { if (!readyRef.current) setState('failed') }, 10_000)
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== target.contentWindow) return
      const data = event.data
      if (data === null || typeof data !== 'object' || data.__ofm !== 1) return
      if (data.type === 'ready') {
        readyRef.current = true
        window.clearTimeout(deadline)
        setState('ready')
        sendTheme()
        return
      }
      if (data.type === 'resize') {
        const next = Number(data.height)
        if (Number.isFinite(next) && next > 0) setHeight(Math.max(320, Math.min(2400, Math.round(next))))
        return
      }
      if (data.type === 'notice') {
        const text = typeof data.message === 'string' ? data.message.trim() : ''
        if (text) onNotice?.(data.message)
        return
      }
      if (data.type === 'rpc') {
        const response = await fetch('/api/management/channels/rpc', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(data.payload), credentials: 'same-origin',
        })
        const result = await response.json()
        post({ __ofm: 1, type: 'rpc-reply', id: data.id, ok: response.ok, ...result })
        return
      }
    }
    target.addEventListener('load', () => { if (!readyRef.current) window.clearTimeout(deadline) })
    target.addEventEventListener('message', onMessage)
    return () => { target.removeEventListener('message', onMessage) }
  }, [])

  useEffect(() => {
    const style = document.createElement('style')
    style.textContent = `
      @media (prefers-color-scheme: dark) {
        :root { color-scheme: dark; }
      }
    `
    document.head.appendChild(style)
    return () => document.head.removeChild(style)
  }, [])

  const sendTheme = () => {
    frame.current?.contentWindow?.postMessage(themeMessage(), '*')
  }

  const reload = () => {
    setState('loading')
    frame.current?.src = frame.current?.src
  }

  if (state === 'loading') {
    return <div className="plugin-page-loading"><span className="spinner" />加载插件页面…</div>
  }
  if (state === 'failed') {
    return <div className="plugin-page-failed" role="alert">
      <span>插件页面加载失败</span>
      <button onClick={() => { setState('loading'); window.location.reload() }}>重试</button>
    </div>
  }

  return <iframe
    ref={frame}
    src={page.url}
    sandbox="allow-scripts"
    title={page.title}
    style={{ width: '100%', height, border: 'none', minHeight: 320 }}
    onLoad={() => { if (!readyRef.current) setState('loading') }}
    onError={() => setState('failed')}
    allow="clipboard-read; clipboard-write"
  />