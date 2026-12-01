import { useEffect, useRef, useState } from 'react'

const KEYGEN_PHRASES = [
  'v9#K!m2$pQ7@xR4z',
  'API_KEY=9fA2c8E1b0d4',
  'DB_PASS=xT7!qL9#wP2$',
  'JWT_SECRET=7d4e9a1f3c8b',
]

function CursorPill({ label, color, className }) {
  return (
    <div aria-hidden="true" className={`hub-cursor-pill ${className}`}>
      <svg width="12" height="12" viewBox="0 0 16 16" fill={color} className="hub-cursor-arrow">
        <path d="M2 1.5l11.5 5.2-5 1.8-2.3 5L2 1.5z" />
      </svg>
      <span className="hub-cursor-tag" style={{ backgroundColor: color }}>
        {label}
      </span>
    </div>
  )
}

function TypewriterKey({ active }) {
  const [phraseIdx, setPhraseIdx] = useState(0)
  const [text, setText] = useState(KEYGEN_PHRASES[0])
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (!active) {
      setText(KEYGEN_PHRASES[0])
      return undefined
    }
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
    if (prefersReduced) return undefined

    const current = KEYGEN_PHRASES[phraseIdx]
    let timer

    if (!deleting) {
      if (text.length < current.length) {
        timer = setTimeout(() => setText(current.slice(0, text.length + 1)), 60)
      } else {
        timer = setTimeout(() => setDeleting(true), 1700)
      }
    } else if (text.length > 0) {
      timer = setTimeout(() => setText(current.slice(0, text.length - 1)), 30)
    } else {
      setDeleting(false)
      setPhraseIdx((prev) => (prev + 1) % KEYGEN_PHRASES.length)
    }

    return () => clearTimeout(timer)
  }, [active, text, deleting, phraseIdx])

  return (
    <span className="artifact-typewriter">
      <span>{text}</span>
      {active && <span className="artifact-caret" />}
    </span>
  )
}

function KeygenArtifactCard({ theme, activeTypewriter }) {
  const isOcean = theme === 'ocean'
  return (
    <div className="artifact-card artifact-keygen">
      <div className="artifact-top">
        <span className="artifact-file">passgen.sec</span>
        <span className="artifact-pill">CRYPTO</span>
      </div>
      <h2 className="artifact-title">Senhas &amp; .ENV</h2>
      <div className="artifact-code-preview">
        <TypewriterKey active={isOcean && activeTypewriter} />
      </div>
      <div className="artifact-meter">
        <div className="artifact-meter-labels">
          <span>Entropia</span>
          <strong>128 bits</strong>
        </div>
        <div className="artifact-meter-track">
          <div className="artifact-meter-fill" style={{ width: '92%' }} />
        </div>
      </div>
      <div className="artifact-chips">
        <span>CSPRNG</span>
        <span>.ENV</span>
        <span>ENTROPIA</span>
      </div>
      {isOcean && <CursorPill label="128 bits" color="#0284c7" className="patrol-1" />}
    </div>
  )
}

function GitCompareArtifactCard({ theme }) {
  const isOcean = theme === 'ocean'
  return (
    <div className="artifact-card artifact-diff">
      <div className="artifact-top">
        <span className="artifact-file">MYERS O(ND)</span>
        <span className="artifact-pill">DIFF</span>
      </div>
      <h2 className="artifact-title">Git Code Compare</h2>
      <div className="artifact-diff-preview">
        <div className="artifact-diff-line is-del">
          <span>-</span>
          <code>const secret = &quot;12345&quot;</code>
        </div>
        <div className="artifact-diff-line is-add">
          <span>+</span>
          <code>const secret = cryptoKey()</code>
        </div>
        <div className="artifact-diff-line is-eq">
          <span> </span>
          <code>export default secret</code>
        </div>
      </div>
      <div className="artifact-diff-stats">
        <span className="stat-plus">+14</span>
        <span className="stat-minus">-6</span>
        <span className="stat-muted">.patch</span>
      </div>
      {isOcean && <CursorPill label="2 hunks" color="#0891b2" className="patrol-2" />}
    </div>
  )
}

function OpenSshArtifactCard({ theme }) {
  const isOcean = theme === 'ocean'
  return (
    <div className="artifact-card artifact-ssh">
      <div className="artifact-chrome">
        <div className="artifact-dots">
          <i className="dot-r" />
          <i className="dot-y" />
          <i className="dot-g" />
        </div>
        <span className="artifact-chrome-title">id_ed25519.pub</span>
      </div>
      <div className="artifact-ssh-body">
        <h2 className="artifact-title">Chaves OpenSSH</h2>
        <div className="artifact-ssh-fp">SHA256:k9X2mQ7vP4zR8nL1...</div>
        <pre className="artifact-randomart" aria-hidden="true">
{`+---[ED25519]----+
|  .o+o.  .      |
|  .=o+. + o     |
|   .=..= B .    |
+----[SHA256]----+`}
        </pre>
        <div className="artifact-chips">
          <span>Ed25519</span>
          <span>RSA-4096</span>
          <span>ECDSA</span>
        </div>
      </div>
      {isOcean && <CursorPill label="WebCrypto" color="#0369a1" className="patrol-3" />}
    </div>
  )
}

function QrArtifactCard({ theme }) {
  const isOcean = theme === 'ocean'
  return (
    <div className="artifact-card artifact-qr">
      <div className="artifact-top">
        <span className="artifact-file">ISO 18004</span>
        <span className="artifact-pill">VETORIAL</span>
      </div>
      <div className="artifact-qr-row">
        <svg viewBox="0 0 64 64" className="artifact-qr-svg" aria-hidden="true">
          <rect x="2" y="2" width="18" height="18" rx="3" fill="none" stroke="currentColor" strokeWidth="3.5" />
          <rect x="7" y="7" width="8" height="8" rx="1.5" fill="currentColor" />
          <rect x="44" y="2" width="18" height="18" rx="3" fill="none" stroke="currentColor" strokeWidth="3.5" />
          <rect x="49" y="7" width="8" height="8" rx="1.5" fill="currentColor" />
          <rect x="2" y="44" width="18" height="18" rx="3" fill="none" stroke="currentColor" strokeWidth="3.5" />
          <rect x="7" y="49" width="8" height="8" rx="1.5" fill="currentColor" />
          <rect x="26" y="6" width="5" height="5" fill="currentColor" />
          <rect x="34" y="10" width="5" height="5" fill="currentColor" />
          <rect x="26" y="26" width="12" height="12" rx="2.5" fill="var(--accent)" />
          <rect x="6" y="28" width="6" height="6" fill="currentColor" />
          <rect x="14" y="34" width="6" height="6" fill="currentColor" />
          <rect x="44" y="28" width="6" height="6" fill="currentColor" />
          <rect x="52" y="36" width="8" height="8" fill="currentColor" />
          <rect x="28" y="46" width="7" height="7" fill="currentColor" />
          <rect x="42" y="48" width="6" height="6" fill="currentColor" />
          <rect x="52" y="52" width="8" height="8" fill="currentColor" />
        </svg>
        <div className="artifact-qr-info">
          <h2 className="artifact-title">QR Code Studio</h2>
          <p className="artifact-qr-sub">Logo central, estilos &amp; Reed-Solomon</p>
        </div>
      </div>
      <div className="artifact-chips">
        <span>SVG</span>
        <span>PNG 4K</span>
        <span>HTML</span>
      </div>
      {isOcean && <CursorPill label="4K HD" color="#06b6d4" className="patrol-4" />}
    </div>
  )
}

const HUB_SLOTS = [
  {
    id: 'keygen-pw',
    tool: 'keygen',
    keygenTab: 'password',
    ariaLabel: 'Abrir Gerador de Senhas e .ENV',
    slotClass: 'slot-tl',
    tilt: -3,
    depth: 1.2,
    floatClass: 'ocean-float-slow',
    Card: KeygenArtifactCard,
  },
  {
    id: 'gitcompare',
    tool: 'gitcompare',
    keygenTab: null,
    ariaLabel: 'Abrir Git Code Compare',
    slotClass: 'slot-tr',
    tilt: 3.5,
    depth: 1.0,
    floatClass: 'ocean-float-alt',
    Card: GitCompareArtifactCard,
  },
  {
    id: 'keygen-ssh',
    tool: 'keygen',
    keygenTab: 'openssh',
    ariaLabel: 'Abrir Gerador de Chaves OpenSSH',
    slotClass: 'slot-bl',
    tilt: 2.5,
    depth: 1.35,
    floatClass: 'ocean-float-alt',
    Card: OpenSshArtifactCard,
  },
  {
    id: 'qrcode',
    tool: 'qrcode',
    keygenTab: null,
    ariaLabel: 'Abrir QR Code Studio',
    slotClass: 'slot-br',
    tilt: -3.5,
    depth: 1.15,
    floatClass: 'ocean-float-slow',
    Card: QrArtifactCard,
  },
]

function DesktopHubSlot({ slot, parallax, theme, onSelect, isDimmed, activeTypewriter }) {
  const parallaxRef = useRef(null)
  const isOcean = theme === 'ocean'

  useEffect(() => {
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
    const mqDesktop = window.matchMedia?.('(min-width: 1024px)')
    let unsubscribe = null

    const sync = () => {
      const isDesktop = mqDesktop ? mqDesktop.matches : true
      if (isOcean && isDesktop && !prefersReduced) {
        if (!unsubscribe) {
          unsubscribe = parallax.subscribe((px, py) => {
            if (!parallaxRef.current) return
            const dx = px * slot.depth * 18
            const dy = py * slot.depth * 14
            const rx = -py * 4.2
            const ry = px * 5.2
            parallaxRef.current.style.transform = `perspective(900px) translate3d(${dx.toFixed(
              2
            )}px, ${dy.toFixed(2)}px, 0) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`
          })
        }
      } else {
        if (unsubscribe) {
          unsubscribe()
          unsubscribe = null
        }
        if (parallaxRef.current) {
          parallaxRef.current.style.transform = 'none'
        }
      }
    }

    sync()
    mqDesktop?.addEventListener?.('change', sync)
    return () => {
      mqDesktop?.removeEventListener?.('change', sync)
      if (unsubscribe) unsubscribe()
    }
  }, [parallax, slot.depth, isOcean])

  const { Card } = slot

  return (
    <div className={`hub-slot ${slot.slotClass} ${isDimmed ? 'is-dimmed' : ''}`}>
      <div ref={parallaxRef} className="hub-slot-parallax">
        <div className={isOcean ? slot.floatClass : ''}>
          <button
            type="button"
            onClick={() => onSelect(slot.tool, slot.keygenTab)}
            aria-label={slot.ariaLabel}
            style={{ transform: isOcean ? `rotate(${slot.tilt}deg)` : 'none' }}
            className="hub-slot-btn"
          >
            <Card theme={theme} activeTypewriter={activeTypewriter} />
          </button>
        </div>
      </div>
    </div>
  )
}

export default function HubCards({ parallax, theme, onSelect, isDimmed }) {
  const [isDesktop, setIsDesktop] = useState(null)

  useEffect(() => {
    const mqDesktop = window.matchMedia?.('(min-width: 1024px)')
    const sync = () => setIsDesktop(mqDesktop ? mqDesktop.matches : true)
    sync()
    mqDesktop?.addEventListener?.('change', sync)
    return () => mqDesktop?.removeEventListener?.('change', sync)
  }, [])

  return (
    <>
      {HUB_SLOTS.map((slot) => (
        <DesktopHubSlot
          key={slot.id}
          slot={slot}
          parallax={parallax}
          theme={theme}
          onSelect={onSelect}
          isDimmed={isDimmed}
          activeTypewriter={isDesktop === true && !isDimmed}
        />
      ))}

      <div className="hub-mobile-grid">
        {HUB_SLOTS.map(({ id, tool, keygenTab, ariaLabel, Card }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(tool, keygenTab)}
            aria-label={ariaLabel}
            className="hub-mobile-btn"
          >
            <Card theme={theme} activeTypewriter={isDesktop === false && !isDimmed} />
          </button>
        ))}
      </div>
    </>
  )
}
