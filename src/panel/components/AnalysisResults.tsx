import type { AnalysisResult } from '../../types'
import { MetricCard } from './MetricCard'

interface Props { result: AnalysisResult }

export function AnalysisResults({ result }: Props) {
  return (
    <div style={{ marginTop: '8px' }}>
      <Section label="Code Quality" metrics={result.codeQuality} />
      <Section label="Vulnerability Checks" metrics={result.vulnerabilities} />
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px', fontFamily: 'var(--font-ui)' }}>
        Analysed {new Date(result.analyzedAt).toLocaleTimeString()}
      </div>
    </div>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Section({ label, metrics }: { label: string; metrics: any[] }) {
  const critical = metrics.filter(m => m.status === 'critical').length
  const warning  = metrics.filter(m => m.status === 'warning').length

  return (
    <div style={{ 
      marginBottom: '12px'}}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        marginBottom: '6px',
        paddingBottom: '4px',
        borderBottom: '1px solid var(--border)',
      }}>
        <span style={{
          fontFamily: 'var(--font-ui)',
          fontSize: '10px',
          fontWeight: 600,
          color: 'var(--text-primary)',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          flex: 1,
        }}>
          {label}
        </span>
        {critical > 0 && (
          <span style={{
            padding: '1px 5px', borderRadius: '3px',
            background: 'var(--red-bg)', border: '1px solid var(--red-border)',
            color: 'var(--red-text)', fontSize: '10px', fontFamily: 'var(--font-ui)',
          }}>
            {critical} critical
          </span>
        )}
        {warning > 0 && (
          <span style={{
            padding: '1px 5px', borderRadius: '3px',
            background: 'var(--amber-bg)', border: '1px solid var(--amber-border)',
            color: 'var(--amber-text)', fontSize: '10px', fontFamily: 'var(--font-ui)',
          }}>
            {warning} warnings
          </span>
        )}
      </div>
      {metrics.map(m => <MetricCard key={m.name} metric={m} />)}
    </div>
  )
}