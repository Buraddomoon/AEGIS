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
  return (
    <>
      <div className="chart" aria-hidden="true">
        <ResponsiveContainer width="100%" height={230}>
          <AreaChart
            accessibilityLayer={false}
            data={trend.map((t, i) => ({ ...t, label: `#${number(i + 1)}` }))}
          >
            <defs>
              <linearGradient id="detected" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--detection)" stopOpacity={0.23} />
                <stop offset="100%" stopColor="var(--detection)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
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
              contentStyle={{
                background: 'var(--graphite)',
                border: '1px solid var(--steel)',
                borderRadius: 8,
              }}
            />
            <Area
              isAnimationActive={false}
              type="monotone"
              name={messages.trend.evaluated}
              dataKey="evaluated"
              stroke="var(--frost)"
              fill="transparent"
            />
            <Area
              isAnimationActive={false}
              type="monotone"
              name={messages.trend.detected}
              dataKey="detected"
              stroke="var(--detection)"
              fill="url(#detected)"
              strokeWidth={2.5}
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
