import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CircleAlert, ExternalLink, Lightbulb, LogOut, MessageSquareWarning, RefreshCw } from 'lucide-react'
import { Badge, Button, Input } from './components/ui'
import { ProviderIcon } from './components/provider-icon'
import { failureMessage, management } from './management'
import { useTranslation } from 'react-i18next'

interface Auth { signedIn: boolean; login: string }
interface Start { session: string; userCode: string; verifyUrl: string; expiresIn: number }
const POLL_MS = 3000

/**
 * 插件内反馈：GitHub 登录后提交问题或功能愿望。
 *
 * 为什么要求登录：匿名问题单无法回访，也无法判断同一个抱怨出现了几次。
 * 登录只索取 GitHub 的只读身份（read:user），不请求任何仓库写权限，
 * 令牌也只用来向本项目自己的反馈服务证明"这条是谁提的"。
 *
 * 令牌全程留在本地服务里（见 packages/standalone/feedback.mjs），
 * 页面只拿得到 login 字符串 —— 即便页面被注入脚本也偷不走凭据。
 */
export function Feedback({ version, active }: { version: string; active: boolean }) {
  const { t } = useTranslation()
  const [auth, setAuth] = useState<Auth>({ signedIn: false, login: '' })
  const [login, setLogin] = useState<Start>()
  const [kind, setKind] = useState<'bug' | 'wish'>('bug')
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [sent, setSent] = useState('')
  const live = useRef(true)
  const pollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => { live.current = false; clearTimeout(pollTimer.current) }, [])

  const readAuth = useCallback(async () => {
    try {
      const value = await management<Auth>('/feedback')
      if (live.current) setAuth(value)
    } catch { /* 状态读取失败不该挡住表单，登录按钮会再报一次 */ }
  }, [])
  useEffect(() => { if (active) void readAuth() }, [active, readAuth])

  const signIn = async () => {
    if (busy) return
    setBusy('signin'); setError(''); setStatus('')
    try {
      const value = await management<Start>('/feedback/start', {})
      if (!live.current) return
      setLogin(value)
      setStatus(t('feedback.status.authOpened'))
      window.open(value.verifyUrl, '_blank', 'noopener,noreferrer')
    } catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { if (live.current) setBusy('') }
  }

  // 轮询授权结果。只在登录流程进行中运行，成功后立刻停 —— 常驻轮询
  // 会让一台已经登录的机器每隔几秒向外部服务发一次无意义的请求。
  useEffect(() => {
    if (!login) return undefined
    let cancelled = false
    const tick = async () => {
      try {
        const value = await management<{ status: string; login?: string; error?: string }>('/feedback/poll', { session: login.session })
        if (cancelled || !live.current) return
        if (value.status === 'ok') {
          setLogin(undefined); setAuth({ signedIn: true, login: value.login ?? '' })
          setStatus(t('feedback.status.loggedIn')); return
        }
        if (value.status === 'expired') { setLogin(undefined); setError(t('feedback.error.expired')); return }
        if (value.status === 'denied') { setLogin(undefined); setError(t('feedback.error.denied')); return }
        pollTimer.current = setTimeout(() => { void tick() }, POLL_MS)
      } catch (reason) {
        if (cancelled || !live.current) return
        setLogin(undefined); setError(failureMessage(reason))
      }
    }
    pollTimer.current = setTimeout(() => { void tick() }, POLL_MS)
    return () => { cancelled = true; clearTimeout(pollTimer.current) }
  }, [login])

  const signOut = async () => {
    setBusy('signout'); setError(''); setStatus('')
    try { const value = await management<Auth>('/feedback/signout', {}); if (live.current) { setAuth(value); setStatus(t('feedback.status.signedOut')) } }
    catch (reason) { if (live.current) setError(failureMessage(reason)) }
    finally { if (live.current) setBusy('') }
  }

  const submit = async () => {
    if (busy) return
    setBusy('submit'); setError(''); setStatus(''); setSent('')
    try {
      const result = await management<{ id: string }>('/feedback/submit', {
        kind, title, detail,
        version, platform: navigator.platform, page: 'feedback',
      }, undefined, { signOutOn401: false })
      if (!live.current) return
      setTitle(''); setDetail(''); setSent(result.id)
      setStatus(t('feedback.status.submitted', { id: result.id }))
    } catch (reason) {
      if (!live.current) return
      const code = (reason as any)?.status
      if (code === 401) {
        setAuth({ signedIn: false, login: '' })
        setError(t('feedback.error.sessionExpired'))
        return
      }
      if (code === 400) {
        setError(t('feedback.error.badRequest'))
        return
      }
      if (code === 502) {
        setError(t('feedback.error.unreachable'))
        return
      }
      setError(failureMessage(reason))
    } finally {
      if (live.current) setBusy('')
    }
  }

  return <div className="feedback-page">
    <header className="page-header"><h1><MessageSquareWarning size={22} /> {t('feedback.title')}</h1>
      <p>{t('feedback.subtitle')}</p></header>
    {status && <div className="notice notice-enter" role="status">{status}<button className="text-button" onClick={() => setStatus('')}>{t('common.close')}</button></div>}
    {error && <div className="notice error-notice notice-enter" role="alert"><CircleAlert size={16} /><span>{error}</span><button className="text-button" onClick={() => setError('')}>{t('common.close')}</button></div>}
    {!auth.signedIn ? (
      <div className="feedback-auth">
        <div className="auth-card">
          <h2><MessageSquareWarning size={20} /> {t('feedback.loginRequired')}</h2>
          <p>{t('feedback.loginExplanation')}</p>
          <div className="auth-scopes">
            <Badge><Check size={12} /> read:user</Badge>
            <span className="scope-desc">{t('feedback.scopeDesc')}</span>
          </div>
          <Button onClick={signIn} disabled={busy}><RefreshCw size={16} className={busy === 'signin' ? 'spinning' : ''} />{busy === 'signin' ? t('feedback.signingIn') : t('feedback.githubLogin')}</Button>
          {error && <p className="auth-error">{error}</p>}
        </div>
      </div>
    ) : (
      <form className="feedback-form" onSubmit={event => { event.preventDefault(); void submit() }}>
        <div className="feedback-header">
          <div className="user-info">
            <ProviderIcon id="github" name={auth.login} size={28} />
            <div><strong>{auth.login}</strong><span>{t('feedback.loggedInAs')}</span></div>
          </div>
          <Button variant="ghost" onClick={signOut} disabled={busy}><LogOut size={16} />{t('feedback.logout')}</Button>
        </div>
        <div className="feedback-fields">
          <label>{t('feedback.kind')}<div className="kind-selector">
            <label><input type="radio" name="kind" value="bug" checked={kind === 'bug'} onChange={() => setKind('bug')} /><span><Lightbulb size={14} />{t('feedback.wish')}</span></label>
            <label><input type="radio" name="kind" value="wish" checked={kind === 'wish'} onChange={() => setKind('wish')} /><span><CircleAlert size={14} />{t('feedback.bug')}</span></label>
          </div></label>
          <label>{t('feedback.title')}<Input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} placeholder={t('feedback.titlePlaceholder')} /></label>
          <label>{t('feedback.detail')}<textarea required rows={8} value={detail} onChange={event => setDetail(event.target.value)} placeholder={t('feedback.detailPlaceholder')} /></label>
        </div>
        <div className="feedback-footer">
          <div className="feedback-hints">
            <span><Check size={14} />{t('feedback.hint.noSecrets')}</span>
            <span><Check size={14} />{t('feedback.hint.reproducible')}</span>
            <span><Check size={14} />{t('feedback.hint.oneIssue')}</span>
          </div>
          <Button type="submit" disabled={busy || !title.trim() || !detail.trim()}><RefreshCw size={16} className={busy === 'submit' ? 'spinning' : ''} />{busy === 'submit' ? t('feedback.submitting') : t('feedback.submit')}</Button>
        </div>
        {sent && <div className="feedback-sent">{t('feedback.sent', { id: sent })}</div>}
      </form>
    )}
  </div>
}