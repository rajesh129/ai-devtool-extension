import { useState, useEffect } from 'react'
import { FileSearchBox } from './FileSearchBox'
import { AnalysisResults } from './AnalysisResults'
import { ReviewResults } from './ReviewResults'
import type {
  AnalysisResult, ReviewResult, MessageType
} from '../../types'

interface FileItem { url: string }

interface Props {
  sendMessage: (msg: MessageType) => void
  godModeMessages: MessageType[]   // streamed from usePanelPort
}

function displayName(url: string): string {
  try {
    // Strip the origin (http://localhost:5173) to get just the path
    const path    = new URL(url).pathname
    const parts   = path.split('/').filter(Boolean)

    // Show last 2 segments: e.g. "components/ErrorCard.tsx"
    // If only 1 segment exists just show that
    return parts.slice(-2).join('/')
  } catch {
    // Not a valid URL — return as-is
    return url
  }
}

export function GodModePanel({ sendMessage, godModeMessages }: Props) {
  const [files, setFiles]               = useState<FileItem[]>([])
  const [selected, setSelected]         = useState<FileItem | null>(null)
  const [mode, setMode]                 = useState<'idle' | 'loading' | 'done'>('idle')
  const [activeAction, setActiveAction] = useState<'analyse' | 'review' | null>(null)
  const [analysis, setAnalysis]         = useState<AnalysisResult | null>(null)
  const [review, setReview]             = useState<ReviewResult | null>(null)
  const [error, setError]               = useState<string | null>(null)

  // Request file list on mount
  useEffect(() => {
    sendMessage({ kind: 'GET_RESOURCES' } satisfies MessageType)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Process incoming messages from port
  useEffect(() => {
  const latest = godModeMessages[godModeMessages.length - 1]
  if (!latest) return

  if (latest.kind === 'RESOURCES_LIST') {
    setFiles(latest.files)
  }

  // GOD_CHUNK with empty string = "request started" signal
  if (latest.kind === 'GOD_CHUNK') {
    setMode('loading')           // just confirm we're in loading state
  }

  if (latest.kind === 'GOD_ANALYSE_DONE') {
    setAnalysis(latest.result)
    setMode('done')
  }

  if (latest.kind === 'GOD_REVIEW_DONE') {
    setReview(latest.result)
    setMode('done')
  }

  if (latest.kind === 'GOD_ERROR') {
    setError(latest.message)
    setMode('idle')
  }
}, [godModeMessages])

  async function handleAction(action: 'analyse' | 'review') {
    if (!selected) return

    // Reset previous results
    setAnalysis(null)
    setReview(null)
    setError(null)
    setMode('loading')
    setActiveAction(action)

    // Fetch source file content
    try {
      const res = await fetch(selected.url)
      if (!res.ok) throw new Error(`Could not fetch ${selected.url}`)
      const source = await res.text()
      const shortName = selected.url.split('/').pop() ?? selected.url

      sendMessage({
        kind: action === 'analyse' ? 'GOD_ANALYSE' : 'GOD_REVIEW',
        fileUrl: selected.url,
        fileName: shortName,
        source,
      } satisfies MessageType)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      setError(err.message)
      setMode('idle')
    }
  }

  return (
    <div style={{
      padding: '10px 12px',
      borderTop: '1px solid var(--border)',
      background: 'var(--bg-surface)',
    }}>

      {/* File search + action buttons */}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
        <FileSearchBox
          files={files}
          selected={selected}
          onSelect={setSelected}
        />
        <button
          onClick={() => handleAction('analyse')}
          disabled={!selected || mode === 'loading'}
          style={{
            padding: '4px 10px',
            borderRadius: 'var(--radius-sm)',
            border: 'none',
            background: !selected || mode === 'loading'
              ? 'var(--bg-hover)' : 'var(--accent)',
            color: !selected || mode === 'loading'
              ? 'var(--text-muted)' : '#fff',
            fontSize: '11px',
            fontWeight: 600,
            cursor: !selected || mode === 'loading' ? 'default' : 'pointer',
            flexShrink: 0,
            transition: 'background var(--transition)',
          }}
        >
          Analyse
        </button>
        <button
          onClick={() => handleAction('review')}
          disabled={!selected || mode === 'loading'}
          style={{
            padding: '4px 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border)',
            background: 'transparent',
            color: !selected || mode === 'loading'
              ? 'var(--text-muted)' : 'var(--text-primary)',
            fontSize: '11px',
            fontWeight: 600,
            cursor: !selected || mode === 'loading' ? 'default' : 'pointer',
            flexShrink: 0,
            transition: 'color var(--transition)',
          }}
        >
          Review
        </button>
      </div>

      {/* Selected file indicator */}
      {selected && (
        <div style={{
            fontSize: '10px',
            color: 'var(--text-muted)',
            fontFamily: 'var(--font-ui)',
            marginBottom: '8px',
        }}>
            Selected: {displayName(selected.url)}
        </div>
      )}

      {/* Error */}
      {error && (
        <div style={{
          padding: '8px 10px',
          background: 'var(--red-bg)',
          border: '1px solid var(--red-border)',
          borderRadius: 'var(--radius-md)',
          color: 'var(--red-text)',
          fontSize: '11px',
          fontFamily: 'var(--font-ui)',
        }}>
          {error}
        </div>
      )}

      {/* Streaming progress */}
      {mode === 'loading' && (
        <div style={{
            padding: '12px 10px',
            background: 'var(--bg-base)',
            borderRadius: 'var(--radius-md)',
            fontFamily: 'var(--font-ui)',
            fontSize: '11px',
            color: 'var(--text-muted)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
        }}>
            <span style={{
            display: 'inline-block',
            animation: 'spin 1s linear infinite',
            }}>
            ⟳
            </span>
            {activeAction === 'analyse' ? 'Analysing' : 'Reviewing'} {displayName(selected?.url ?? '')}
            <span style={{ opacity: 0.5 }}>— this may take 10–20 seconds</span>
            <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
        </div>
        )}

      {/* Results */}
      {mode === 'done' && analysis && activeAction === 'analyse' && (
        <AnalysisResults result={analysis} />
      )}
      {mode === 'done' && review && activeAction === 'review' && (
        <ReviewResults result={review} />
      )}
    </div>
  )
}