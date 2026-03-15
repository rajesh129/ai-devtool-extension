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

let port: chrome.runtime.Port | null = null

function connect() {
  try {
    // ← Changed from 'devtools-panel' to 'devtools-api'
    port = chrome.runtime.connect({ name: 'devtools-api' })
    console.log('[AI DevTools] DevTools API port opened')

    port.onMessage.addListener((msg: MessageType) => {
      // Background is forwarding GET_RESOURCES here
      if (msg.kind === 'GET_RESOURCES') {
        chrome.devtools.inspectedWindow.getResources((resources) => {
          const files = resources
            .filter(r =>
              r.url.startsWith('http') &&
              !r.url.includes('node_modules') &&
              !r.url.includes('chrome-extension://') &&
              !r.url.includes('webpack-internal://') &&
              (
                r.url.endsWith('.js')  ||
                r.url.endsWith('.ts')  ||
                r.url.endsWith('.jsx') ||
                r.url.endsWith('.tsx') ||
                r.url.includes('.js?') ||
                r.url.includes('.ts?')
              )
            )
            .map(r => ({ url: r.url }))

          if (port) {
            port.postMessage({
              kind: 'RESOURCES_LIST', files,
            } satisfies MessageType)
          }
        })
      }
    })

    port.onDisconnect.addListener(() => {
      port = null
      setTimeout(connect, 500)
    })

  } catch {
    setTimeout(connect, 500)
  }
}

connect()

// Network error capture — unchanged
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

    // Network errors go via runtime message — no port needed
    chrome.runtime.sendMessage(msg).catch(() => {})
  })
})