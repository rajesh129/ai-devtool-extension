import type { SourceContext } from '../../types'

interface Props {
  context: SourceContext
}

export function SourceViewer({ context }: Props) {
  const fileName = context.originalFile ?? context.fileName
  const shortName = fileName.split('/').pop() ?? fileName

  return (
    <div style={{
      marginTop: '8px',
      borderRadius: 'var(--radius-md)',
      border: '1px solid var(--border)',
      overflow: 'hidden',
    }}>
      {/* File header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '5px 10px',
        background: 'var(--bg-raised)',
        borderBottom: '1px solid var(--border)',
      }}>
        <span style={{
          fontFamily: 'var(--font-ui)',
          fontSize: '10px',
          color: 'var(--text-secondary)',
          flex: 1,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}>
          {shortName}
        </span>
        <span style={{
          fontFamily: 'var(--font-ui)',
          fontSize: '10px',
          color: 'var(--text-muted)',
        }}>
          line {context.errorLine}
        </span>
        {context.isMinified && (
          <span style={{
            padding: '1px 5px',
            borderRadius: '3px',
            background: 'var(--amber-bg)',
            border: '1px solid var(--amber-border)',
            color: 'var(--amber-text)',
            fontSize: '9px',
            fontFamily: 'var(--font-ui)',
          }}>
            source mapped
          </span>
        )}
      </div>

      {/* Code lines */}
      <div style={{
        overflowX: 'auto',
        background: 'var(--bg-base)',
      }}>
        {context.lines.map((line, i) => {
          const lineNum     = context.startLine + i
          const isErrorLine = lineNum === context.errorLine

          return (
            <div
              key={lineNum}
              style={{
                display: 'flex',
                background: isErrorLine ? 'rgba(227,75,74,0.12)' : 'transparent',
                borderLeft: isErrorLine
                  ? '2px solid var(--red-text)'
                  : '2px solid transparent',
              }}
            >
              {/* Line number */}
              <span style={{
                minWidth: '36px',
                padding: '0 8px',
                textAlign: 'right',
                fontFamily: 'var(--font-ui)',
                fontSize: '10px',
                color: isErrorLine ? 'var(--red-text)' : 'var(--text-muted)',
                userSelect: 'none',
                flexShrink: 0,
              }}>
                {lineNum}
              </span>

              {/* Code */}
              <span style={{
                padding: '0 8px',
                fontFamily: 'var(--font-ui)',
                fontSize: '11px',
                color: isErrorLine ? 'var(--red-text)' : 'var(--text-secondary)',
                whiteSpace: 'pre',
                lineHeight: '18px',
              }}>
                {line || ' '}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}