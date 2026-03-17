import type { SourceContext } from '../types'

const SNIPPET_RADIUS = 15

// ─── Public API ──────────────────────────────────────────────────────────────

export async function resolveSourceContext(
  sourceUrl: string | null,
  line: number | null,
  column: number | null,
  pageUrl: string
): Promise<SourceContext | null> {
  console.log('[SourceReader] resolveSourceContext called:', { sourceUrl, line, column })

  if (!sourceUrl || line === null) {
    console.warn('[SourceReader] sourceUrl or line is null — skipping')
    return null
  }

  if (
    sourceUrl.startsWith('chrome-extension://') ||
    sourceUrl.startsWith('chrome://') ||
    sourceUrl === '<anonymous>' ||
    sourceUrl.startsWith('data:') ||
    sourceUrl.startsWith('blob:')
  ) {
    console.warn('[SourceReader] non-fetchable URL:', sourceUrl)
    return null
  }

  try {
    // Strip Vite HMR query params (?t=...) before fetching
    const cleanUrl = stripQueryParams(sourceUrl)

    console.log('[SourceReader] Fetching source:', cleanUrl)
    const sourceRes = await fetch(cleanUrl)
    if (!sourceRes.ok) {
      console.warn('[SourceReader] Fetch failed:', sourceRes.status)
      return null
    }

    const sourceText = await sourceRes.text()
    console.log('[SourceReader] Fetched', sourceText.length, 'chars')

    // Check if content is Vite-transformed (even if URL says .tsx)
    const isTransformed = isViteTransformed(sourceText)
    console.log('[SourceReader] Content is transformed:', isTransformed)

    const mapUrl = extractSourceMapUrl(cleanUrl, sourceText)
    console.log('[SourceReader] Source map URL:', mapUrl ? 'found' : 'not found')

    if (mapUrl) {
      // Use our CSP-safe resolver — no source-map-js, no eval()
      const result = await resolveViaSourceMapCSPSafe(
        mapUrl, line, column ?? 0, pageUrl
      )

      if (result) {
        console.log('[SourceReader] Source map resolved to:', result.fileName, 'line', result.errorLine)
        return result
      }

      // Map resolution failed — fall back to raw source with original line
      console.log('[SourceReader] Map resolution failed — falling back to raw source')
    }

    // No map or map failed — use source directly
    // If transformed, this is compiled JSX — not ideal but better than null
    return extractSnippet(cleanUrl, sourceText, line, isTransformed, null)

  } catch (err) {
    console.warn('[SourceReader] Source read failed:', err)
    return null
  }
}

export function extractEnclosingBlock(ctx: SourceContext): SourceContext {
  const errorLineIndex = ctx.errorLine - ctx.startLine

  const blockStart = findBlockStart(ctx.lines, errorLineIndex)
  const blockEnd   = findBlockEnd(ctx.lines, blockStart)

  return {
    ...ctx,
    lines:     ctx.lines.slice(blockStart, blockEnd + 1),
    startLine: ctx.startLine + blockStart,
    errorLine: ctx.errorLine,
  }
}

export function collectImports(fullSource: string): string {
  const lines = fullSource.split('\n')
  const importLines: string[] = []

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('import ') || trimmed.startsWith('import{')) {
      importLines.push(line)
      continue
    }
    if (
      importLines.length > 0 &&
      trimmed.length > 0 &&
      !trimmed.startsWith('//') &&
      !trimmed.startsWith('*')
    ) break
  }

  return importLines.join('\n')
}

// ─── CSP-safe source map resolution ─────────────────────────────────────────
// No source-map-js, no eval() — pure string/math operations

async function resolveViaSourceMapCSPSafe(
  mapUrl: string,
  generatedLine: number,
  generatedColumn: number,
  pageUrl: string
): Promise<SourceContext | null> {
  try {
    let mapJson: SourceMapJson

    if (mapUrl.startsWith('data:')) {
      const base64 = mapUrl.split(',')[1]
      mapJson = JSON.parse(atob(base64)) as SourceMapJson
      console.log('[SourceReader] Decoded inline base64 source map')
    } else {
      const mapRes = await fetch(mapUrl)
      if (!mapRes.ok) {
        console.warn('[SourceReader] Map fetch failed:', mapRes.status)
        return null
      }
      mapJson = await mapRes.json() as SourceMapJson
      console.log('[SourceReader] Fetched external source map')
    }

    // Resolve position using pure VLQ decoding — no eval()
    const resolved = resolvePosition(mapJson, generatedLine, generatedColumn)
    console.log('[SourceReader] Resolved position:', resolved)

    if (!resolved) return null

    const { sourcePath, originalLine, sourceContent } = resolved

    // Use embedded source content if available (most common in Vite)
    if (sourceContent) {
      console.log('[SourceReader] Using embedded sourcesContent')
      return extractSnippet(sourcePath, sourceContent, originalLine, false, sourcePath)
    }

    // Fall back to fetching the original file
    const baseUrl = mapUrl.startsWith('data:') ? pageUrl : mapUrl
    const originalUrl = resolveOriginalUrl(baseUrl, sourcePath)

    console.log('[SourceReader] Fetching original file:', originalUrl)
    const origRes = await fetch(originalUrl)
    if (!origRes.ok) {
      console.warn('[SourceReader] Original file fetch failed:', origRes.status)
      return null
    }

    const originalText = await origRes.text()
    return extractSnippet(sourcePath, originalText, originalLine, false, sourcePath)

  } catch (err) {
    console.warn('[SourceReader] CSP-safe resolution failed:', err)
    return null
  }
}

// ─── VLQ decoder — pure math, no eval ────────────────────────────────────────

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

interface SourceMapJson {
  version:        number
  sources:        string[]
  sourcesContent?: (string | null)[]
  mappings:       string
  sourceRoot?:    string
}

interface ResolvedPosition {
  sourcePath:    string
  originalLine:  number
  sourceContent: string | null
}

function resolvePosition(
  map: SourceMapJson,
  generatedLine: number,
  generatedColumn: number
): ResolvedPosition | null {
  const lines = map.mappings.split(';')

  let sourceIdx = 0
  let origLine  = 0
  // origCol removed — never used in output or conditions

  let bestMatch: ResolvedPosition | null = null

  for (let li = 0; li < Math.min(generatedLine, lines.length); li++) {
    const lineStr = lines[li]
    if (!lineStr) continue

    const segments = lineStr.split(',')
    let genCol = 0

    for (const seg of segments) {
      if (!seg) continue

      const fields = decodeSegment(seg)
      if (!fields) continue

      genCol += fields[0]

      if (fields.length >= 4) {
        sourceIdx += fields[1]
        origLine  += fields[2]
        // fields[3] (origCol delta) intentionally skipped — not needed

        if (li === generatedLine - 1) {
          const sourcePath    = map.sources[sourceIdx] ?? ''
          const sourceContent = map.sourcesContent?.[sourceIdx] ?? null

          bestMatch = {
            sourcePath,
            originalLine:  origLine + 1,
            sourceContent,
          }

          if (genCol >= generatedColumn) return bestMatch
        }
      }
    }
  }

  return bestMatch
}

function decodeSegment(segment: string): number[] | null {
  const values: number[] = []
  let i = 0

  while (i < segment.length) {
    let value = 0
    let shift = 0
    let digit: number

    // Read one VLQ-encoded integer
    do {
      if (i >= segment.length) return null
      digit = B64.indexOf(segment[i++])
      if (digit === -1) return null
      value |= (digit & 0x1F) << shift
      shift += 5
    } while (digit & 0x20)   // continuation bit

    // Convert from sign-magnitude to signed integer
    values.push(value & 1 ? -(value >> 1) : value >> 1)
  }

  return values.length > 0 ? values : null
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isViteTransformed(source: string): boolean {
  // Vite-transformed files contain these markers
  return (
    source.includes('_jsxDEV(')       ||
    source.includes('/*#__PURE__*/')   ||
    source.includes('__vite')          ||
    source.includes('import.meta.hot')
  )
}

function stripQueryParams(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return url
  }
}

function extractSourceMapUrl(sourceUrl: string, sourceText: string): string | null {
  const match = sourceText.match(/\/\/[#@]\s*sourceMappingURL=([^\s'"]+)/)
  if (!match) return null

  const mapRef = match[1]
  if (mapRef.startsWith('data:')) return mapRef

  return new URL(mapRef, new URL(sourceUrl)).toString()
}

function resolveOriginalUrl(base: string, sourcePath: string): string {
  return new URL(sourcePath, new URL(base)).toString()
}

function extractSnippet(
  fileName: string,
  sourceText: string,
  errorLine: number,
  isMinified: boolean,
  originalFile: string | null
): SourceContext {
  const allLines  = sourceText.split('\n')
  const startLine = Math.max(1, errorLine - SNIPPET_RADIUS)
  const endLine   = Math.min(allLines.length, errorLine + SNIPPET_RADIUS)
  const lines     = allLines.slice(startLine - 1, endLine)

  return {
    fileName,
    lines,
    errorLine,
    startLine,
    isMinified,
    originalFile,
    fullSource: isMinified ? null : sourceText,
  }
}

function findBlockStart(lines: string[], errorIndex: number): number {
  const pattern = /^\s*(export\s+)?(default\s+)?(async\s+)?(function|class|const|let|var)\s+\w+|^\s*(async\s+)?\(.*\)\s*=>/

  for (let i = errorIndex; i >= 0; i--) {
    if (pattern.test(lines[i])) return i
    if (/^\s*(export\s+)?(const|let)\s+\w+\s*=/.test(lines[i])) return i
  }

  return Math.max(0, errorIndex - 30)
}

function findBlockEnd(lines: string[], startIndex: number): number {
  let depth = 0
  let foundOpen = false

  for (let i = startIndex; i < lines.length; i++) {
    for (const char of lines[i]) {
      if (char === '{') { depth++; foundOpen = true }
      if (char === '}') depth--
    }
    if (foundOpen && depth === 0) return Math.min(lines.length - 1, i + 3)
  }

  return lines.length - 1
}