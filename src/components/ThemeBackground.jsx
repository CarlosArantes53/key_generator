import { useEffect, useRef, useState } from 'react'

function isWebGlEligible() {
  if (typeof window === 'undefined') return false
  const desktopFine = window.matchMedia?.('(pointer: fine) and (min-width: 1024px)')?.matches ?? false
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
  const saveData = Boolean(navigator.connection?.saveData)
  const cores = navigator.hardwareConcurrency ?? 4
  return desktopFine && !reducedMotion && !saveData && cores >= 4
}

export default function ThemeBackground({ theme, paused = false }) {
  const canvasRef = useRef(null)
  const fluidRef = useRef(null)
  const [canvasActive, setCanvasActive] = useState(false)

  useEffect(() => {
    if (theme !== 'ocean') {
      const handle = fluidRef.current
      fluidRef.current = null
      if (handle) {
        setTimeout(() => handle.destroy?.(), 0)
      }
      setCanvasActive(false)
      return undefined
    }

    if (!isWebGlEligible()) return undefined

    let cancelled = false

    const activateFluid = () => {
      if (cancelled || fluidRef.current) return
      setCanvasActive(true)
    }

    const onFirstPointer = () => {
      if (!paused) activateFluid()
    }

    window.addEventListener('pointermove', onFirstPointer, { once: true, passive: true })
    return () => {
      cancelled = true
      window.removeEventListener('pointermove', onFirstPointer)
    }
  }, [theme, paused])

  useEffect(() => {
    if (theme !== 'ocean' || !canvasActive || !canvasRef.current || fluidRef.current) {
      return undefined
    }

    let disposed = false
    import('../utils/oceanFluid')
      .then(({ initOceanFluid }) => {
        if (disposed || !canvasRef.current) return
        const handle = initOceanFluid(canvasRef.current)
        if (!handle) {
          setCanvasActive(false)
          return
        }
        fluidRef.current = handle
        if (paused) handle.setPaused(true)
      })
      .catch(() => {
        if (!disposed) setCanvasActive(false)
      })

    return () => {
      disposed = true
    }
  }, [theme, canvasActive, paused])

  useEffect(() => {
    fluidRef.current?.setPaused?.(paused || theme !== 'ocean')
  }, [paused, theme])

  useEffect(() => {
    return () => {
      const handle = fluidRef.current
      fluidRef.current = null
      handle?.destroy?.()
    }
  }, [])

  if (theme === 'ocean') {
    return (
      <div className={`theme-bg theme-bg-ocean ${paused ? 'is-paused' : ''}`} aria-hidden="true">
        <div className="ocean-mesh-blob blob-1" />
        <div className="ocean-mesh-blob blob-2" />
        <div className="ocean-mesh-blob blob-3" />
        {canvasActive && <canvas ref={canvasRef} className="ocean-fluid-canvas" />}
      </div>
    )
  }

  return (
    <div className="theme-bg theme-bg-ground" aria-hidden="true">
      <svg className="ground-grid-svg" width="100%" height="100%">
        <defs>
          <pattern id="ground-arch-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#2d2118" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#ground-arch-grid)" />
      </svg>
      <svg className="ground-strata-svg" viewBox="0 0 1440 340" preserveAspectRatio="none">
        <path
          d="M0,190 L240,165 L520,205 L820,150 L1140,185 L1440,145 L1440,340 L0,340 Z"
          fill="#2a1f16"
          stroke="#4d3a2b"
          strokeWidth="2"
        />
        <path
          d="M0,232 L300,210 L620,248 L960,202 L1260,235 L1440,212 L1440,340 L0,340 Z"
          fill="#203120"
          stroke="#3e663d"
          strokeWidth="2"
        />
        <path
          d="M0,278 L360,262 L740,290 L1080,256 L1440,278 L1440,340 L0,340 Z"
          fill="#1b130e"
          stroke="#4d3a2b"
          strokeWidth="2"
        />
        <rect
          x="0"
          y="314"
          width="1440"
          height="26"
          fill="#283d27"
          stroke="#4c8c4a"
          strokeWidth="2"
        />
      </svg>
    </div>
  )
}
