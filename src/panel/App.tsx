import { useEffect, useRef, useState } from 'react'
import { usePanelPort } from './usePanelPort'
import { Header } from './components/Header'
import { ErrorFeed } from './components/ErrorFeed'
import { SettingsDrawer } from './components/SettingsDrawer'
import { GodModePanel } from './components/GodModePanel'          // ← add
import type { ErrorPayload, MessageType } from '../types'

export default function App() {
  const {
    errors, connected, sendMessage,
    aiStates, initAiState, keyboardTriggeredId,
    godModeMessages,                                              // ← add
  } = usePanelPort()

  const [selectedId, setSelectedId]     = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [godMode, setGodMode]           = useState(false)        // ← add
  const nowRef                          = useRef<number | null>(null)
  // eslint-disable-next-line react-hooks/refs
  const [now, setNow]                   = useState<number>(() => nowRef.current ?? Date.now())

  const activeId = selectedId ?? keyboardTriggeredId

  useEffect(() => {
    setNow(nowRef.current ?? Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (keyboardTriggeredId) {
      setSelectedId(keyboardTriggeredId)
    }
  }, [keyboardTriggeredId])

  function handleExplain(err: ErrorPayload) {
    setSelectedId(err.id)

    // Read sourceContext BEFORE initAiState wipes it
    const existingSourceContext = aiStates[err.id]?.sourceContext ?? null

    initAiState(err.id)   // this resets the state — sourceContext would be lost after this

    sendMessage({
        kind: 'AI_REQUEST',
        errorId: err.id,
        payload: err,
        sourceContext: existingSourceContext,   // ← now correctly preserved
    } satisfies MessageType)
  }

  function handleClear() {
    chrome.storage.session.set({ errors: [] })
    window.location.reload()
  }

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        

      <Header
        connected={connected}
        errorCount={errors.length}
        errors={errors}
        now={now}
        godMode={godMode}                                        // ← add
        onGodMode={() => setGodMode(g => !g)}                   // ← add
        onSettings={() => setShowSettings(s => !s)}
        onClear={handleClear}
      />

      {showSettings && (
        <SettingsDrawer onClose={() => setShowSettings(false)} />
      )}

      <div style={{
      overflowY: 'auto',
      padding: '8px',
      scrollbarWidth: 'thin',
      scrollbarColor: 'var(--border) transparent',
    }}>

      {/* God Mode panel — shown below header when active */}
      {godMode && (                                             // ← add block
        <GodModePanel
          sendMessage={sendMessage}
          godModeMessages={godModeMessages}
        />
      )}

      <ErrorFeed
        errors={errors}
        aiStates={aiStates}
        selectedId={activeId}
        onExplain={handleExplain}
        onSelect={setSelectedId}
      />
    </div>


    </div>
  )
}