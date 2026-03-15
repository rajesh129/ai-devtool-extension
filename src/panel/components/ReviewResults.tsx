import { useState } from 'react'
import type { ReviewResult } from '../../types'

interface Props { result: ReviewResult }

const SEVERITY_COLORS = {
  info:       { bg: 'var(--blue-bg)',   border: 'var(--blue-border)',   text: 'var(--blue-text)'   },
  suggestion: { bg: 'var(--teal-bg, var(--green-bg))', border: 'var(--green-border)', text: 'var(--green-text)' },
  warning:    { bg: 'var(--amber-bg)',  border: 'var(--amber-border)',  text: 'var(--amber-text)'  },
  critical:   { bg: 'var(--red-bg)',    border: 'var(--red-border)',    text: 'var(--red-text)'    },
}

export function ReviewResults({ result }: Props) {
  const [expanded, setExpanded] = useState<number | null>(null)

  return (
    <div style={{ 
        marginTop: '8px',}}>

      {/* Architect summary */}
      <div style={{
        padding: '10px',
        background: 'var(--bg-raised)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border)',
        marginBottom: '10px',
        fontSize: '11px',
        lineHeight: 1.6,
        color: 'var(--text-secondary)',
        fontStyle: 'italic',
      }}>
        {result.summary}
      </div>

      {/* Comments */}
      {result.comments.map((comment, i) => {
        const colors = SEVERITY_COLORS[comment.severity]
        const isOpen = expanded === i

        return (
          <div
            key={i}
            onClick={() => setExpanded(isOpen ? null : i)}
            style={{
              marginBottom: '4px',
              borderRadius: 'var(--radius-md)',
              background: colors.bg,
              border: `1px solid ${colors.border}`,
              overflow: 'hidden',
              cursor: 'pointer',
            }}
          >
            {/* Header row */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 10px',
            }}>
              <span style={{
                fontFamily: 'var(--font-ui)',
                fontSize: '9px',
                fontWeight: 600,
                color: colors.text,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                flexShrink: 0,
              }}>
                {comment.severity}
              </span>
              <span style={{
                padding: '0 5px',
                borderRadius: '3px',
                background: 'rgba(0,0,0,0.15)',
                color: colors.text,
                fontSize: '9px',
                fontFamily: 'var(--font-ui)',
                flexShrink: 0,
              }}>
                {comment.category}
              </span>
              {comment.line && (
                <span style={{ fontSize: '9px', color: colors.text, opacity: 0.7, flexShrink: 0 }}>
                  line {comment.line}
                </span>
              )}
              <span style={{
                fontSize: '11px',
                color: colors.text,
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: isOpen ? 'normal' : 'nowrap',
              }}>
                {comment.comment}
              </span>
              <span style={{ color: colors.text, fontSize: '10px', flexShrink: 0 }}>
                {isOpen ? '▲' : '▼'}
              </span>
            </div>

            {/* Expanded suggestion */}
            {isOpen && comment.suggestion && (
              <div style={{
                borderTop: `1px solid ${colors.border}`,
                padding: '8px 10px',
                background: 'var(--bg-base)',
              }}>
                <div style={{
                  fontSize: '10px',
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--font-ui)',
                  marginBottom: '4px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}>
                  Suggested fix
                </div>
                <pre style={{
                  fontFamily: 'var(--font-ui)',
                  fontSize: '10px',
                  color: 'var(--text-secondary)',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  margin: 0,
                }}>
                  {comment.suggestion}
                </pre>
              </div>
            )}
          </div>
        )
      })}

      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px', fontFamily: 'var(--font-ui)' }}>
        Reviewed {new Date(result.reviewedAt).toLocaleTimeString()}
      </div>
    </div>
  )
}