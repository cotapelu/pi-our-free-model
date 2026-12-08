/**
 * The settings page and its two tabs: the free lane and the co-paid lane.
 *
 * Ported from dsh's `client.js`.
 *
 * @module pi-extension/client/settings.js
 */

import React, { createElement: h, useCallback, useEffect, useMemo, useRef, useState, Fragment } from 'react'
import { api, kilo, ago, copy } from '../api.js'
import { useAsync } from '../hooks.js'
import { showToast, osNotify } from '../toast.js'
import { Button, Pill, PageHero, Panel, Section, PanelSkeleton, PanelError, ModelCard, Roster, Heatmap, TrendChart, Sparkline } from '../chrome.js'
import { createSponsorUI } from '../sponsor-ui.js'

export function SettingsPage(props) {
  const t = props.t
  const [busy, setBusy] = useState(false)
  const [benches, setBenches] = useState({})
  const summary = useAsync(() => api('/summary'), [])
  const stats = useAsync(() => api('/stats'), [])
  const [eacAuth, setEacAuth] = useState(undefined)
  useEffect(() => {
    let alive = true
    const load = () => api('/eac/status', { timeout: 20_000 })
      .then(data => { if (alive) setEacAuth(data) })
      .catch(() => { if (alive) setEacAuth({ available: false, authorized: false, login: '' }) })
    load()
    const timer = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(timer) }
  }, [])
  const eacLogin = useEacLogin({ t, summary, onAuth: setEacAuth })

  const { SponsorPage } = createSponsorUI(React, '', null, t, 'console')

  const apply = async patch => {
    setBusy(true)
    try {
      await post('/settings', patch)
      summary.reload(); stats.reload()
    } catch (error) {
      showToast({ title: t('settings.failed'), body: String(error?.message ?? error), tone: 'warn' })
    } finally { setBusy(false) }
  }
  const bench = async model => {
    setBenches(current => ({ ...current, [model.id]: { running: true } }))
    try {
      const result = await post('/bench', { model: model.id }, 330_000)
      setBenches(current => ({ ...current, [model.id]: { running: false, result: t('bench.result', { ttft: result.ttftMs, tps: result.tokensPerSecond ?? '—', reasoning: result.reasoningTokens ?? '—' }) + (result.persisted === false ? ' · ' + t('bench.notSaved') : '') } }))
      summary.reload()
    } catch (error) {
      setBenches(current => ({ ...current, [model.id]: { running: false, result: String(error?.message ?? error) } }))
      summary.reload()
    }
  }

  if (summary.status === 'loading' && summary.data === undefined) return h('div', { className: 'ofm_root' }, h('p', { className: 'ofm_note' }, t('common.loading')))
  if (summary.status === 'error') {
    return h('div', { className: 'ofm_root' },
      h('div', { className: 'ofm_callout ofm_error' }, h('div', null, h('b', null, t('common.error')), h('div', null, summary.error))),
      h('div', null, h(Button, { onClick: () => summary.reload() }, t('common.retry'))))
  }
  const data = summary.data
  const counts = freePoolView(data).counts
  return h(Shell, {
    t, data, counts, summary, stats, eacAuth, setEacAuth, eacLogin,
    busy, setBusy, apply, bench, benches, ctx: props.ctx,
  })
}

export function FreePage(props) {
  const { t, data, counts, summary, stats, eacAuth, eacLogin, busy, catalogBusy, apply, bench, benches, refresh, reprobe } = props
  const { total, selectable, anonymous, kilo: kiloCount } = freePoolView(data)
  const ok = counts.available ?? 0
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(100 * selectable / total))) : null
  const ratio = total > 0 ? selectable / total : 0
  const level = ratio >= 0.6 ? 'ok' : ratio >= 0.3 ? 'busy' : 'over'
  return h('div', { className: 'ofm_page' },
    h(SponsorPage),
    h('header', { className: 'ofm_hero ofm_glass' },
      h('div', { className: 'ofm_pagehead' },
        h('div', { className: 'ofm_pagetitle' },
          h('h2', null, t('pages.free.title')),
          h('p', { className: 'ofm_pagesub' }, t('pages.free.sub'))),
        h('div', { className: 'ofm_pills' },
          h(Pill, { strong: true, tone: data.settings.enabled !== false ? 'ok' : 'err' }, data.settings.enabled !== false ? t('pref.enabled') : 'off'),
          h(Pill, null, `${t('pref.egress')} ${data.egress?.country ?? data.egress?.ip ?? '—'}`),
          h(Pill, null, `${t('pref.probedAt')} ${ago(data.probedAt)}`))),
      h('div', { className: 'ofm_tankrow' },
        h(Tank, { pct, level, size: 'xl', label: `${t('pages.free.tankLabel')} ${pct ?? '—'}%` }),
        h('div', { className: 'ofm_tankside' },
          h('div', { className: 'ofm_pooltop' },
            h('span', { className: `ofm_poolbadge ${level}` },
              h('span', { className: 'ofm_pooldot' }),
              `${t('pages.free.tankLabel')} ${pct ?? '—'}%`),
            h(StarButton, { t })),
          h('div', { className: 'ofm_poolstats', title: t('pages.free.statHint', { total }) },
            h('div', { className: 'ofm_stat' }, h('b', null, String(ok)), h('span', null, t('state.available'))),
            h('div', { className: `ofm_stat${(counts['region-blocked'] ?? 0) > 0 ? ' hot' : ''}` },
              h('b', null, String(counts['region-blocked'] ?? 0)), h('span', null, t('state.regionBlocked'))),
            h('div', { className: 'ofm_stat' }, h('b', null, String(counts.unavailable ?? 0)), h('span', null, t('state.unavailable'))),
            h('div', { className: `ofm_stat${(counts.throttled ?? 0) > 0 ? ' hot' : ''}` },
              h('b', null, String(counts.throttled ?? 0)), h('span', null, t('state.throttled'))),
            h('div', { className: 'ofm_stat' }, h('b', null, String(counts.unknown ?? 0)), h('span', null, t('state.unknown')))),
          h('div', { className: 'ofm_poolmeta' },
            h('span', { className: 'ofm_note' }, total > 0
              ? t('pages.free.tankNote', { selectable, total })
              : t('pages.free.tankEmpty')),
            h('span', { className: 'ofm_note' }, t('pages.free.sources', { anonymous, kilo: kiloCount })),
            h('span', { className: 'ofm_note' }, t('common.description'))),
          h('div', { className: 'ofm_row' },
            h(Button, { disabled: busy || catalogBusy, onClick: refresh }, catalogBusy || summary.status === 'loading' ? t('pages.free.probing') : t('pages.free.refresh')),
            h(Button, { disabled: busy || catalogBusy, onClick: reprobe }, t('pages.free.reprobe')))))),
    h(SponsorPage),
    h(Section, { title: t('pages.free.models'), hint: t('pages.free.modelsHint') }, h(Roster, { summary: data, t, onBench: bench, benches, auth: eacAuth, eacLogin, only: 'free', onApply: apply, busy })),
    h(Section, { title: t('pages.free.dashboard'), hint: t('pages.free.dashboardHint') },
      stats.status === 'ready' && stats.data !== undefined ? h(Dashboard, { stats: stats.data, summary: data, t })
        : h('p', { className: 'ofm_note' }, t('common.loading'))),
    h(Section, { title: t('pages.free.forward'), hint: t('pages.free.forwardHint') }, h(Forward, { settings: data.settings, t, onApply: apply, busy })),
    h(Section, { title: t('pages.free.egress'), hint: t('pages.free.egressHint') }, h(Egress, { settings: data.settings, t, onApply: apply, busy })),
    h(Section, { title: t('pages.free.preferences'), hint: t('pages.free.preferencesHint') }, h(Preferences, { summary: data, t, onApply: apply, busy })),
    h(Section, { title: t('pages.free.news'), hint: t('pages.free.newsHint') }, h(NewsPanel, { t })))
}

export function EacPage(props) {
  const { t, data, summary, eacAuth, setEacAuth, eacLogin, busy, catalogBusy, apply, bench, benches, refresh, reprobe } = props
  const { pool, poolError } = usePool()
  const reading = pool === undefined || pool === null ? null : poolReading(pool)
  const levelText = reading === null ? '' : reading.level === 'over' ? t('pool.levelOver') : reading.level === 'busy' ? t('pool.levelBusy') : t('pool.levelOk')
  const eacCount = data.catalog.filter(m => m.channel === 'eac').length
  const reasonText = pool === null
    ? (({ 'no-lane': t('pool.reasonNoLane'), 'gateway-status': t('pool.reasonGateway'), malformed: t('pool.reasonMalformed'), unreachable: t('pool.reasonUnreachable') })[poolError]
      ?? (poolError !== '' ? poolError : t('pool.reasonUnknown')))
    : ''
  return h('div', { className: 'ofm_page' },
    h(SponsorPage),
    h('header', { className: 'ofm_hero ofm_glass' },
      h('div', { className: 'ofm_pagehead' },
        h('div', { className: 'ofm_pagetitle' },
          h('h2', null, t('pages.eac.title')),
          h('p', { className: 'ofm_pagesub' }, t('pages.eac.sub'))),
        h('div', { className: 'ofm_pills' },
          h(Pill, { strong: true, tone: eacAuth?.authorized === true ? 'ok' : 'warn' },
            eacAuth?.authorized === true ? t('pages.eac.pillOk') : t('pages.eac.pillLocked')),
          h(Pill, null, `${t('pages.free.models')} ${eacCount}`),
          h(Pill, null, `${t('pref.egress')} ${data.egress?.country ?? data.egress?.ip ?? '—'}`))),
      h('div', { className: 'ofm_tankrow' },
        h(Tank, { pct: reading?.pct ?? null, level: reading?.level ?? 'ok', size: 'xl', label: `${t('pages.eac.tankLabel')} ${reading?.rawPct ?? '—'}%` }),
        h('div', { className: 'ofm_tankside' },
          h('div', { className: 'ofm_pooltop' },
            reading === null
              ? h('span', { className: 'ofm_poolbadge' }, h('span', { className: 'ofm_pooldot' }),
                pool === undefined ? t('common.loading') : t('pool.unavailable', { reason: reasonText }))
              : h('span', { className: `ofm_poolbadge ${reading.level}` },
                h('span', { className: 'ofm_pooldot' }),
                `${levelText} · ${t('pool.live')} ${pool.inflight}`),
            eacAuth?.available === true && eacAuth?.authorized !== true
              ? h(Button, { kind: 'primary', disabled: eacLogin.busy || eacLogin.pending !== null, onClick: eacLogin.login },
                eacLogin.busy ? t('pages.eac.starting') : t('pages.eac.login'))
              : null,
            h(StarButton, { t })),
          reading === null ? null : h(Fragment, null,
            h('div', { className: 'ofm_poolstats' },
              h('div', { className: `ofm_stat${reading.level === 'over' ? ' hot' : ''}` },
                h('b', null, String(pool.inflight)), h('span', null, t('pool.live'))),
              h('div', { className: 'ofm_stat' },
                h('b', null, reading.active === null ? '—' : String(reading.active)), h('span', null, t('pool.active'))),
              h('div', { className: 'ofm_stat' },
                h('b', null, reading.capacityKnown ? String(pool.pool) : '—'), h('span', null, t('pool.capacity')))),
            h('div', { className: 'ofm_poolmeta' },
              h('span', { className: 'ofm_note' }, `${t('pool.reach')} ${reading.rawPct ?? '—'}%`),
              h('span', { className: 'ofm_note' }, capacityText(pool, t)))),
          h('div', { className: 'ofm_row' },
            h(Button, { disabled: busy || catalogBusy, onClick: refresh }, catalogBusy || summary.status === 'loading' ? t('pages.free.probing') : t('pages.free.refresh')),
            h(Button, { disabled: busy || catalogBusy, onClick: reprobe }, t('pages.free.reprobe')))))),
    h(Section, { title: t('pages.eac.section'), hint: t('pages.eac.sectionHint') }, h(EacAuth, { t, auth: eacAuth, eacLogin })),
    h(Section, { title: t('pages.free.models'), hint: t('pages.free.modelsHint') }, h(Roster, { summary: data, t, onBench: bench, benches, auth: eacAuth, eacLogin, only: 'eac', onApply: apply, busy })),
    h(Section, { title: t('pages.free.news'), hint: t('pages.free.newsHint') }, h(NewsPanel, { t })))
}