import { useEffect, useRef } from 'react'
import '../styles/workspace.css'
import Footer from './Footer'

const WORKSPACE_TABS = [
  { id: 'keygen-pw', tool: 'keygen', keygenTab: 'password', label: '🔑 Chaves & .ENV' },
  { id: 'keygen-ssh', tool: 'keygen', keygenTab: 'openssh', label: '🛡️ OpenSSH' },
  { id: 'gitcompare', tool: 'gitcompare', keygenTab: null, label: '🔀 Git Compare' },
  { id: 'qrcode', tool: 'qrcode', keygenTab: null, label: '🔳 QR Studio' },
  { id: 'converter', tool: 'converter', keygenTab: null, label: '🔄 Conversão de arquivo' },
]

const TOOL_TITLES = {
  keygen: 'Gerador de Senhas, .ENV e Chaves OpenSSH',
  gitcompare: 'Git Code Compare — Myers Diff',
  qrcode: 'QR Code Studio Vetorial',
  converter: 'Conversão de arquivo',
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function ToolWorkspace({
  activeTool,
  keygenTab,
  onNavigate,
  onPrefetch,
  onClose,
  children,
}) {
  const sheetRef = useRef(null)
  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)

  useEffect(() => {
    if (!activeTool) return undefined
    previousFocusRef.current = document.activeElement
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeBtnRef.current?.focus()

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const focusables = Array.from(sheetRef.current.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null || el === document.activeElement
        )
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey) {
          if (document.activeElement === first || !sheetRef.current.contains(document.activeElement)) {
            e.preventDefault()
            last.focus()
          }
        } else if (document.activeElement === last || !sheetRef.current.contains(document.activeElement)) {
          e.preventDefault()
          first.focus()
        }
      }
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
        : activeTool === 'converter'
          ? 'ws-converter'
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
      aria-labelledby="ws-dialog-title"
      className="workspace-overlay"
    >
      <div className="workspace-backdrop" onClick={onClose} />

      <div ref={sheetRef} className={`workspace-sheet ${sizeClass}`}>
        <h2 id="ws-dialog-title" className="sr-only">
          {TOOL_TITLES[activeTool] || 'Ferramenta DevSwiss'}
        </h2>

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
                  onPointerEnter={() => onPrefetch?.(tab.tool)}
                  onFocus={() => onPrefetch?.(tab.tool)}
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
