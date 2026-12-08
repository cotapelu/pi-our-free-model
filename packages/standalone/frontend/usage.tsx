import { useEffect, useRef, useState } from 'react'
import { Activity, ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, CircleAlert, Layers3, RefreshCw, Search, RotateCcw, X } from 'lucide-react'
import { Badge, Button, Card, Input } from './components/ui'
import { useCountUp } from './motion/hooks'
import { usageDays, usageModels } from './usage-data.mjs'
import { useTranslation } from 'react-i18next'
import type { Host, Stats, UsageModel } from './types'
import './usage.css'

const number = (value: number) => new Intl.NumberFormat('vi-VN').format(value)
const compact = (value: number) => value >= 1e6 ? `${Number((value / 1e6).toFixed(1))}M`
  : value >= 1e3 ? `${Number((value / 1e3).toFixed(1))}K` : number(value)
const measured = (value?: number | null) => value != null && Number.isFinite(value) ? number(value) : t('common.unknown')

function MetricValue({ value, format, t }: { value: number; format(value: number): string; t: (key: string) => string }) {
  const animated = useCountUp(value)
  return <>{format(Math.round(animated))}</>
}

function MetricCard({ name, value, detail, icon, t, format }: { name: string; value: number; detail: string; icon: React.ReactNode; t: (key: string) => string; format(value: number): string }) {
  return (
    <Card className="metric-card">
      <div className="metric-icon">{icon}</div>
      <div className="metric-name">{t(`usage.metrics.${name}`)}</div>
      <div className="metric-value"><MetricValue value={value} format={format} t={t} /></div>
      <div className="metric-detail">{t(`usage.metrics.${name}Detail`)}</div>
    </Card>
  )
}

export function Usage({ stats, host, active }: { stats: Stats; host: Host; active: boolean }) {
  const { t } = useTranslation()
  const [period, setPeriod] = useState(14)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('calls')
  const [page, setPage] = useState(1)
  const [refreshing, setRefreshing] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const generation = useRef(0)
  const refreshingRef = useRef(false)
  const activeRef = useRef(active)
  activeRef.current = active
  useEffect(() => {
    if (!active) {
      generation.current++
      refreshingRef.current = false
      setRefreshing(false); setMessage(''); setError('')
    }
    return () => { generation.current++ }
  }, [active])
  const days: { day: string; total: number }[] = usageDays(stats.days, period)
  const windowTotal = days.reduce((sum, day) => sum + day.total, 0)
  const max = Math.max(1, ...days.map(day => day.total))
  const models: { total: number; pages: number; page: number; rows: UsageModel[] } = usageModels(stats.models, { search, sort, page })
  useEffect(() => { if (page !== models.page) setPage(models.page) }, [page, models.page])
  const hasHistory = stats.requests > 0 || stats.turns > 0 || stats.models.length > 0 || stats.days.length > 0
  const activeRef = { current: active }
  const refresh = async () => {
    if (refreshingRef.current || !activeRef.current) return
    const started = ++generation.current
    const isCurrent = () => started === generation.current && activeRef.current
    refreshingRef.current = true
    setRefreshing(true); setMessage(''); setError('')
    try {
      await host.refresh()
      if (isCurrent()) setMessage(t('usage.statsUpdated'))
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? reason.name === 'TimeoutError' ? t('usage.refreshTimeout') :
        reason instanceof TypeError && /fetch/i.test(reason.message) ? t('usage.connectFailed') :
        reason.message : t('usage.refreshFailed'))
    } finally {
      if (isCurrent()) { refreshingRef.current = false; setRefreshing(false) }
    }
  }
  if (!active) return null
  return (
    <div className="usage-browser" data-testid="usage-ready">
      <header className="dashboard-heading">
        <div>
          <div className="heading-eyebrow">WORKSPACE / USAGE</div>
          <h1>{t('usage.title')}</h1>
          <p>{t('usage.subtitle')}</p>
        </div>
        <Button variant="outline" disabled={refreshing} onClick={() => { void refresh() }}>
          <RefreshCw size={15} className={refreshing ? 'spinning' : ''} />
          {refreshing ? t('usage.refreshing') : t('usage.refresh')}
        </Button>
      </header>
      <div className="metrics-grid">
        {[
          { name: 'turns', value: stats.turns, icon: <Layers3 size={24} />, format: number },
          { name: 'requests', value: stats.requests, icon: <Activity size={24} />, format: number },
          { name: 'input', value: stats.grand.input, icon: <ArrowDownToLine size={24} />, format: number },
          { name: 'output', value: stats.grand.output, icon: <ArrowUpFromLine size={24} />, format: number },
          { name: 'failedTurns', value: stats.failedTurns, icon: <CircleAlert size={24} />, format: number },
          { name: 'recoveredTurns', value: stats.recoveredTurns, icon: <RotateCcw size={24} />, format: number },
        ].map(m => (
          <MetricCard key={m.name} name={m.name} value={m.value} detail={t(`usage.metrics.${m.name}Detail`)} icon={m.icon} t={t} format={m.format} />
        ))}
      </div>
      <div className="usage-period">
        <div className="period-selector">
          <span>{t('usage.period')}</span>
          <select value={period} onChange={e => { setPeriod(Number(e.target.value)) }}>
            <option value={7}>{t('usage.lastWeek')}</option>
            <option value={14}>{t('usage.last14Days')}</option>
            <option value={30}>{t('usage.lastMonth')}</option>
            <option value={90}>{t('usage.lastQuarter')}</option>
          </select>
        </div>
        <div className="period-summary">
          <span>{t('usage.windowTotal', { total: number(stats.days.slice(-period).reduce((sum, day) => sum + day.total, 0)) })}</span>
          <span>{t('usage.dailyAvg', { avg: Math.round(stats.days.slice(-period).reduce((sum, day) => sum + day.total, 0) / period) })}</span>
        </div>
      </div>
      <div className="usage-chart">
        <div className="chart-title">{t('usage.dailyTrend')}</div>
        <div className="chart-bars" role="img" aria-label={t('usage.dailyTrend')}>
          {stats.days.slice(-period).map((day, index) => (
            <div key={day.day} className="chart-bar" style={{ height: `${day.total / Math.max(1, Math.max(...stats.days.slice(-period).map(d => d.total))) * 100}%` }} title={`${day.day}: ${number(day.total)}`}>
              <span className="bar-label">{day.day.slice(5)}</span>
              <span className="bar-value">{compact(day.total)}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="usage-table">
        <header className="table-header">
          <div className="table-title"><h2>{t('usage.byModel')}</h2></div>
          <div className="table-controls">
            <Input placeholder={t('usage.searchPlaceholder')} value={search} onChange={e => setSearch(e.target.value)} className="search-input" />
            <select value={sort} onChange={e => setSort(e.target.value)}>
              <option value="calls">{t('usage.sort.calls')}</option>
              <option value="input">{t('usage.sort.input')}</option>
              <option value="output">{t('usage.sort.output')}</option>
              <option value="total">{t('usage.sort.total')}</option>
              <option value="errors">{t('usage.sort.errors')}</option>
            </select>
          </div>
        </header>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th onClick={() => setSort(sort === 'model' ? 'model_desc' : 'model')}>{t('usage.columns.model')} <RotateCcw size={14} /></th>
                <th onClick={() => setSort(sort === 'calls' ? 'calls_desc' : 'calls')}>{t('usage.columns.calls')} <RotateCcw size={14} /></th>
                <th onClick={() => setSort(sort === 'input' ? 'input_desc' : 'input')}>{t('usage.columns.input')} <RotateCcw size={14} /></th>
                <th onClick={() => setSort(sort === 'output' ? 'output_desc' : 'output')}>{t('usage.columns.output')} <RotateCcw size={14} /></th>
                <th onClick={() => setSort(sort === 'total' ? 'total_desc' : 'total')}>{t('usage.columns.total')} <RotateCcw size={14} /></th>
                <th onClick={() => setSort(sort === 'errors' ? 'errors_desc' : 'errors')}>{t('usage.columns.errors')} <RotateCcw size={14} /></th>
                <th onClick={() => setSort(sort === 'recovered' ? 'recovered_desc' : 'recovered')}>{t('usage.columns.recovered')} <RotateCcw size={14} /></th>
                <th onClick={() => setSort(sort === 'lastUsed' ? 'lastUsed_desc' : 'lastUsed')}>{t('usage.columns.lastUsed')} <RotateCcw size={14} /></th>
              </tr>
            </thead>
            <tbody>
              {models.rows.map(row => (
                <tr key={row.model}>
                  <td className="model-name">{row.model}</td>
                  <td>{number(row.calls)}</td>
                  <td>{number(row.input)}</td>
                  <td>{number(row.output)}</td>
                  <td>{number(row.total)}</td>
                  <td className={row.errors > 0 ? 'errors' : ''}>{number(row.errors)}</td>
                  <td className={row.recovered > 0 ? 'recovered' : ''}>{number(row.recovered)}</td>
                  <td>{row.lastUsed ? new Date(row.lastUsed).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="table-footer">
          <div className="pagination">
            <Button variant="ghost" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={models.page === 1}><ChevronLeft size={14} /></Button>
            <span>{t('usage.page', { current: models.page, total: models.pages })}</span>
            <Button variant="ghost" size="sm" onClick={() => setPage(p => Math.min(models.pages, p + 1))} disabled={models.page === models.pages}><ChevronRight size={14} /></Button>
          </div>
          <span className="table-summary">{t('usage.showing', { start: (models.page - 1) * models.rows[0]?.total + 1, end: Math.min(models.page * 10, models.total), total: models.total })}</span>
        </footer>
      </div>
    </div>
  )
}