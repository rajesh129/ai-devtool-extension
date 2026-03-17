/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ErrorPayload, MessageType, SourceContext } from './types'
import { explainError } from './ai/openai'
import { resolveSourceContext } from './ai/sourcereader'
import {
  ANALYSE_SYSTEM_PROMPT,
  REVIEW_SYSTEM_PROMPT,
  buildAnalyseMessage,
  buildReviewMessage,
} from './ai/godmode'
import type { AnalysisResult, ReviewResult } from './types'

let devtoolsPort:    chrome.runtime.Port | null = null   // panel React app
let devtoolsApiPort: chrome.runtime.Port | null = null   // devtools.ts context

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

  await explainError(payload, apiKey, freshContext,
    (chunk)       => { try { port.postMessage({ kind:'AI_CHUNK', errorId, chunk } satisfies MessageType) } catch { /* port closed */ } },
    (explanation) => { try { port.postMessage({ kind:'AI_DONE', errorId, explanation } satisfies MessageType) } catch { /* port closed */ } },
    (message)     => { try { port.postMessage({ kind:'AI_ERROR', errorId, message } satisfies MessageType) } catch { /* port closed */ } }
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

  const systemPrompt = mode === 'analyse' ? ANALYSE_SYSTEM_PROMPT : REVIEW_SYSTEM_PROMPT
  const userMessage  = mode === 'analyse'
    ? buildAnalyseMessage(fileName, source)
    : buildReviewMessage(fileName, source)

  // Signal the panel that processing has started
  port.postMessage({ kind: 'GOD_CHUNK', mode, chunk: '' } satisfies MessageType)

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        stream: false,                              // ← no streaming
        max_tokens: 3000,
        temperature: 0.1,
        response_format: { type: 'json_object' },  // ← guaranteed valid JSON
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: userMessage  },
        ],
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
    const content = data.choices?.[0]?.message?.content ?? ''

    // With json_object mode this is always valid — no extraction needed
    const parsed = JSON.parse(content)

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