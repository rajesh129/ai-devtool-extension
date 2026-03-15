import { SourceMapConsumer } from 'source-map-js'
import type { SourceContext } from '../types'

const SNIPPET_RADIUS = 15

export async function resolveSourceContext(
  sourceUrl: string | null,
  line: number | null,
  column: number | null,
  pageUrl: string           // ← replaces window.location.href
): Promise<SourceContext | null> {
  if (!sourceUrl || line === null) return null

  try {
    const sourceRes = await fetch(sourceUrl)
    if (!sourceRes.ok) return null
    const sourceText = await sourceRes.text()

    const mapUrl = extractSourceMapUrl(sourceUrl, sourceText)

    if (mapUrl) {
      return await resolveViaSourceMap(mapUrl, line, column ?? 0, pageUrl)
    }

    // No source map — file is already original source
    return extractSnippet(sourceUrl, sourceText, line, false, null)

  } catch (err) {
    console.warn('[AI DevTools] Source read failed:', err)
    return null
  }
}

function extractSourceMapUrl(
  sourceUrl: string,
  sourceText: string
): string | null {
  const match = sourceText.match(/\/\/[#@]\s*sourceMappingURL=([^\s'"]+)/)
  if (!match) return null

  const mapRef = match[1]
  if (mapRef.startsWith('data:')) return mapRef

  return new URL(mapRef, new URL(sourceUrl)).toString()
}

async function resolveViaSourceMap(
  mapUrl: string,
  line: number,
  column: number,
  pageUrl: string
): Promise<SourceContext | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let mapJson: any

    if (mapUrl.startsWith('data:')) {
      const base64 = mapUrl.split(',')[1]
      mapJson = JSON.parse(atob(base64))
    } else {
      const mapRes = await fetch(mapUrl)
      if (!mapRes.ok) return null
      mapJson = await mapRes.json()
    }

    // source-map-js is fully synchronous
    const consumer = new SourceMapConsumer(mapJson)
    const original = consumer.originalPositionFor({ line, column })

    if (!original.source || original.line === null) return null

    // Check for embedded source content first (most common in Vite/CRA)
    const embedded = consumer.sourceContentFor(original.source, true)

    if (embedded) {
      return extractSnippet(
        original.source,
        embedded,
        original.line,
        true,
        original.source
      )
    }

    // Fall back to fetching the original file externally
    const originalUrl = resolveOriginalUrl(
      mapUrl.startsWith('data:') ? pageUrl : mapUrl,
      original.source
    )

    const origRes = await fetch(originalUrl)
    if (!origRes.ok) return null

    const originalText = await origRes.text()

    return extractSnippet(
      original.source,
      originalText,
      original.line,
      true,
      original.source
    )

  } catch (err) {
    console.warn('[AI DevTools] Source map resolution failed:', err)
    return null
  }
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
  }
}