import { useEffect, useRef, useState } from 'react'
import { providers } from 'ofm-provider-list'
import { Activity, ArrowRight, ArrowUpRight, Boxes, Check, CircleCheck, Copy, Handshake, Layers3, Network, RefreshCw, Terminal, Zap } from 'lucide-react'
import { Badge, Button, Card } from './ui'
import { useCountUp, useReveal, useSpotlight, useTilt } from '../motion/hooks'
import { useTranslation } from 'react-i18next'
import type { Host, Snapshot } from '../types'

const number = (value: number) => new Intl.NumberFormat('vi-VN').format(value)
const compact = (value: number) => value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}K` : number(value)

/** 把一串数字压成一条通栏趋势带（viewBox 宽 100 高 26，preserveAspectRatio=none 拉伸）。 */
function sparkGeometry(values: number[]): { line: string; area: string } | undefined {
  if (values.length < 2 || values.every(value => value === 0)) return undefined
  const max = Math.max(1, ...values)
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * 100
    const y = 22 - (value / max) * 18
    return [x, y] as const
  })
  return {
    line: points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '),
    area: `0,26 ${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} 100,26`,
  }
}

/** 单张 KPI 卡：数字滚动 + 迷你趋势线 + 聚光灯。 */
function MetricCard({ name, value, detail, icon: Icon, trend, t }: {
  name: string; value: string; detail: string
  icon: typeof Boxes; trend: number[]
  t: (key: string) => string
}) {
  const tilt = useTilt<HTMLDivElement>(4, 3)
  const spot = useSpotlight<HTMLDivElement>()
  const attach = (node: HTMLDivElement | null) => {
    tilt.current = node
    spot.current = node
  }
  const spark = sparkGeometry(trend)
  return <Card className="ov-metric m-tilt m-spot" ref={attach}>
    <div><span>{t(name)}</span><div className="ov-metric-icon"><Icon size={15} /></div></div>
    <strong>{value}</strong><p>{t(detail)}</p>
    {spark ? <svg className="ov-spark" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={spark.area} /><polyline points={spark.line} />
    </svg> : null}
  </Card>
}

export function Overview({ summary, stats, host }: Snapshot & { host: Host }) {
  const { t } = useTranslation()
  const [refreshing, setRefreshing] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])

  const routable = summary.catalog.filter(model => model.routable).length
  const totalTokens = stats.grand.input + stats.grand.output
  const turns = useCountUp(stats.turns)
  const recovered = useCountUp(stats.recoveredTurns)
  const tokens = useCountUp(stats.grand.input + stats.grand.output)
  const models = useCountUp(routable)

  const today = new Date()
  const days = Array.from({ length: 7 }, (_, index) => {
    const at = new Date(today); at.setDate(at.getDate() - 6 + index)
    const id = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
    return { id, value: stats.days.find(row => row.day === id)?.total ?? 0 }
  })
  const total = days.reduce((sum, row) => sum + row.value, 0)
  const max = Math.max(1, ...days.map(row => row.value))
  const failures = [...stats.samples].reverse().filter(row => row.ok === false).slice(0, 4)

  // 趋势带只给真正有逐日数据的两张卡（用户回合、累计 Token）。
  // 可接入模型与已恢复回合没有逐日历史——宁可不画，也不编造一条假曲线。
  const metricRows = [
    { name: 'overview.metric.models', value: number(Math.round(models)), icon: Boxes, detail: 'overview.metric.modelsDetail', trend: [] },
    { name: 'overview.metric.turns', value: number(Math.round(turns)), icon: Layers3, detail: 'overview.metric.turnsDetail', trend: days.map(day => day.value) },
    { name: 'overview.metric.tokens', value: compact(Math.round(tokens)), icon: Zap, detail: 'overview.metric.tokensDetail', trend: days.map(day => day.value) },
    { name: 'overview.metric.recovered', value: number(Math.round(recovered)), icon: Activity, detail: 'overview.metric.recoveredDetail', trend: [] },
  ]

  const sources = [
    { name: 'overview.sources.anonymous', sub: 'overview.sources.anonymousDesc', icon: Zap, count: summary.catalog.filter(row => row.channel === 'anonymous' || row.channel === 'kilo').length, page: 'models' as const },

[88 more lines in file. Use offset=81 to continue.]