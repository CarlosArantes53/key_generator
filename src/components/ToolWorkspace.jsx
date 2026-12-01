import { useEffect, useRef } from 'react'
import Footer from './Footer'

const WORKSPACE_TABS = [
  { id: 'keygen-pw', tool: 'keygen', keygenTab: 'password', label: '🔑 Chaves & .ENV' },
  { id: 'keygen-ssh', tool: 'keygen', keygenTab: 'openssh', label: '🛡️ OpenSSH' },
  { id: 'gitcompare', tool: 'gitcompare', keygenTab: null, label: '🔀 Git Compare' },
  { id: 'qrcode', tool: 'qrcode', keygenTab: null, label: '🔳 QR Studio' },
]

export default function ToolWorkspace({
  activeTool,
  keygenTab,
  onNavigate,
  onClose,
  children,
}) {
  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)

  useEffect(() => {
    if (!activeTool) return undefined
    previousFocusRef.current = document.activeElement
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeBtnRef.current?.focus()

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = prevOverflow
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus()
      }
    }
  }, [activeTool, onClose])

  if (!activeTool) return null

  const sizeClass =
    activeTool === 'gitcompare'
      ? 'ws-gitcompare'
      : activeTool === 'qrcode'
        ? 'ws-qrcode'
        : 'ws-keygen'

  const isTabActive = (tab) => {
    if (tab.tool === 'keygen') {
      if (activeTool !== 'keygen') return false
      if (tab.keygenTab === 'openssh') return keygenTab === 'openssh'
      return keygenTab !== 'openssh'
    }
    return activeTool === tab.tool
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Ferramenta ${activeTool}`}
      className="workspace-overlay"
    >
      <div className="workspace-backdrop" onClick={onClose} />

      <div className={`workspace-sheet ${sizeClass}`}>
        <div className="workspace-topbar">
          <div role="tablist" aria-label="Alternar ferramenta" className="workspace-tabs">
            {WORKSPACE_TABS.map((tab) => {
              const active = isTabActive(tab)
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onNavigate(tab.tool, tab.keygenTab)}
                  className={`workspace-tab ${active ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Voltar ao início"
            title="Fechar (Esc)"
            className="workspace-close"
          >
            ×
          </button>
        </div>

        <div className="workspace-body">
          {children}
          <Footer activeTool={activeTool} />
        </div>
      </div>
    </div>
  )
}
