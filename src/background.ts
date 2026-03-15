import type { ErrorPayload, MessageType, SourceContext } from './types'
import { explainError } from './ai/openai'
import { resolveSourceContext } from './ai/sourcereader'

let devtoolsPort: chrome.runtime.Port | null = null

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'devtools-panel') return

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
  })

  port.onDisconnect.addListener(() => {
    if (devtoolsPort === port) devtoolsPort = null
    console.log('[AI DevTools] Panel port disconnected')
  })
})

chrome.runtime.onMessage.addListener((msg: MessageType, _sender, sendResponse) => {
  if (msg.kind !== 'ERROR_CAPTURED') return true

  const payload = msg.payload
  console.log('[AI DevTools] Error captured:', payload.message)

  // Store first so the panel sees it immediately
  storeError(payload).then(async () => {

    // Forward the raw error to panel right away
    // Panel shows the card without waiting for source
    if (devtoolsPort) {
      try {
        devtoolsPort.postMessage({
          kind: 'ERROR_CAPTURED', payload
        } satisfies MessageType)
      } catch { devtoolsPort = null }
    }

    // Then attempt source resolution in the background
    // Only for JS errors that have a source URL and line number
    if (
      payload.type !== 'network_error' &&
      payload.source &&
      payload.line !== null
    ) {
      try {
        console.log('[AI DevTools] Resolving source for:', payload.source, 'line', payload.line)

        const sourceContext = await resolveSourceContext(
          payload.source,
          payload.line,
          payload.column,
          payload.pageUrl
        )

        if (sourceContext) {
          console.log('[AI DevTools] Source resolved:', sourceContext.originalFile ?? sourceContext.fileName)

          // Send SOURCE_ENRICHED to panel as a separate message
          if (devtoolsPort) {
            try {
              devtoolsPort.postMessage({
                kind: 'SOURCE_ENRICHED',
                errorId: payload.id,
                sourceContext,
              } satisfies MessageType)
            } catch { devtoolsPort = null }
          }
        } else {
          console.warn('[AI DevTools] Could not resolve source context')
        }

      } catch (err) {
        // Source enrichment is best-effort — never block error display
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
      kind: 'AI_ERROR',
      errorId,
      message: 'No API key set. Open settings and add your OpenAI key.',
    } satisfies MessageType)
    return
  }

  await explainError(
    payload,
    apiKey,
    sourceContext,
    (chunk) => {
      try { port.postMessage({ kind: 'AI_CHUNK', errorId, chunk } satisfies MessageType) }
      catch { /* port closed */ }
    },
    (explanation) => {
      try { port.postMessage({ kind: 'AI_DONE', errorId, explanation } satisfies MessageType) }
      catch { /* port closed */ }
    },
    (message) => {
      try { port.postMessage({ kind: 'AI_ERROR', errorId, message } satisfies MessageType) }
      catch { /* port closed */ }
    }
  )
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

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(console.error)

chrome.runtime.onInstalled.addListener(() => {
  console.log('[AI DevTools] Extension installed')
})