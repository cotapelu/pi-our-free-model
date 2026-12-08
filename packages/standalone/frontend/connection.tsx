import { useState } from 'react'
import { Cable, Check, CircleCheck, Copy, Eye, EyeOff, KeyRound, Link2, LockKeyhole, RotateCcw, ShieldAlert, Terminal } from 'lucide-react'
import { Button, Card } from './components/ui'
import { useTranslation } from 'react-i18next'
import type { Host, Summary } from './types'
// API 接入与服务设置共用同一套表单语言（分组卡片 / 字段行 / 凭据框）。
// 这个 import 是必需的：connection 在主包里，而 settings.css 原先只被
// 懒加载的 settings.tsx 引入 —— 只访问本页时样式根本没下载。
import './settings.css'

export function Connection({ summary, host, active }: { summary: Summary; host: Host; active: boolean }) {
  const { t } = useTranslation()
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  if (!active) return null
  const endpoint = `${summary.baseUrl}/v1`
  const model = summary.catalog.find(row => row.routable)?.id ?? 'MODEL_ID'
  const example = `curl ${summary.baseUrl}/v1/chat/completions \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify({ model, messages: [{ role: 'user', content: '你好' }] })}'`
  const run = async (action: () => Promise<void>, message = '') => {
    setBusy(true); setNotice(''); setError('')
    try { await action(); if (message) setNotice(message) }
    catch (reason) { setError(reason instanceof Error ? reason.message : t('connection.actionFailed')) }
    finally { setBusy(false) }
  }
  const copy = async (id: string, text: string, message: string) => run(async () => {
    await host.copy(text)
    setCopied(id)
    window.setTimeout(() => setCopied(current => current === id ? '' : current), 1600)
  }, message)
  const toggleKey = () => void run(async () => {
    if (apiKey) { setApiKey(''); return }
    setApiKey(await host.getApiKey())
  })
  const rotate = () => {
    if (!window.confirm(t('connection.confirmRotate'))) return
    void run(async () => setApiKey(await host.rotateKey()), t('connection.rotated'))
  }
  return <div className="connection-browser" data-testid="connection-ready">
    <header className="dashboard-heading"><div><div className="heading-eyebrow">CONNECT YOUR TOOLS</div>
      <h1>{t('connection.title')}</h1><p>{t('connection.subtitle')}</p></div>
      <Cable size={22} aria-hidden="true" /></header>
    {notice && <p className="connection-feedback" role="status"><CircleCheck size={15} />{notice}</p>}
    {error && <p className="connection-error" role="alert"><ShieldAlert size={16} />{error}</p>}
    <Card className="connection-card"><div className="connection-card-heading"><span className="cx-icon"><KeyRound size={16} /></span><div><h2>{t('connection.credentials')}</h2><p>{t('connection.independentKeys')}</p></div></div>
      <label className="field-label" htmlFor="connection-endpoint">{t('connection.endpoint')}</label>
      <div className="copy-field"><div className="cx-field"><Link2 size={14} /><input id="connection-endpoint" readOnly value={endpoint} /></div>
        <Button variant="outline" className={copied === 'endpoint' ? 'cx-copied' : undefined} disabled={busy} onClick={() => void copy('endpoint', endpoint, t('connection.copiedEndpoint'))}>{copied === 'endpoint' ? <Check size={14} /> : <Copy size={14} />}{t('connection.copyEndpoint')}</Button></div>
      <label className="field-label" htmlFor="connection-key">{t('connection.apiKey')}</label>
      <div className="copy-field"><div className={`cx-field${apiKey ? ' cx-revealed' : ''}`}><LockKeyhole size={14} /><input id="connection-key" type={apiKey ? 'text' : 'password'} readOnly value={apiKey} placeholder={t('connection.keyPlaceholder')} /></div>
        <Button variant="outline" disabled={busy} onClick={toggleKey}>{apiKey ? <EyeOff size={14} /> : <Eye size={14} />}{apiKey ? t('connection.hideKey') : t('connection.showKey')}</Button>
        <Button variant="outline" className={copied === 'key' ? 'cx-copied' : undefined} disabled={!apiKey || busy} onClick={() => void copy('key', apiKey, t('connection.copiedKey'))}>{copied === 'key' ? <Check size={14} /> : <Copy size={14} />}{t('connection.copy')}</Button></div>
      <p className="footnote">{t('connection.footnote')}</p>
    </Card>
    <Card className="connection-card"><div className="connection-card-heading"><span className="cx-icon"><Terminal size={16} /></span><div><h2>{t('connection.quickStart')}</h2><p>{t('connection.quickStartDesc')}</p></div>
      <Button variant="ghost" className={copied === 'example' ? 'cx-copied' : undefined} disabled={busy} onClick={() => void copy('example', example, t('connection.copiedExample'))}>{copied === 'example' ? <Check size={14} /> : <Copy size={14} />}{t('connection.copyExample')}</Button></div>
      <pre className="connection-example cx-code">{example}</pre>
    </Card>
    <Card className="connection-card connection-danger"><div className="connection-card-heading"><span className="cx-icon cx-icon-danger"><ShieldAlert size={16} /></span><div><h2>{t('connection.rotateKey')}</h2><p>{t('connection.rotateDesc')}</p></div></div>
      <Button variant="outline" className="cx-danger-btn" disabled={busy} onClick={rotate}><RotateCcw size={15} />{t('connection.rotate')}</Button></Card>
  </div>
}