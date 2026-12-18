import { useId } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { messages, number } from './i18n'
import { TableScroll } from './lib'
import type { Coverage } from './types'

export default function TrendChart({ trend }: { trend: Coverage['trend'] }) {
  const evaluatedFill = useId()
  const detectedFill = useId()
  return (
    <>
      <div className="chart" aria-hidden="true">
        <ResponsiveContainer width="100%" height={230}>
          <AreaChart
            accessibilityLayer={false}
            data={trend.map((t, i) => ({ ...t, label: `#${number(i + 1)}` }))}
          >
            <defs>
              <linearGradient id={evaluatedFill} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--frost)" stopOpacity={0.17} />
                <stop offset="100%" stopColor="var(--frost)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id={detectedFill} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--detection)" stopOpacity={0.26} />
                <stop offset="100%" stopColor="var(--detection)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--glass-line)" strokeDasharray="2 5" />
            <XAxis
              dataKey="label"
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={30}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: 'var(--frost)', strokeOpacity: 0.58, strokeDasharray: '3 4' }}
              contentStyle={{
                background: 'linear-gradient(150deg, var(--steel), var(--graphite))',
                border: '1px solid var(--glass-rim)',
                padding: '10px 13px',
              }}
              labelStyle={{ color: 'var(--silver)' }}
              itemStyle={{ color: 'var(--silver)' }}
            />
            <Area
              isAnimationActive={false}
              type="monotone"
              name={messages.trend.evaluated}
              dataKey="evaluated"
              stroke="var(--frost)"
              fill={`url(#${evaluatedFill})`}
              fillOpacity={1}
              strokeWidth={2}
              activeDot={{ r: 4, stroke: 'var(--graphite)', fill: 'var(--frost)' }}
            />
            <Area
              isAnimationActive={false}
              type="monotone"
              name={messages.trend.detected}
              dataKey="detected"
              stroke="var(--detection)"
              fill={`url(#${detectedFill})`}
              fillOpacity={1}
              strokeWidth={2.5}
              activeDot={{ r: 4, stroke: 'var(--graphite)', fill: 'var(--detection)' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <details className="chart-data">
        <summary>{messages.trend.details}</summary>
        <TableScroll label={messages.trend.title}>
          <thead>
            <tr>
              <th scope="col">{messages.trend.run}</th>
              <th scope="col">{messages.trend.detected}</th>
              <th scope="col">{messages.trend.evaluated}</th>
            </tr>
          </thead>
          <tbody>
            {trend.map((item, i) => (
              <tr key={i}>
                <td>{number(i + 1)}</td>
                <td>{number(item.detected)}</td>
                <td>{number(item.evaluated)}</td>
              </tr>
            ))}
          </tbody>
        </TableScroll>
      </details>
    </>
  )
}
