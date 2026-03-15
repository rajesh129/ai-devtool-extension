import type { MetricResult } from '../../types'

interface Props { metric: MetricResult }

const STATUS_COLORS = {
  good:     { bg: 'var(--green-bg)',  border: 'var(--green-border)',  text: 'var(--green-text)'  },
  warning:  { bg: 'var(--amber-bg)',  border: 'var(--amber-border)',  text: 'var(--amber-text)'  },
  critical: { bg: 'var(--red-bg)',    border: 'var(--red-border)',    text: 'var(--red-text)'    },
}

export function MetricCard({ metric }: Props) {
  const colors = STATUS_COLORS[metric.status]

  return (
    <div style={{
      padding: '8px 10px',
      borderRadius: 'var(--radius-md)',
      background: colors.bg,
      border: `1px solid ${colors.border}`,
      marginBottom: '4px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
        <span style={{
          fontFamily: 'var(--font-ui)',
          fontSize: '10px',
          fontWeight: 600,
          color: colors.text,
          flex: 1,
        }}>
          {metric.name}
        </span>
        {/* Score bar */}
        <div style={{
          width: '60px',
          height: '4px',
          background: 'var(--border)',
          borderRadius: '2px',
          overflow: 'hidden',
        }}>
          <div style={{
            width: `${metric.score * 10}%`,
            height: '100%',
            background: colors.text,
            borderRadius: '2px',
            transition: 'width 0.6s ease',
          }}/>
        </div>
        <span style={{
          fontFamily: 'var(--font-ui)',
          fontSize: '10px',
          color: colors.text,
          minWidth: '24px',
          textAlign: 'right',
        }}>
          {metric.score}/10
        </span>
      </div>
      <div style={{ fontSize: '11px', color: colors.text, marginBottom: '2px', fontWeight: 500 }}>
        {metric.summary}
      </div>
      <div style={{ fontSize: '10px', color: colors.text, opacity: 0.8, lineHeight: 1.5 }}>
        {metric.details}
      </div>
    </div>
  )
}