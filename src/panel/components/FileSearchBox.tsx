import { useState, useEffect, useRef } from 'react'

interface FileItem { url: string }

interface Props {
  files: FileItem[]
  onSelect: (file: FileItem) => void
  selected: FileItem | null
}

function displayName(url: string): string {
  try {
    const path  = new URL(url).pathname
    const parts = path.split('/').filter(Boolean)
    return parts.slice(-2).join('/')
  } catch {
    return url
  }
}

export function FileSearchBox({ files, onSelect, selected }: Props) {
  const [query, setQuery]     = useState('')
  const [open, setOpen]       = useState(false)
  const ref                   = useRef<HTMLDivElement>(null)

  const filtered = query.length < 1 ? files : files.filter(f =>
    f.url.toLowerCase().includes(query.toLowerCase())
  )

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  return (
    <div ref={ref} style={{ position: 'relative', flex: 1 }}>
      <input
        value={selected && !open ? displayName(selected.url) : query}
        onChange={e => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        placeholder="Search source files..."
        style={{
          width: '100%',
          padding: '6px 8px',
          background: 'var(--bg-base)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-ui)',
          fontSize: '11px',
          outline: 'none',
        }}
      />

      {open && filtered.length > 0 && (
        <div style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          right: 0,
          zIndex: 999,
          background: 'var(--bg-raised)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          marginTop: '2px',
          maxHeight: '200px',
          overflowY: 'auto',
          scrollbarWidth: 'thin',
        }}>
          {filtered.slice(0, 30).map(file => (
            <div
              key={file.url}
              onClick={() => {
                onSelect(file)
                setQuery('')
                setOpen(false)
              }}
              style={{
                padding: '6px 10px',
                cursor: 'pointer',
                borderBottom: '1px solid var(--border)',
                fontFamily: 'var(--font-ui)',
                fontSize: '11px',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            >
              <div style={{ color: 'var(--text-primary)' }}>
                {displayName(file.url)}
            </div>
            <div style={{
                color: 'var(--text-muted)',
                fontSize: '10px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                }}>
                {file.url}           
            </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}