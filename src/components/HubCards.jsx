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
  const [ready, setReady] = useState(false)
  const [phraseIdx, setPhraseIdx] = useState(0)
  const [text, setText] = useState(KEYGEN_PHRASES[0])
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (!active) {
      setReady(false)
      setText(KEYGEN_PHRASES[0])
      setDeleting(false)
      setPhraseIdx(0)
      return undefined
    }
    const id = setTimeout(() => setReady(true), 1800)
    return () => clearTimeout(id)
  }, [active])

  useEffect(() => {
    if (!active || !ready) return undefined
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
    if (prefersReduced) return undefined

    const current = KEYGEN_PHRASES[phraseIdx]
    let timer

    if (!deleting) {
      if (text.length < current.length) {
        timer = setTimeout(() => setText(current.slice(0, text.length + 1)), 65)
      } else {
        timer = setTimeout(() => setDeleting(true), 1800)
      }
    } else if (text.length > 0) {
      timer = setTimeout(() => setText(current.slice(0, text.length - 1)), 35)
    } else {
      setDeleting(false)
      setPhraseIdx((prev) => (prev + 1) % KEYGEN_PHRASES.length)
    }

    return () => clearTimeout(timer)
  }, [active, ready, text, deleting, phraseIdx])

  return (
    <span className={`artifact-typewriter-text ${active ? 'is-active' : ''}`}>
      {text || '\u00A0'}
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
      {isOcean && <CursorPill label="128 bits" color="#0369a1" className="patrol-1" />}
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
      {isOcean && <CursorPill label="2 hunks" color="#0e7490" className="patrol-2" />}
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
      {isOcean && <CursorPill label="WebCrypto" color="#075985" className="patrol-3" />}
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
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            d="M5 2h12a3 3 0 013 3v12a3 3 0 01-3 3H5a3 3 0 01-3-3V5a3 3 0 013-3z M47 2h12a3 3 0 013 3v12a3 3 0 01-3 3H47a3 3 0 01-3-3V5a3 3 0 013-3z M5 44h12a3 3 0 013 3v12a3 3 0 01-3 3H5a3 3 0 01-3-3V47a3 3 0 013-3z"
          />
          <path
            fill="currentColor"
            d="M8.5 7h5A1.5 1.5 0 0115 8.5v5a1.5 1.5 0 01-1.5 1.5h-5A1.5 1.5 0 017 13.5v-5A1.5 1.5 0 018.5 7z M50.5 7h5A1.5 1.5 0 0157 8.5v5a1.5 1.5 0 01-1.5 1.5h-5A1.5 1.5 0 0149 13.5v-5A1.5 1.5 0 0150.5 7z M8.5 49h5a1.5 1.5 0 011.5 1.5v5a1.5 1.5 0 01-1.5 1.5h-5A1.5 1.5 0 017 55.5v-5A1.5 1.5 0 018.5 49z M26 6h5v5h-5z M34 10h5v5h-5z M6 28h6v6H6z M14 34h6v6h-6z M44 28h6v6h-6z M52 36h8v8h-8z M28 46h7v7h-7z M42 48h6v6h-6z M52 52h8v8h-8z"
          />
          <rect x="26" y="26" width="12" height="12" rx="2.5" fill="var(--accent)" />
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
      {isOcean && <CursorPill label="4K HD" color="#0f766e" className="patrol-4" />}
    </div>
  )
}

const DOCUMENTS = { kind: 'documentos', formats: ['PDF', 'DOCX', 'EPUB', 'ODT'] }
const MODELS = { kind: 'modelos 3D', formats: ['STL', 'STEP', 'GLB', '3MF'] }

// A quantidade de cenas define os tempos de artifact-swap em animations.css
const CONVERSION_SCENES = [
  { ...DOCUMENTS, from: 'artigo.docx', to: 'artigo.pdf' },
  { ...MODELS, from: 'peca.step', to: 'peca.3mf' },
  { ...DOCUMENTS, from: 'livro.pdf', to: 'livro.epub' },
  { ...MODELS, from: 'vaso.stl', to: 'vaso.glb' },
]
const SCENE_SECONDS = 4

/** Mostra uma cena por vez no mesmo lugar, do tamanho da maior, para o cartão não pular. */
function SceneSwap({ children }) {
  return (
    <span className="artifact-swap">
      {CONVERSION_SCENES.map((scene, i) => (
        <span key={i} style={{ animationDelay: `${(i - CONVERSION_SCENES.length) * SCENE_SECONDS}s` }}>
          {children(scene)}
        </span>
      ))}
    </span>
  )
}

function ConverterArtifactCard({ theme }) {
  const isOcean = theme === 'ocean'
  return (
    <div className="artifact-card artifact-converter">
      <SceneSwap>
        {({ from, to }) => (
          <span className="artifact-top">
            <span className="artifact-file">{from}</span>
            <span className="artifact-converter-arrow">→</span>
            <span className="artifact-file">{to}</span>
          </span>
        )}
      </SceneSwap>
      <h2 className="artifact-title">
        Converter <SceneSwap>{({ kind }) => kind}</SceneSwap>
      </h2>
      <SceneSwap>
        {({ formats }) => (
          <span className="artifact-chips">
            {formats.map((format) => (
              <span key={format}>{format}</span>
            ))}
          </span>
        )}
      </SceneSwap>
      {isOcean && <CursorPill label="em lote" color="#0369a1" className="patrol-1" />}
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
  {
    id: 'converter',
    tool: 'converter',
    keygenTab: null,
    ariaLabel: 'Converter documentos e modelos 3D',
    slotClass: 'slot-bc',
    tilt: -1.5,
    depth: 1.1,
    floatClass: 'ocean-float-alt',
    Card: ConverterArtifactCard,
  },
]

function HubSlot({ slot, parallax, theme, isDesktop, onSelect, onPrefetch, isDimmed, activeTypewriter }) {
  const parallaxRef = useRef(null)
  const isOcean = theme === 'ocean'

  useEffect(() => {
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false

    if (!isOcean || !isDesktop || isDimmed || prefersReduced) {
      if (parallaxRef.current) {
        parallaxRef.current.style.transform = 'none'
      }
      return undefined
    }

    const unsubscribe = parallax.subscribe((px, py) => {
      if (!parallaxRef.current) return
      const dx = px * slot.depth * 18
      const dy = py * slot.depth * 14
      const rx = -py * 4.2
      const ry = px * 5.2
      parallaxRef.current.style.transform = `perspective(900px) translate3d(${dx.toFixed(
        2
      )}px, ${dy.toFixed(2)}px, 0) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`
    })

    return () => unsubscribe()
  }, [parallax, slot.depth, isOcean, isDesktop, isDimmed])

  const { Card } = slot
  const tiltTransform = isOcean && isDesktop ? `rotate(${slot.tilt}deg)` : 'none'

  return (
    <div className={`hub-slot ${slot.slotClass} ${isDimmed ? 'is-dimmed' : ''}`}>
      <div ref={parallaxRef} className="hub-slot-parallax">
        <div className={isOcean && isDesktop ? slot.floatClass : ''}>
          <button
            type="button"
            onClick={() => onSelect(slot.tool, slot.keygenTab)}
            onPointerEnter={() => onPrefetch?.(slot.tool)}
            onFocus={() => onPrefetch?.(slot.tool)}
            aria-label={slot.ariaLabel}
            style={{ transform: tiltTransform }}
            className="hub-slot-btn"
          >
            <Card theme={theme} activeTypewriter={activeTypewriter} />
          </button>
        </div>
      </div>
    </div>
  )
}

export default function HubCards({ parallax, theme, onSelect, onPrefetch, isDimmed }) {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia?.('(min-width: 1024px)')?.matches ?? false
      : false
  )

  useEffect(() => {
    const mqDesktop = window.matchMedia?.('(min-width: 1024px)')
    if (!mqDesktop) return undefined
    const sync = () => setIsDesktop(mqDesktop.matches)
    sync()
    mqDesktop.addEventListener?.('change', sync)
    return () => mqDesktop.removeEventListener?.('change', sync)
  }, [])

  return (
    <div className="hub-cards-layer">
      {HUB_SLOTS.map((slot) => (
        <HubSlot
          key={slot.id}
          slot={slot}
          parallax={parallax}
          theme={theme}
          isDesktop={isDesktop}
          onSelect={onSelect}
          onPrefetch={onPrefetch}
          isDimmed={isDimmed}
          activeTypewriter={!isDimmed}
        />
      ))}
    </div>
  )
}
