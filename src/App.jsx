import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import ThemeBackground from './components/ThemeBackground'
import SideRail from './components/SideRail'
import ThemeSwitch from './components/ThemeSwitch'
import HubCards from './components/HubCards'
import useParallax from './hooks/useParallax'

const loadToolWorkspace = () => import('./components/ToolWorkspace')
const loadKeygenWorkspace = () => import('./components/KeygenWorkspace')
const loadGitCompare = () => import('./components/GitCompare')
const loadQrGenerator = () => import('./components/QrGenerator')
const loadFileConverter = () => import('./components/FileConverter')
const loadCursorBadge = () => import('./components/OceanCursorBadge')

const ToolWorkspace = lazy(loadToolWorkspace)
const KeygenWorkspace = lazy(loadKeygenWorkspace)
const GitCompare = lazy(loadGitCompare)
const QrGenerator = lazy(loadQrGenerator)
const FileConverter = lazy(loadFileConverter)
const OceanCursorBadge = lazy(loadCursorBadge)

const THEME_STORAGE_KEY = 'devswiss-theme'

function getInitialTheme() {
  if (typeof window === 'undefined') return 'ocean'
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'ocean' || saved === 'ground') return saved
  } catch {
    // Ignore storage access restrictions
  }
  return 'ocean'
}

function parseHashRoute(hash) {
  const clean = (hash || '').replace(/^#\/?/, '').toLowerCase()
  if (clean === 'password') return { tool: 'keygen', keygenTab: 'password' }
  if (clean === 'env') return { tool: 'keygen', keygenTab: 'env' }
  if (clean === 'openssh') return { tool: 'keygen', keygenTab: 'openssh' }
  if (clean === 'gitcompare') return { tool: 'gitcompare', keygenTab: null }
  if (clean === 'qrcode') return { tool: 'qrcode', keygenTab: null }
  if (clean === 'converter') return { tool: 'converter', keygenTab: null }
  return { tool: null, keygenTab: null }
}

function toHashRoute(tool, keygenTab) {
  if (!tool) return ''
  if (tool === 'keygen') return `#${keygenTab || 'password'}`
  return `#${tool}`
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme)
  const [activeTool, setActiveTool] = useState(() =>
    typeof window !== 'undefined' ? parseHashRoute(window.location.hash).tool : null
  )
  const [keygenTab, setKeygenTab] = useState(() =>
    typeof window !== 'undefined'
      ? parseHashRoute(window.location.hash).keygenTab || 'password'
      : 'password'
  )
  const [results, setResults] = useState([])
  const [sshResult, setSshResult] = useState(null)
  const [isDesktopFine, setIsDesktopFine] = useState(false)

  const isOcean = theme === 'ocean'
  const hasWorkspace = activeTool !== null
  const parallax = useParallax(isOcean && !hasWorkspace)
  const heroParallaxRef = useRef(null)

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: fine) and (min-width: 1024px)')
    const sync = () => setIsDesktopFine(Boolean(mq?.matches))
    sync()
    mq?.addEventListener?.('change', sync)
    return () => mq?.removeEventListener?.('change', sync)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    const themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'ocean' ? '#eef8fc' : '#211812')
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // Ignore storage access restrictions
    }
  }, [theme])

  useEffect(() => {
    const syncFromHash = () => {
      const parsed = parseHashRoute(window.location.hash)
      setActiveTool(parsed.tool)
      if (parsed.keygenTab) setKeygenTab(parsed.keygenTab)
    }
    window.addEventListener('hashchange', syncFromHash)
    window.addEventListener('popstate', syncFromHash)
    return () => {
      window.removeEventListener('hashchange', syncFromHash)
      window.removeEventListener('popstate', syncFromHash)
    }
  }, [])

  useEffect(() => {
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
    const mqDesktop = window.matchMedia?.('(min-width: 1024px)')
    let unsubscribe = null

    const sync = () => {
      const isDesktop = mqDesktop ? mqDesktop.matches : true
      if (isOcean && !hasWorkspace && isDesktop && !prefersReduced) {
        if (!unsubscribe) {
          unsubscribe = parallax.subscribe((px, py) => {
            if (!heroParallaxRef.current) return
            heroParallaxRef.current.style.transform = `translate3d(${(px * 6).toFixed(2)}px, ${(
              py * 4
            ).toFixed(2)}px, 0)`
          })
        }
      } else {
        if (unsubscribe) {
          unsubscribe()
          unsubscribe = null
        }
        if (heroParallaxRef.current) {
          heroParallaxRef.current.style.transform = 'none'
        }
      }
    }

    sync()
    mqDesktop?.addEventListener?.('change', sync)
    return () => {
      mqDesktop?.removeEventListener?.('change', sync)
      if (unsubscribe) unsubscribe()
    }
  }, [parallax, isOcean, hasWorkspace])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'ocean' ? 'ground' : 'ocean'))
  }, [])

  const prefetchTool = useCallback((tool) => {
    loadToolWorkspace()
    if (tool === 'keygen') loadKeygenWorkspace()
    else if (tool === 'gitcompare') loadGitCompare()
    else if (tool === 'qrcode') loadQrGenerator()
    else if (tool === 'converter') loadFileConverter()
  }, [])

  const handleNavigate = useCallback((tool, subTab = null) => {
    setActiveTool(tool)
    const nextKeygenTab = tool === 'keygen' && subTab ? subTab : keygenTab
    if (tool === 'keygen' && subTab) {
      setKeygenTab(subTab)
    }

    const nextHash = toHashRoute(tool, nextKeygenTab)
    if (typeof window !== 'undefined') {
      if (nextHash) {
        if (window.location.hash !== nextHash) {
          window.history.pushState(null, '', nextHash)
        }
      } else if (window.location.hash) {
        window.history.pushState(null, '', window.location.pathname + window.location.search)
      }
    }
  }, [keygenTab])

  const handleKeygenTabChange = useCallback((tab) => {
    setKeygenTab(tab)
    if (typeof window !== 'undefined' && activeTool === 'keygen') {
      const nextHash = `#${tab}`
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash)
      }
    }
  }, [activeTool])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }

      if (e.key === 't' || e.key === 'T') {
        e.preventDefault()
        toggleTheme()
        return
      }

      if (!hasWorkspace) {
        if (e.key === '1') {
          e.preventDefault()
          handleNavigate('keygen', 'password')
        } else if (e.key === '2') {
          e.preventDefault()
          handleNavigate('keygen', 'openssh')
        } else if (e.key === '3') {
          e.preventDefault()
          handleNavigate('gitcompare')
        } else if (e.key === '4') {
          e.preventDefault()
          handleNavigate('qrcode')
        } else if (e.key === '5') {
          e.preventDefault()
          handleNavigate('converter')
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hasWorkspace, handleNavigate, toggleTheme])

  return (
    <div className={`app-shell ${isOcean ? 'theme-ocean' : 'theme-ground'}`}>
      <ThemeBackground theme={theme} paused={hasWorkspace} />

      <SideRail
        activeTool={activeTool}
        keygenTab={keygenTab}
        onNavigate={handleNavigate}
        onPrefetch={prefetchTool}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <div className="theme-switch-anchor">
        <ThemeSwitch theme={theme} onToggle={toggleTheme} />
      </div>

      <main className="hub-stage">
        <div
          ref={heroParallaxRef}
          className={`hub-hero ${hasWorkspace ? 'is-dimmed' : ''}`}
        >
          <div className="hub-badge">
            <span className="hub-badge-dot" aria-hidden="true" />
            <span>CANIVETE SUÍÇO DO DEV · 100% LOCAL</span>
          </div>

          <h1 className="hub-title">
            Dev<span>Swiss</span>
          </h1>

          <p className="hub-tagline">
            Senhas criptográficas com análise de entropia, chaves OpenSSH, comparador Git Myers Diff, QR Code Studio vetorial e conversão de documentos e modelos 3D.
          </p>

          <div className="hub-ctas">
            <button
              type="button"
              className="hub-cta-primary"
              onClick={() => handleNavigate('keygen', 'password')}
              onPointerEnter={() => prefetchTool('keygen')}
              onFocus={() => prefetchTool('keygen')}
            >
              Gerar chaves
            </button>
            <button
              type="button"
              className="hub-cta-secondary"
              onClick={() => handleNavigate('gitcompare')}
              onPointerEnter={() => prefetchTool('gitcompare')}
              onFocus={() => prefetchTool('gitcompare')}
            >
              Git Compare
            </button>
            <button
              type="button"
              className="hub-cta-secondary"
              onClick={() => handleNavigate('qrcode')}
              onPointerEnter={() => prefetchTool('qrcode')}
              onFocus={() => prefetchTool('qrcode')}
            >
              QR Studio
            </button>
          </div>

          <p className="hub-hint">
            Clique em um módulo, use a barra lateral ou teclas 1–5 · T alterna tema
          </p>
        </div>

        <HubCards
          parallax={parallax}
          theme={theme}
          onSelect={handleNavigate}
          onPrefetch={prefetchTool}
          isDimmed={hasWorkspace}
        />
      </main>

      {isOcean && !hasWorkspace && isDesktopFine && (
        <Suspense fallback={null}>
          <OceanCursorBadge theme={theme} hidden={hasWorkspace} />
        </Suspense>
      )}

      {hasWorkspace && (
        <Suspense fallback={null}>
          <ToolWorkspace
            activeTool={activeTool}
            keygenTab={keygenTab}
            onNavigate={handleNavigate}
            onPrefetch={prefetchTool}
            onClose={() => handleNavigate(null)}
          >
            <Suspense
              fallback={
                <div className="workspace-skeleton" role="status" aria-live="polite">
                  <span>Carregando ferramenta…</span>
                </div>
              }
            >
              {activeTool === 'keygen' && (
                <KeygenWorkspace
                  keygenTab={keygenTab}
                  onTabChange={handleKeygenTabChange}
                  results={results}
                  onResults={setResults}
                  sshResult={sshResult}
                  onSshResult={setSshResult}
                />
              )}
              {activeTool === 'gitcompare' && <GitCompare appTheme={theme} />}
              {activeTool === 'qrcode' && <QrGenerator />}
              {activeTool === 'converter' && <FileConverter />}
            </Suspense>
          </ToolWorkspace>
        </Suspense>
      )}
    </div>
  )
}
