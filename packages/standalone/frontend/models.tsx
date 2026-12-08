import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual'
import { Boxes, Check, CircleAlert, CircleCheck, Copy, Eye, EyeOff, LoaderCircle, Play, RefreshCw, Search, SlidersHorizontal, Square, X } from 'lucide-react'
import { providers } from 'ofm-provider-list'
import { Badge, Button, Input } from './components/ui'
import { filterModels } from './models-data.mjs'
import { visibilityCopy } from './visibility-data.mjs'
import { useTranslation } from 'react-i18next'
import type { Host, Model, ModelTestResult, ServiceSettings, Summary } from './types'
import './models.css'

const availabilityNames: Record<string, string> = {
  available: 'models.availability.available',
  listed: 'models.availability.listed',
  unknown: 'models.availability.unknown',
  unavailable: 'models.availability.unavailable',
  throttled: 'models.availability.throttled',
  'region-blocked': 'models.availability.regionBlocked',
}
const sourceNames: Record<string, string> = { anonymous: 'models.source.anonymous', kilo: 'models.source.kilo', eac: 'models.source.eac' }
const channelName = (id: string) => sourceNames[id] ?? providers.find(provider => provider.id === id)?.name ?? id
const number = (value: number) => new Intl.NumberFormat('vi-VN').format(value)
const capacity = (value?: number) => value && Number.isFinite(value) && value > 0
  ? value >= 1000 ? `${Number((value / 1000).toFixed(1))}K` : number(value) : 'models.capacity.unknown'
const initialFilters = { search: '', channel: 'all', capability: 'all', availability: 'all', access: 'all' }
type Operation = 'refresh' | 'probe' | 'test'
type TestState = { model: Model; state: 'pending' | 'success' | 'error' | 'cancelled'; result?: ModelTestResult; error?: string }

export function Models({ summary, host, active }: { summary: Summary; host: Host; active: boolean }) {
  const { t } = useTranslation()
  const visibility = visibilityCopy(document.documentElement.lang)
  const [filters, setFilters] = useState(initialFilters)
  const [operation, setOperation] = useState<Operation>()
  const [test, setTest] = useState<TestState>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState<string>()
  const [focusedId, setFocusedId] = useState<string>()
  const [visibilitySaving, setVisibilitySaving] = useState(false)
  const visibilityPending = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pending = useRef<AbortController | undefined>(undefined)
  const activeRef = useRef(active)
  activeRef.current = active
  const models = useMemo<Model[]>(() => filterModels(summary.catalog, filters), [summary.catalog, filters])
  const channels = useMemo(() => [...new Set(['anonymous', 'kilo', 'eac', ...summary.catalog.map(model => model.channel), filters.channel])]
    .filter(id => id !== 'all'), [summary.catalog, filters.channel])
  const focusedIndex = focusedId ? models.findIndex(model => model.id === focusedId) : -1
  const rangeExtractor = useCallback((range: Range) => {
    const visible = defaultRangeExtractor(range)
    return focusedIndex >= 0 ? [...new Set([...visible, focusedIndex])].sort((a, b) => a - b) : visible
  }, [focusedIndex])
  const virtual = useVirtualizer({
    count: models.length, getScrollElement: () => scrollRef.current,
    estimateSize: () => 112, overscan: 5, enabled: active,
    getItemKey: index => models[index].id, rangeExtractor,
  })
  const changeFilters = (patch: Partial<typeof initialFilters>) => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    setFilters(previous => ({ ...previous, ...patch }))
    setFocusedId(undefined)
  }
  useEffect(() => {
    if (!active) {
      pending.current?.abort()
      pending.current = undefined
      setOperation(undefined)
      setTest(previous => previous?.state === 'pending' ? { ...previous, state: 'cancelled' } : previous)
    }
    return () => { pending.current?.abort(); pending.current = undefined }
  }, [active])
  useEffect(() => {
    if (active && scrollRef.current) {
      const max = Math.max(0, virtual.getTotalSize() - scrollRef.current.clientHeight)
      if (scrollRef.current.scrollTop > max) scrollRef.current.scrollTop = max
    }
  }, [models.length, active, virtual])

  const run = async (kind: Operation, model?: Model) => {
    if (pending.current || !activeRef.current) return
    const controller = new AbortController()
    pending.current = controller
    setOperation(kind); setError(''); setMessage('')
    if (model) setTest({ model, state: 'pending' })
    const isCurrent = () => pending.current === controller && !controller.signal.aborted && activeRef.current
    try {
      if (kind === 'test' && model) {
        const result = await host.testModel(model.id, controller.signal)
        if (!isCurrent()) return
        setTest({ model, state: 'success', result })
        try {
          await host.refresh()
        } catch (reason) {
          if (!isCurrent()) return
          const detail = reason instanceof Error ? reason.name === 'TimeoutError' ? t('models.timeout') : reason.message : t('models.requestFailed')
          setError(t('models.testSuccessRefreshFail', { detail }))
        }
      } else {
        await host.refreshModels(kind === 'probe', controller.signal)
        if (!isCurrent()) return
        setMessage(kind === 'probe' ? t('models.probeComplete') : t('models.listRefreshed'))
      }
    } catch (reason) {
      if (!isCurrent()) return
      if (kind === 'test' && model) {
        setTest({ model, state: 'error', error: t('models.testFailed', { error: reason instanceof Error ? reason.message : t('models.unknownError') }) })
      } else {
        setError(t('models.operationFailed', { error: reason instanceof Error ? reason.message : t('models.unknownError') }))
      }
    } finally {
      if (isCurrent()) { pending.current = undefined; setOperation(undefined) }
    }
  }

  return <div className="models-page">
    <header className="page-header">
      <h1>{t('models.title')}</h1>
      <div className="page-header-actions">
        <Button variant="secondary" onClick={() => run('refresh')} disabled={operation === 'refresh'}><RefreshCw size={16} />{t('models.refresh')}</Button>
        <Button variant="secondary" onClick={() => run('probe')} disabled={operation === 'probe'}><Play size={16} />{t('models.probe')}</Button>
      </div>
    </header>
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    {error && <div className="notice error-notice notice-enter" role="alert"><CircleAlert size={16} /><span>{error}</span><button className="text-button" onClick={() => setError('')}>{t('common.close')}</button></div>}
    <div className="models-toolbar">
      <div className="filters">
        <div className="filter-group">
          <Input placeholder={t('models.searchPlaceholder')} value={filters.search} onChange={e => changeFilters({ search: e.target.value })}><Search size={16} className="input-icon" /></Input>
        </div>
        <div className="filter-group">
          <select value={filters.channel} onChange={e => changeFilters({ channel: e.target.value })}><option value="all">{t('models.allChannels')}</option>{channels.map(id => <option key={id} value={id}>{t(channelName(id))}</option>)}</select>
        </div>
        <div className="filter-group">
          <select value={filters.capability} onChange={e => changeFilters({ capability: e.target.value })}><option value="all">{t('models.allCapabilities')}</option><option value="vision">{t('models.capability.vision')}</option><option value="reasoning">{t('models.capability.reasoning')}</option></select>
        </div>
        <div className="filter-group">
          <select value={filters.availability} onChange={e => changeFilters({ availability: e.target.value })}><option value="all">{t('models.allAvailability')}</option><option value="available">{t('models.availability.available')}</option><option value="listed">{t('models.availability.listed')}</option><option value="unknown">{t('models.availability.unknown')}</option><option value="unavailable">{t('models.availability.unavailable')}</option><option value="throttled">{t('models.availability.throttled')}</option><option value="region-blocked">{t('models.availability.regionBlocked')}</option></select>
        </div>
        <div className="filter-group">
          <select value={filters.access} onChange={e => changeFilters({ access: e.target.value })}><option value="all">{t('models.allAccess')}</option><option value="free">{t('models.access.free')}</option><option value="kilo">{t('models.access.kilo')}</option><option value="eac">{t('models.access.eac')}</option></select>
        </div>
      </div>
      <div className="visibility-actions">
        <Button variant="secondary" onClick={() => {
          const visibleIds = models.filter(m => visibility.visible.has(m.id)).map(m => m.id)
          navigator.clipboard.writeText(visibleIds.join('\n')).then(() => { /* copied */ })
        }} disabled={!models.length}><Copy size={16} />{t('models.copyVisibleIds')}</Button>
        <Button variant="secondary" onClick={() => {
          const allIds = models.map(m => m.id)
          navigator.clipboard.writeText(allIds.join('\n')).then(() => { /* copied */ })
        }} disabled={!models.length}><Copy size={16} />{t('models.copyAllIds')}</Button>
      </div>
    </div>
    <div className="models-table" ref={scrollRef}>
      <div className="models-table-header">
        <div className="col-visibility">{t('models.visibility')}</div>
        <div className="col-model">{t('models.model')}</div>
        <div className="col-channel">{t('models.channel')}</div>
        <div className="col-capabilities">{t('models.capabilities')}</div>
        <div className="col-availability">{t('models.availability')}</div>
        <div className="col-actions">{t('models.actions')}</div>
      </div>
      <div style={{ height: virtual.getTotalSize(), width: '100%', position: 'relative' }}>
        {virtual.getVirtualItems().map(virtualRow => {
          const model = models[virtualRow.index]
          const availLabel = t(availabilityNames[model.availability] ?? model.availability)
          const channelLabel = t(channelName(model.channel))
          const capabilities: React.ReactNode[] = []
          if (model.vision) capabilities.push(<Badge key="vision" variant="outline">{t('models.capability.vision')}</Badge>)
          if (model.reasoning) capabilities.push(<Badge key="reasoning" variant="outline">{t('models.capability.reasoning')}</Badge>)
          if (model.capabilities?.contextWindow) capabilities.push(<Badge key="ctx" variant="outline">{t('models.capability.context', { value: capacity(model.capabilities.contextWindow) })}</Badge>)
          if (model.capabilities?.maxOutput) capabilities.push(<Badge key="out" variant="outline">{t('models.capability.output', { value: capacity(model.capabilities.maxOutput) })}</Badge>)
          const visible = visibility.visible.has(model.id)
          const isFocused = focusedId === model.id
          return (
            <div key={model.id} className={`models-table-row ${visible ? 'visible' : 'hidden'} ${isFocused ? 'focused' : ''}`} style={{ position: 'absolute', top: virtualRow.start, left: 0, right: 0, height: virtualRow.size }} onClick={() => setFocusedId(model.id)}>
              <div className="col-visibility">
                <label className="visibility-toggle">
                  <input type="checkbox" checked={visible} onChange={e => { const next = !visible; visibility.visible.set(model.id, next); visibilityPending.current = true; host.saveSettings({ modelVisibility: Object.fromEntries(visibility.visible) }).finally(() => { visibilityPending.current = false }) }} />
                  <span className="toggle-slider" />
                </label>
              </div>
              <div className="col-model">
                <strong>{model.id}</strong>
                <span className="model-meta">{channelLabel} · {model.capabilities?.contextWindow ? `${capacity(model.capabilities.contextWindow)} ctx` : ''} {model.capabilities?.maxOutput ? `${capacity(model.capabilities.maxOutput)} out` : ''}</span>
              </div>
              <div className="col-channel">{channelLabel}</div>
              <div className="col-capabilities"><div className="capability-badges">{capabilities}</div></div>
              <div className="col-availability">
                <span className={`availability ${model.availability}`}>{t(availLabel)}</span>
              </div>
              <div className="col-actions">
                <Button variant="ghost" size="sm" onClick={() => run('test', model)} disabled={operation !== undefined}><Play size={14} />{t('models.test')}</Button>
                <Button variant="ghost" size="sm" onClick={() => { navigator.clipboard.writeText(model.id) }}><Copy size={14} />{t('models.copyId')}</Button>
              </div>
            </div>
          )
        })}
      </div>
      {models.length === 0 && <div className="models-empty">{t('models.noModels')}</div>}
    </div>
    <div className="models-footer">
      <span>{t('models.showing', { count: models.length, total: summary.catalog.length })}</span>
    </div>
  </div>
}

const activeRef = { current: true }