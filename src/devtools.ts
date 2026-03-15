/// <reference types="chrome" />
import type { MessageType } from './types'

chrome.devtools.panels.create(
  'AI DevTools',
  '/public/icon32.png',
  '/public/panel.html',
  (panel) => {
    console.log('[AI DevTools] Panel registered')

    panel.onShown.addListener(() => {
      console.log('[AI DevTools] Panel shown for tab',
        chrome.devtools.inspectedWindow.tabId)
    })

    panel.onHidden.addListener(() => {
      console.log('[AI DevTools] Panel hidden')
    })
  }
)

// Self-healing port — simple, no source reading here
let port: chrome.runtime.Port | null = null

function connect() {
  try {
    port = chrome.runtime.connect({ name: 'devtools-panel' })
    console.log('[AI DevTools] Port opened')

    port.postMessage({ kind: 'PANEL_READY' } satisfies MessageType)

    port.onDisconnect.addListener(() => {
      port = null
      setTimeout(connect, 500)
    })

  } catch {
    setTimeout(connect, 500)
  }
}

connect()

// Network error capture
chrome.devtools.network.onRequestFinished.addListener((request) => {
  const status = request.response.status
  if (status < 400) return
  if (!request.request.url.startsWith('http')) return

  request.getContent((body) => {
    const msg: MessageType = {
      kind: 'ERROR_CAPTURED',
      payload: {
        id: crypto.randomUUID(),
        type: 'network_error',
        message: `${request.request.method} ${status} — ${request.request.url}`,
        stack: body ? body.slice(0, 500) : null,
        source: request.request.url,
        line: null,
        column: null,
        timestamp: Date.now(),
        pageUrl: String(chrome.devtools.inspectedWindow.tabId),
        framework: null,
        sourceContext: null,
      },
    }

    if (port) {
      try { port.postMessage(msg) }
      catch { chrome.runtime.sendMessage(msg).catch(() => {}) }
    } else {
      chrome.runtime.sendMessage(msg).catch(() => {})
    }
  })
})