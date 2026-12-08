import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, CircleAlert, Eye, Layers3, Pencil, Plus, RefreshCw, Route, Save, Search, Trash2, X } from 'lucide-react'
import { Badge, Button, Input, Switch } from './components/ui'
import { WorkbenchDialog } from './components/workbench-dialog'
import { failureMessage, management, useManagementResource } from './management'
import { useTranslation } from 'react-i18next'
import type { Host } from './types'
import './routing.css'

type Strategy = 'fallback' | 'round-robin' | 'smart' | 'usage' | 'pace'
interface Combo { id: string; name: string; models: string[]; strategy: Strategy; stickyLimit: number; enabled: boolean }
interface RoutingModel { id: string; name: string; channel: string }
interface RoutingData { combos: Combo[]; models: RoutingModel[]; strategies: string[] }
interface Preview {
  capacity: { contextWindow?: number | null; maxOutput?: number | null; vision?: boolean | null; reasoning?: boolean | null } | null
  order: { id: string; name: string; reason?: string }[]
}

const strategies: Record<Strategy, { name: string; detail: string }> = {
  fallback: { name: 'routing.strategies.fallback', detail: 'routing.strategies.fallbackDetail' },
  'round-robin': { name: 'routing.strategies.roundRobin', detail: 'routing.strategies.roundRobinDetail' },
  smart: { name: 'routing.strategies.smart', detail: 'routing.strategies.smartDetail' },
  usage: { name: 'routing.strategies.usage', detail: 'routing.strategies.usageDetail' },
  pace: { name: 'routing.strategies.pace', detail: 'routing.strategies.paceDetail' },
}

const strategyName = (value: string, t: (key: string) => string) => t(strategies[value as Strategy]?.name ?? value)
const capacityNumber = (value?: number | null, t: (key: string) => string) => typeof value === 'number' && Number.isFinite(value) && value > 0
  ? value.toLocaleString('vi-VN') : t('common.unknown')
const capability = (value?: boolean | null, t: (key: string) => string) => value === true ? t('common.yes') : value === false ? t('common.no') : t('common.unknown')

function createsCycle(id: string, current: string | undefined, combos: Combo[]): boolean {
  if (!current) return false
  const byId = new Map(combos.map(combo => [combo.id, combo]))
  const visited = new Set<string>()
  const visit = (candidate: string): boolean => {
    if (candidate === current) return true
    if (visited.has(candidate)) return false
    visited.add(candidate)
    return byId.get(candidate)?.models.some(visit) ?? false
  }
  return visit(id)
}

function RoutingEditor({ combo, data, onClose, onSaved, t }: {
  combo?: Combo; data: RoutingData; onClose(): void; onSaved(): Promise<void>
  t: (key: string, options?: any) => string
}) {
  const [name, setName] = useState(combo?.name ?? '')
  const [models, setModels] = useState<string[]>(combo?.models ?? [])
  const [strategy, setStrategy] = useState(combo?.strategy ?? (data.strategies.includes('fallback') ? 'fallback' : data.strategies[0] ?? 'fallback'))
  const [stickyLimit, setStickyLimit] = useState(String(combo?.stickyLimit ?? 1))
  const [enabled, setEnabled] = useState(combo?.enabled ?? true)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const [saving, setSaving] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  const [previewError, setPreviewError] = useState('')
  const live = useRef(true)
  const saveLock = useRef(false)
  const previewRequest = useRef<AbortController | undefined>(undefined)
  const choices = useMemo(() => {
    const rows = new Map(data.models.map(model => [model.id, model]))
    for (const group of data.combos) rows.set(group.id, { id: group.id, name: group.name, channel: 'combo' })
    return [...rows.values()]
  }, [data])
  const byId = useMemo(() => new Map(choices.map(model => [model.id, model])), [choices])
  const groupIds = useMemo(() => new Set(data.combos.map(group => group.id)), [data.combos])
  const allowedStrategies = [...new Set(data.strategies)]
  const invalidModels = models.filter(id => !byId.has(id) || createsCycle(id, combo?.id, data.combos))
  const available = choices.filter(model => !models.includes(model.id)
    && (kind === 'all' || (kind === 'groups' ? groupIds.has(model.id) : !groupIds.has(model.id)))
    && `${model.id} ${model.name} ${model.channel}`.toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    live.current = true
    return () => { live.current = false; previewRequest.current?.abort() }
  }, [])
  useEffect(() => {
    previewRequest.current?.abort()
    setPreview(undefined); setPreviewError(''); setPreviewing(false)
  }, [models, strategy])
  const validate = () => {
    if (!name.trim() || name.length > 120 || /[\0\r\n]/.test(name)) { setError(t('routing.validation.name')); return false }
    if (!Number.isSafeInteger(Number(stickyLimit)) || Number(stickyLimit) < 1 || Number(stickyLimit) > 100) { setError(t('routing.validation.stickyLimit')); return false }
    if (invalidModels.length) { setError(t('routing.validation.invalidModels')); return false }
    if (!allowedStrategies.includes(strategy)) { setError(t('routing.validation.invalidStrategy')); return false }
    return true
  }

  const requestPreview = async () => {
    if (!live.current) return
    previewRequest.current?.abort()
    const controller = new AbortController()
    previewRequest.current = controller
    setPreviewing(true); setPreviewError('')
    try {
      const response = await management<Preview>('/routing/preview', { method: 'POST', body: { models, strategy, stickyLimit: Number(stickyLimit) }, signal: controller.signal })
      if (!live.current || controller.signal.aborted) return
      setPreview(response); setPreviewError('')
    } catch (reason) {
      if (!live.current || controller.signal.aborted) return
      setPreviewError(reason instanceof Error ? reason.message : t('routing.previewFailed'))
    } finally {
      if (live.current) setPreviewing(false)
    }
  }

  useEffect(() => {
    if (!previewing) requestPreview()
  }, [models, strategy, stickyLimit])

  const save = async () => {
    if (saveLock.current) return
    if (!validate()) return
    saveLock.current = true
    setSaving(true)
    try {
      const patch = { name, models, strategy, stickyLimit: Number(stickyLimit), enabled }
      const response = combo
        ? await management<Combo>('/routing/combos', { method: 'PUT', body: { id: combo.id, ...patch } })
        : await management<Combo>('/routing/combos', { method: 'POST', body: patch })
      await onSaved()
      if (live.current) onClose()
    } catch (reason) {
      if (!live.current) return
      setError(failureMessage(reason))
    } finally {
      if (live.current) { saveLock.current = false; setSaving(false) }
    }
  }

  return (
    <WorkbenchDialog title={combo ? t('routing.editTitle') : t('routing.createTitle')} onClose={onClose} busy={saving}>
      <div className="routing-editor">
        <label>{t('routing.name')}<Input autoFocus required maxLength={120} value={name} disabled={saving} onChange={event => setName(event.target.value)} /></label>
        <label>{t('routing.strategy')}<select aria-label={t('routing.strategy')} value={strategy} disabled={saving} onChange={event => { previewRequest.current?.abort(); setPreview(undefined); setStrategy(event.target.value) }}>
          {!allowedStrategies.includes(strategy) && <option value={strategy} disabled>{t(strategyName(strategy, t))}（{t('routing.unavailable')})</option>}
          {allowedStrategies.map(strat => <option key={strat} value={strat}>{t(strategies[strat as Strategy].name)}</option>)}
        </select></label>
        <label>{t('routing.stickyLimit')}<Input type="number" inputMode="numeric" min={1} max={100} step={1} required value={stickyLimit} disabled={saving} onChange={event => setStickyLimit(event.target.value)} /></label>
        <div className="routing-preview">
          <div className="preview-header"><span>{t('routing.preview')}</span>
            {previewing && <RefreshCw size={14} className="spinning" />}
          </div>
          {previewError && <div className="preview-error">{previewError}</div>}
          {preview && (
            <div className="preview-content">
              <div className="preview-caps">
                <span>{t('routing.capacity.context')}: {capacityNumber(preview.capacity?.contextWindow, t)}</span>
                <span>{t('routing.capacity.output')}: {capacityNumber(preview.capacity?.maxOutput, t)}</span>
                <span>{t('routing.capacity.vision')}: {capability(preview.capacity?.vision, t)}</span>
                <span>{t('routing.capacity.reasoning')}: {capability(preview.capacity?.reasoning, t)}</span>
              </div>
              <div className="preview-order">
                {preview.order.map((step, idx) => (
                  <div key={step.id} className="preview-step">
                    <span className="step-index">{idx + 1}</span>
                    <span className="step-model">{step.name}</span>
                    {step.reason && <span className="step-reason">{step.reason}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="routing-model-selector">
          <label>{t('routing.models')}<Input placeholder={t('routing.searchPlaceholder')} value={query} onChange={event => setQuery(event.target.value)} /><select value={kind} onChange={event => setKind(event.target.value)}><option value="all">{t('routing.all')}</option><option value="groups">{t('routing.groups')}</option><option value="models">{t('routing.modelsOnly')}</option></select></label>
          <div className="model-grid">
            {available.map(model => (
              <div key={model.id} className={`model-tile ${groupIds.has(model.id) ? 'group' : ''}`} onClick={() => setModels(previous => previous.includes(model.id) ? previous.filter(id => id !== model.id) : [...previous, model.id])}>
                <div className="model-info"><span className="model-id">{model.id}</span><span className="model-name">{model.name}</span><span className="model-channel">{t(channelName(model.channel))}</span></div>
                <div className="model-check">{models.includes(model.id) ? <Check size={14} /> : <X size={14} />}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="routing-selected">
          <label>{t('routing.selected', { count: models.length })}</label>
          <div className="selected-list">
            {models.map((id, idx) => {
              const model = byId.get(id)
              return <div key={id} className="selected-item">
                <span className="selected-index">{idx + 1}</span>
                <span className="selected-model">{model?.name ?? id}</span>
                <span className="selected-channel">{model ? t(channelName(model.channel)) : ''}</span>
                <button type="button" className="remove-btn" onClick={() => setModels(previous => previous.filter(m => m !== id))}><X size={12} /></button>
              </div>
            })}
          </div>
        </div>
        {error && <div className="editor-error">{error}</div>}
        <div className="editor-actions">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button onClick={save} disabled={saving}>{saving ? t('common.saving') : combo ? t('common.save') : t('common.create')}</Button>
        </div>
      </div>
    </WorkbenchDialog>
  )
}

function channelName(model: RoutingModel): string {
  return model.channel === 'combo' ? '组合' : model.channel
}

export function Routing({ active, host }: { active: boolean; host: Host }) {
  const { t } = useTranslation()
  const { data, refresh, busy } = useManagementResource<RoutingData>('/routing', { active, initial: { combos: [], models: [], strategies: [] } })
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Combo | undefined>(undefined)
  const [message, setMessage] = useState('')

  const sync = async () => {
    await refresh()
    if (!activeRef.current) return
    setMessage(t('routing.synced'))
    setTimeout(() => { if (activeRef.current) setMessage('') }, 2000)
  }

  if (!active) return null
  const activeRef = { current: active }
  return <div className="routing-page">
    <header className="page-header"><h1><Route size={22} /> {t('routing.title')}</h1>
      <div className="page-header-actions">
        <Button variant="secondary" onClick={sync} disabled={busy}><RefreshCw size={16} className={busy ? 'spinning' : ''} />{t('routing.refresh')}</Button>
        <Button onClick={() => setCreating(true)} disabled={busy}><Plus size={16} />{t('routing.createGroup')}</Button>
      </div></header>
    {message && <div className="notice notice-enter" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    <div className="routing-grid">
      <div className="routing-list">
        {data.combos.length === 0 ? <div className="empty-state">{t('routing.noGroups')}</div> : (
          <ul className="combo-list">{data.combos.map(combo => <li key={combo.id} className={`combo-item ${!combo.enabled ? 'disabled' : ''}`}>
            <div className="combo-info"><span className="combo-name">{combo.name}</span>
              <span className="combo-meta">{combo.models.length} {t('routing.models')} · {t(`routing.strategies.${combo.strategy}`)} · {combo.stickyLimit} {t('routing.stickyLimit')}</span>
            </div>
            <div className="combo-actions">
              <Button variant="ghost" size="sm" onClick={() => { setEditing(combo); setCreating(false) }}><Pencil size={14} />{t('common.edit')}</Button>
              <Button variant="ghost" size="sm" onClick={async () => { try { await management('/routing/combos', { method: 'DELETE', body: { id: combo.id } }); await refresh() } catch (e) { alert(t('routing.deleteFailed', { error: e instanceof Error ? e.message : String(e) })) } }}><Trash2 size={14} />{t('common.delete')}</Button>
            </div>
          </li>))}</ul>
        )}
      </div>
      <div className="routing-detail">
        {editing && <RoutingEditor combo={editing} data={data} onClose={() => setEditing(undefined)} onSaved={sync} t={t} />}
        {creating && <RoutingEditor data={data} onClose={() => setCreating(false)} onSaved={sync} t={t} />}
        {(!editing && !creating) && <div className="detail-empty">{t('routing.selectGroup')}</div>}
      </div>
    </div>
  </div>
}

const activeRef = { current: true }