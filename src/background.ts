/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ErrorPayload, MessageType, SourceContext } from './types'
import { explainError } from './ai/openai'
import { resolveSourceContext } from './ai/sourcereader'
import {
  buildAnalyseMessage,
  buildReviewMessage,
} from './ai/godmode'
import type { AnalysisResult, ReviewResult } from './types'

let devtoolsPort:    chrome.runtime.Port | null = null   // panel React app
let devtoolsApiPort: chrome.runtime.Port | null = null   // devtools.ts context

const WRAPPER_API_URL_REVIEW = "http://0.0.0.0:8000/api/v1/review";
const WRAPPER_API_URL_ANALYZE = "http://0.0.0.0:8000/api/v1/analyze";

chrome.runtime.onConnect.addListener((port) => {

  // Panel React app connection
  if (port.name === 'devtools-panel') {
    devtoolsPort = port
    console.log('[AI DevTools] Panel port connected')

    loadStoredErrors().then((errors) => {
      if (errors.length > 0) {
        port.postMessage({ kind: 'ERRORS_FETCHED', errors } satisfies MessageType)
      }
    })

    port.onMessage.addListener((msg: MessageType) => {

      if (msg.kind === 'PANEL_READY') {
        loadStoredErrors().then((errors) => {
          port.postMessage({ kind: 'ERRORS_FETCHED', errors } satisfies MessageType)
        })
      }

      if (msg.kind === 'AI_REQUEST') {
        const sourceContext = 'sourceContext' in msg ? (msg.sourceContext ?? null) : null
        handleAIRequest(msg.errorId, msg.payload, sourceContext, port)
      }

      if (msg.kind === 'GOD_ANALYSE') {
        handleGodMode('analyse', msg.fileName, msg.source, port)
      }

      if (msg.kind === 'GOD_REVIEW') {
        handleGodMode('review', msg.fileName, msg.source, port)
      }

      // Forward GET_RESOURCES to devtools.ts via devtoolsApiPort
      if (msg.kind === 'GET_RESOURCES') {
        if (devtoolsApiPort) {
          try {
            devtoolsApiPort.postMessage({ kind: 'GET_RESOURCES' } satisfies MessageType)
          } catch {
            devtoolsApiPort = null
            // DevTools context not open — return empty list
            port.postMessage({ kind: 'RESOURCES_LIST', files: [] } satisfies MessageType)
          }
        } else {
          // devtools-api port not connected yet
          console.warn('[AI DevTools] devtoolsApiPort not connected')
          port.postMessage({ kind: 'RESOURCES_LIST', files: [] } satisfies MessageType)
        }
      }
    })

    port.onDisconnect.addListener(() => {
      if (devtoolsPort === port) devtoolsPort = null
      console.log('[AI DevTools] Panel port disconnected')
    })
  }

  // DevTools API context connection (devtools.ts)
  if (port.name === 'devtools-api') {
    devtoolsApiPort = port
    console.log('[AI DevTools] DevTools API port connected')

    port.onMessage.addListener((msg: MessageType) => {
      // Forward RESOURCES_LIST response back to the panel
      if (msg.kind === 'RESOURCES_LIST') {
        if (devtoolsPort) {
          try {
            devtoolsPort.postMessage(msg satisfies MessageType)
          } catch {
            devtoolsPort = null
          }
        }
      }
    })

    port.onDisconnect.addListener(() => {
      if (devtoolsApiPort === port) devtoolsApiPort = null
      console.log('[AI DevTools] DevTools API port disconnected')
    })
  }
})

chrome.runtime.onMessage.addListener((msg: MessageType, _sender, sendResponse) => {
  if (msg.kind !== 'ERROR_CAPTURED') return true

  const payload = msg.payload
  console.log('[AI DevTools] Error captured:', payload.message)

  storeError(payload).then(async () => {
    if (devtoolsPort) {
      try {
        devtoolsPort.postMessage({ kind: 'ERROR_CAPTURED', payload } satisfies MessageType)
      } catch { devtoolsPort = null }
    }

    if (
      payload.type !== 'network_error' &&
      payload.source &&
      payload.line !== null
    ) {
      try {
        const sourceContext = await resolveSourceContext(
          payload.source,
          payload.line,
          payload.column,
          payload.pageUrl
        )

        if (sourceContext && devtoolsPort) {
          try {
            devtoolsPort.postMessage({
              kind: 'SOURCE_ENRICHED',
              errorId: payload.id,
              sourceContext,
            } satisfies MessageType)
          } catch { devtoolsPort = null }
        }
      } catch (err) {
        console.warn('[AI DevTools] Source enrichment error:', err)
      }
    }

    sendResponse({ ok: true })
  })

  return true
})

async function handleAIRequest(
  errorId: string,
  payload: ErrorPayload,
  sourceContext: SourceContext | null,
  port: chrome.runtime.Port
) {
  const result = await chrome.storage.local.get('openai_api_key') as { openai_api_key?: string }
  const apiKey: string = result.openai_api_key ?? ''

  if (!apiKey) {
    port.postMessage({
      kind: 'AI_ERROR', errorId,
      message: 'No API key set. Open settings and add your OpenAI key.',
    } satisfies MessageType)
    return
  }

  // Always attempt re-fetch regardless of what was passed —
  // this eliminates the race condition entirely
  let freshContext: SourceContext | null = sourceContext

  if (payload.source && payload.line !== null) {
    try {
      console.log('[AI DevTools] Re-fetching source for explain:', payload.source)
      const refetched = await resolveSourceContext(
        payload.source,
        payload.line,
        payload.column,
        payload.pageUrl
      )
      if (refetched) {
        freshContext = refetched
        console.log('[AI DevTools] Source re-fetch success:', refetched.originalFile ?? refetched.fileName)
      } else {
        console.warn('[AI DevTools] Source re-fetch returned null — using cached context')
      }
    } catch (err) {
      console.warn('[AI DevTools] Source re-fetch failed:', err)
      // freshContext stays as whatever was passed
    }
  }

  await explainError(
    payload,
    freshContext,
    (chunk)       => { try { port.postMessage({ kind: 'AI_CHUNK', errorId, chunk } satisfies MessageType) } catch {/* port closed */} },
    (explanation) => { try { port.postMessage({ kind: 'AI_DONE', errorId, explanation } satisfies MessageType) } catch {/* port closed */} },
    (message)     => { try { port.postMessage({ kind: 'AI_ERROR', errorId, message } satisfies MessageType) } catch {/* port closed */} }
  )

}

async function handleGodMode(
  mode: 'analyse' | 'review',
  fileName: string,
  source: string,
  port: chrome.runtime.Port
) {
  const result = await chrome.storage.local.get('openai_api_key') as { openai_api_key?: string }
  const apiKey = result.openai_api_key ?? ''

  if (!apiKey) {
    port.postMessage({ kind: 'GOD_ERROR', message: 'No API key set.' } satisfies MessageType)
    return
  }

  const userMessage  = mode === 'analyse'
    ? buildAnalyseMessage(fileName, source)
    : buildReviewMessage(fileName, source)

  // Signal the panel that processing has started
  port.postMessage({ kind: 'GOD_CHUNK', mode, chunk: '' } satisfies MessageType)

  console.log(userMessage);

  const url = mode === 'analyse' ? WRAPPER_API_URL_ANALYZE : WRAPPER_API_URL_REVIEW
  

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Auth-Key': `API_KEY_PLACEHOLDER`, // Optional: if your wrapper API requires auth, set it up and include here
        'X-Client-ID': 'X_CLIENT_ID', // Optional: identify your extension
      },
      body: JSON.stringify({
        code: userMessage,
      }),
    })

    if (!response.ok) {
      const err = await response.json().catch(() => ({}))
      port.postMessage({
        kind: 'GOD_ERROR',
        message: err?.error?.message ?? `API error: ${response.status}`,
      } satisfies MessageType)
      return
    }

    const data    = await response.json()
    console.log('[AI DevTools] God Mode wrapper response:', {
  model_used:        data.model_used,
  prompt_tokens:     data.prompt_tokens,
  completion_tokens: data.completion_tokens,
  total_tokens:      data.total_tokens,
})

if (!data.reply) {
  port.postMessage({
    kind: 'GOD_ERROR',
    message: 'Empty reply from wrapper API',
  } satisfies MessageType)
  return
}

// reply is a stringified JSON — parse it
// Same pattern as error explanation wrapper
let parsed: any
try {
  parsed = JSON.parse(repairTruncatedJSON(data.reply))
} catch (err) {
  console.error('[AI DevTools] God Mode reply parse failed after repair:', err)
  port.postMessage({
    kind: 'GOD_ERROR',
    message: 'AI response was truncated or malformed. Try again.',
  } satisfies MessageType)
  return
}

if (mode === 'analyse') {
  const analysisResult: AnalysisResult = {
    fileName,
    codeQuality:     parsed.codeQuality     ?? [],
    vulnerabilities: parsed.vulnerabilities ?? [],
    analyzedAt:      Date.now(),
  }
  port.postMessage({
    kind: 'GOD_ANALYSE_DONE',
    result: analysisResult,
  } satisfies MessageType)

} else {
  const reviewResult: ReviewResult = {
    fileName,
    summary:    parsed.summary  ?? '',
    comments:   parsed.comments ?? [],
    reviewedAt: Date.now(),
  }
  port.postMessage({
    kind: 'GOD_REVIEW_DONE',
    result: reviewResult,
  } satisfies MessageType)
}

  } catch (err: any) {
    console.error('[AI DevTools] God Mode error:', err)
    port.postMessage({
      kind: 'GOD_ERROR',
      message: err?.message ?? 'Unknown error during analysis',
    } satisfies MessageType)
  }
}

async function loadStoredErrors(): Promise<ErrorPayload[]> {
  const result = await chrome.storage.session.get('errors')
  return (result.errors as ErrorPayload[]) ?? []
}

async function storeError(payload: ErrorPayload) {
  const existing = await loadStoredErrors()
  const updated  = [payload, ...existing].slice(0, 50)
  await chrome.storage.session.set({ errors: updated })
}

function repairTruncatedJSON(raw: string): string {
  let text = raw.trim()

  // Remove any trailing comma before attempting to close structures
  text = text.replace(/,\s*$/, '')

  // Track what needs closing by scanning the string
  const stack: string[] = []
  let inString = false
  let escape   = false

  for (const char of text) {
    if (escape) {
      escape = false
      continue
    }

    if (char === '\\' && inString) {
      escape = true
      continue
    }

    if (char === '"') {
      inString = !inString
      continue
    }

    if (inString) continue

    if (char === '{') stack.push('}')
    if (char === '[') stack.push(']')
    if (char === '}' || char === ']') stack.pop()
  }

  // If we're mid-string, close it first
  if (inString) text += '"'

  // Remove trailing colon or comma that was left hanging
  // e.g. "details": (no value) or "score": (no value)
  text = text.replace(/:\s*$/, ': ""')
  text = text.replace(/,\s*"[^"]*"\s*:\s*$/, '')

  // Close all open structures in reverse order
  text += stack.reverse().join('')

  return text
}

// function extractJSON(text: string): any {
//   // Strip markdown fences if present
//   const stripped = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim()

//   // Find the outermost { } block — handles any preamble/postamble text
//   const start = stripped.indexOf('{')
//   const end   = stripped.lastIndexOf('}')

//   if (start === -1 || end === -1 || end <= start) {
//     throw new Error(`No valid JSON object found in response. Raw text: ${text.slice(0, 200)}`)
//   }

//   const jsonString = stripped.slice(start, end + 1)

//   try {
//     return JSON.parse(jsonString)
//   // eslint-disable-next-line @typescript-eslint/no-unused-vars
//   } catch (err) {
//     // Last resort — attempt to fix common AI JSON mistakes
//     const fixed = jsonString
//       .replace(/,\s*}/g, '}')       // trailing commas in objects
//       .replace(/,\s*]/g, ']')       // trailing commas in arrays
//       .replace(/:\s*'([^']*)'/g, ': "$1"')  // single quotes → double quotes
//     return JSON.parse(fixed)
//   }
// }

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(console.error)

chrome.runtime.onInstalled.addListener(() => {
  console.log('[AI DevTools] Extension installed')
})