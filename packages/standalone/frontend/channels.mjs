import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { shared } from 'ofm-shared-client'
import { ChannelBrowser } from './components/channel-browser'
import 'ofm-shared-styles.css'

const { EacAuth, useEacLogin, DICT, Tank, usePool, poolReading, capacityText, CHANNEL_PROVIDERS, LedgerPage, LogsPage } = shared
const h = React.createElement
const t = key => DICT.vi[key] ?? key
t.locale = 'vi'
let requestLifetime = new AbortController()
const ctx = {
  connection: { rpc: {
    async call(_base, _method, payload, signal) {
      const lifetime = requestLifetime.signal
      const response = await fetch('/api/management/channels/rpc', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.any([signal, lifetime]), credentials: 'same-origin',
      })
      const result = await response.json()
      lifetime.throwIfAborted()
      if (response.status === 401) window.dispatchEvent(new CustomEvent('ofm:unauthorized'))
      if (!response.ok) throw new Error(result.error ?? '渠道请求失败')
      return result
    },
  } },
}
async function rpc(method, payload = {}) {
  const result = await ctx.connection.rpc.call('/api', 'channel-pack', { method, payload }, AbortSignal.timeout(180000))
  if (!result.ok) throw new Error(result.error?.message ?? '渠道操作失败')
  return result.value
}
const lockedProviders = new Set(['loomy'])

function ChannelTools({ summary }) {
  const [provider, setProvider] = React.useState('lobsterai')
  const [status, setStatus] = React.useState()
  const [lock, setLock] = React.useState()
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [accounts, setAccounts] = React.useState([])
  const [account, setAccount] = React.useState('')
  const [nickname, setNickname] = React.useState('')
  const file = React.useRef()
  const generation = React.useRef(0)
  const reload = React.useCallback(async () => {
    const started = ++generation.current
    const [statuses, value, nextLock] = await Promise.all([
      rpc('provider.status', { providers: [provider] }),
      rpc('account.list', { provider }),
      lockedProviders.has(provider) ? rpc('credits.permanentLock', { provider }) : undefined,
    ])
    if (started !== generation.current) return
    setStatus(statuses.statuses[provider])
    setAccounts(value.accounts)
    setLock(nextLock)
  }, [provider])
  React.useEffect(() => {
    setStatus(undefined); setLock(undefined); setAccounts([]); setAccount(''); setNickname(''); setMessage('')
    let active = true
    void reload().catch(error => { if (active) setMessage(error.message) })
    return () => { active = false; generation.current++ }
  }, [reload])
  const run = async action => {
    setBusy(true); setMessage('')
    try {
      await action()
      await reload()
      window.dispatchEvent(new CustomEvent('ofm:channels'))
      summary.reload?.()
      setMessage(t('channels.saved'))
    } catch (error) { setMessage(error.message) }
    finally { setBusy(false) }
  }
  const backup = async () => {
    const value = await rpc('backup.export')
    const blob = new Blob([JSON.stringify(value.payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url; link.download = `ofm-channels-${new Date().toISOString().slice(0, 10)}.json`
    link.click(); URL.revokeObjectURL(url)
    setMessage(t('channels.backupExported'))
  }
  const importBackup = async () => {
    if (!file.current?.files?.[0]) { setMessage(t('channels.selectFile')); return }
    setBusy(true); setMessage('')
    try {
      const text = await file.current.files[0].text()
      await rpc('backup.import', { payload: JSON.parse(text) })
      setMessage(t('channels.backupImported'))
    } catch (error) { setMessage(error.message) }
    finally { setBusy(false); file.current.value = '' }
  }
  const permanentLock = async () => {
    if (!confirm(t('channels.confirmLock', { provider }))) return
    setBusy(true)
    try {
      await rpc('credits.permanentLock', { provider })
      await reload()
      setMessage(t('channels.locked'))
    } catch (error) { setMessage(error.message) }
    finally { setBusy(false) }
  }

  return h('div', { className: 'channel-tools' },
    h('div', { className: 'ct-header' },
      h('h3', null, t('channels.tools')),
      h('select', { value: provider, onChange: e => setProvider(e.target.value), disabled: busy },
        Object.entries(CHANNEL_PROVIDERS).map(([id, meta]) => h('option', { key: id, value: id }, meta.name))),
    ),
    h('div', { className: 'ct-body' },
      busy && h('div', { className: 'ct-busy' }, h('span', { className: 'spinner' }), t('channels.loading')),
      status && h('div', { className: 'ct-status' },
        h('div', { className: 'ct-status-row' }, h('span', null, t('channels.status')), h('span', null, status ? t('channels.online') : t('channels.offline'))),
        h('div', { className: 'ct-status-row' }, h('span', null, t('channels.quota')), h('span', null, `${status.quota.used ?? 0} / ${status.quota.limit ?? 0}`)),
        h('div', { className: 'ct-status-row' }, h('span', null, t('channels.window')), h('span', null, status.quota.window)),
      ),
      lock !== undefined && h('div', { className: 'ct-lock' },
        h('label', null, h('input', { type: 'checkbox', checked: lock, disabled: busy, onChange: e => setBusy(true) && run(async () => {
          await rpc('credits.permanentLock', { provider, lock: e.target.checked })
          await reload()
          setBusy(false)
        }) }), t('channels.permanentLock')),
      ),
      accounts.length && h('div', { className: 'ct-accounts' },
        h('h4', null, t('channels.accounts')),
        h('select', { value: account, onChange: e => setAccount(e.target.value) },
          h('option', { value: '' }, t('channels.selectAccount')),
          accounts.map(acc => h('option', { key: acc.id, value: acc.id }, `${acc.nickname || acc.id} (${acc.status || 'unknown'})`))),
        h('button', { onClick: async () => { run(async () => {
          await rpc('account.remove', { provider, id: account })
          await reload()
        }) }, t('channels.removeAccount')),
        h('button', { onClick: async () => { run(async () => {
          await rpc('account.add', { provider, nickname })
          await reload()
        }) }, t('channels.addAccount')),
        h('input', { value: nickname, onChange: e => setNickname(e.target.value), placeholder: t('channels.nickname') }),
      ),
      message && h('p', { className: `ct-message ${message.startsWith('错误') ? 'error' : 'success'}` }, message),
    ),
    h('div', { className: 'ct-actions' },
      h('button', { className: 'backup-btn', onClick: backup, disabled: busy }, t('channels.backup')),
      h('button', { className: 'import-btn', onClick: () => file.current?.click(), disabled: busy }, t('channels.import')),
      h('input', { type: 'file', ref: file, accept: '.json', style: { display: 'none' }, onChange: importBackup }),
      lockedProviders.has(provider) && h('button', { className: 'lock-btn', onClick: permanentLock, disabled: busy }, t('channels.toggleLock')),
    ),
  )

function ChannelPage() {
  const [summary, setSummary] = React.useState()
  const [provider, setProvider] = React.useState('lobsterai')
  const [activeTab, setActiveTab] = React.useState('browser')
  const generation = React.useRef(0)
  const reload = React.useCallback(() => {
    const started = ++generation.current
    try {
      const value = await rpc('provider.status', { providers: [provider] })
      if (started === generation.current) setSummary(value)
    } catch (error) {
      if (started === generation.current) console.error(error)
    }
  }, [provider])
  React.useEffect(() => {
    let active = true
    void reload().catch(console.error)
    return () => { active = false; generation.current++ }
  }, [reload])
  return h('div', { className: 'channel-page' },
    h('header', { className: 'ch-header' },
      h('h2', null, t('channels.title')),
      h('select', { value: provider, onChange: e => setProvider(e.target.value) },
        Object.entries(CHANNEL_PROVIDERS).map(([id, meta]) => h('option', { key: id, value: id }, meta.name))),
    ),
    h('nav', { className: 'ch-tabs' },
      h('button', { className: activeTab === 'browser' ? 'active' : '', onClick: () => setActiveTab('browser') }, t('channels.browser')),
      h('button', { className: activeTab === 'tools' ? 'active' : '', onClick: () => setActiveTab('tools') }, t('channels.tools')),
      h('button', { className: activeTab === 'ledger' ? 'active' : '', onClick: () => setActiveTab('ledger') }, t('channels.ledger')),
      h('button', { className: activeTab === 'logs' ? 'active' : '', onClick: () => setActiveTab('logs') }, t('channels.logs')),
    ),
    activeTab === 'browser' && summary && h(ChannelBrowser, { summary, provider }),
    activeTab === 'tools' && summary && h(ChannelTools, { summary }),
    activeTab === 'ledger' && summary && h(LedgerPage, { summary, provider, reload }),
    activeTab === 'logs' && summary && h(LogsPage, { summary, provider }),
  )
}

function EacLoginPage({ summary, onClose }) {
  const [provider, setProvider] = React.useState('opencode')
  const [email, setEmail] = React.useState('')
  const [status, setStatus] = React.useState()
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const generation = React.useRef(0)
  const reload = React.useCallback(async () => {
    const started = ++generation.current
    const [statuses, accounts] = await Promise.all([
      rpc('provider.status', { providers: [provider] }),
      rpc('account.list', { provider }),
    ])
    if (started !== generation.current) return
    setStatus(statuses.statuses[provider])
    setMessage(`${accounts.length} accounts`)
  }, [provider])
  React.useEffect(() => { void reload() }, [reload])
  const run = async action => {
    setBusy(true); setMessage('')
    try {
      await action()
      await reload()
      setMessage(t('eacLogin.saved'))
    } catch (error) { setMessage(error.message) }
    finally { setBusy(false) }
  }
  return h('div', { className: 'eac-login-page' },
    h('header', { className: 'el-header' },
      h('h2', null, t('eacLogin.title')),
      h('button', { className: 'close-btn', onClick: onClose }, '×'),
    ),
    h('div', { className: 'el-body' },
      h('select', { value: provider, onChange: e => setProvider(e.target.value) },
        h('option', { value: 'opencode' }, 'OpenCode'),
        h('option', { value: 'gemini' }, 'Gemini'),
      ),
      status && h('div', { className: 'el-status' },
        h('span', null, t('eacLogin.status')), h('span', null, status ? t('eacLogin.online') : t('eacLogin.offline')),
      ),
      h('div', { className: 'el-form' },
        h('label', null, h('span', null, t('eacLogin.email')), h('input', { type: 'email', value: email, onChange: e => setEmail(e.target.value), placeholder: t('eacLogin.emailPlaceholder') })),
        h('button', { className: 'login-btn', onClick: async () => {
          run(async () => {
            await rpc('account.login', { provider, email })
            await reload()
          })
        }, disabled: busy || !email, className: 'login-btn' }, busy ? t('eacLogin.loggingIn') : t('eacLogin.login')),
      ),
      message && h('p', { className: `el-message ${message.startsWith('错误') ? 'error' : 'success'}` }, message),
    ),
  )
}

async function main() {
  const container = document.getElementById('channel-root')
  if (!container) return
  const summary = { reload: () => {} }
  const root = createRoot(container)
  root.render(React.createElement(ChannelPage))
  container.addEventListener('ofm:eac-login', event => {
    if (event.detail?.provider) {
      const portal = document.createElement('div')
      document.body.appendChild(portal)
      createRoot(portal).render(React.createElement(EacLoginPage, { summary, onClose: () => { portal.remove() } }))
    }
  })
}

main()