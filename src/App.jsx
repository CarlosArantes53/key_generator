import { useCallback, useEffect, useRef, useState } from 'react'
import ThemeBackground from './components/ThemeBackground'
import SideRail from './components/SideRail'
import ThemeSwitch from './components/ThemeSwitch'
import HubCards from './components/HubCards'
import OceanCursorBadge from './components/OceanCursorBadge'
import ToolWorkspace from './components/ToolWorkspace'
import GeneratorCard from './components/GeneratorCard'
import OutputCard from './components/OutputCard'
import SshOutputCard from './components/SshOutputCard'
import EntropyMeter from './components/EntropyMeter'
import EntropyTable from './components/EntropyTable'
import GitCompare from './components/GitCompare'
import QrGenerator from './components/QrGenerator'
import useParallax from './hooks/useParallax'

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

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme)
  const [activeTool, setActiveTool] = useState(null)
  const [keygenTab, setKeygenTab] = useState('password')
  const [results, setResults] = useState([])
  const [sshResult, setSshResult] = useState(null)

  const isOcean = theme === 'ocean'
  const hasWorkspace = activeTool !== null
  const parallax = useParallax(isOcean && !hasWorkspace)
  const heroParallaxRef = useRef(null)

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

  const handleNavigate = useCallback((tool, subTab = null) => {
    setActiveTool(tool)
    if (tool === 'keygen' && subTab) {
      setKeygenTab(subTab)
    }
  }, [])

  return (
    <div className={`app-shell ${isOcean ? 'theme-ocean' : 'theme-ground'}`}>
      <ThemeBackground theme={theme} />

      <SideRail
        activeTool={activeTool}
        keygenTab={keygenTab}
        onNavigate={handleNavigate}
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
            Senhas criptográficas com análise de entropia, chaves OpenSSH, comparador Git Myers Diff e QR Code Studio vetorial.
          </p>

          <div className="hub-ctas">
            <button
              type="button"
              className="hub-cta-primary"
              onClick={() => handleNavigate('keygen', 'password')}
            >
              Gerar chaves
            </button>
            <button
              type="button"
              className="hub-cta-secondary"
              onClick={() => handleNavigate('gitcompare')}
            >
              Git Compare
            </button>
            <button
              type="button"
              className="hub-cta-secondary"
              onClick={() => handleNavigate('qrcode')}
            >
              QR Studio
            </button>
          </div>

          <p className="hub-hint">
            Clique em qualquer módulo ao redor ou navegue pela barra lateral
          </p>
        </div>

        <HubCards
          parallax={parallax}
          theme={theme}
          onSelect={handleNavigate}
          isDimmed={hasWorkspace}
        />
      </main>

      <OceanCursorBadge theme={theme} hidden={hasWorkspace} />

      <ToolWorkspace
        activeTool={activeTool}
        keygenTab={keygenTab}
        onNavigate={handleNavigate}
        onClose={() => setActiveTool(null)}
      >
        {activeTool === 'keygen' && (
          <div className="ws-keygen-stack">
            <GeneratorCard
              activeTab={keygenTab}
              onResults={setResults}
              onSshResult={setSshResult}
              onTabChange={setKeygenTab}
            />
            <OutputCard results={results} />
            <SshOutputCard result={sshResult} />
            {keygenTab !== 'openssh' && (
              <>
                <EntropyMeter />
                <EntropyTable />
              </>
            )}
          </div>
        )}

        {activeTool === 'gitcompare' && <GitCompare appTheme={theme} />}

        {activeTool === 'qrcode' && <QrGenerator />}
      </ToolWorkspace>
    </div>
  )
}
