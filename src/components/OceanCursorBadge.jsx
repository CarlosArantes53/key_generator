import { useEffect, useRef, useState } from 'react'

export default function OceanCursorBadge({ theme, hidden }) {
  const badgeRef = useRef(null)
  const [visible, setVisible] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const pointerRef = useRef({ x: -200, y: -200 })
  const currentRef = useRef({ x: -200, y: -200 })
  const overInteractiveRef = useRef(false)
  const insideRef = useRef(false)
  const hiddenRef = useRef(hidden)
  const startAnimRef = useRef(() => {})

  useEffect(() => {
    hiddenRef.current = hidden
    if (hidden || theme !== 'ocean') {
      setVisible(false)
    } else if (insideRef.current && !overInteractiveRef.current) {
      setVisible(true)
      startAnimRef.current()
    }
  }, [hidden, theme])

  useEffect(() => {
    if (theme !== 'ocean') {
      setEnabled(false)
      setVisible(false)
      return undefined
    }

    const finePointer = window.matchMedia?.('(pointer: fine)')?.matches
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    if (!finePointer || reducedMotion) {
      setEnabled(false)
      return undefined
    }
    setEnabled(true)

    let rafId = null

    const stopAnimate = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const animate = () => {
      if (hiddenRef.current || document.hidden || !insideRef.current) {
        rafId = null
        return
      }
      const dx = pointerRef.current.x - currentRef.current.x
      const dy = pointerRef.current.y - currentRef.current.y
      currentRef.current.x += dx * 0.18
      currentRef.current.y += dy * 0.18

      if (badgeRef.current) {
        badgeRef.current.style.transform = `translate3d(${(currentRef.current.x + 18).toFixed(1)}px, ${(
          currentRef.current.y + 18
        ).toFixed(1)}px, 0)`
      }

      if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) {
        rafId = null
        return
      }
      rafId = requestAnimationFrame(animate)
    }

    const startAnimate = () => {
      if (rafId === null && !hiddenRef.current && !document.hidden && insideRef.current) {
        rafId = requestAnimationFrame(animate)
      }
    }
    startAnimRef.current = startAnimate

    const onMove = (e) => {
      pointerRef.current = { x: e.clientX, y: e.clientY }
      if (!insideRef.current) {
        currentRef.current = { x: e.clientX, y: e.clientY }
      }
      insideRef.current = true
      const interactive = e.target?.closest?.(
        'button, a, input, textarea, select, [role="button"], [role="switch"]'
      )
      overInteractiveRef.current = Boolean(interactive)
      setVisible(!overInteractiveRef.current && !hiddenRef.current)
      startAnimate()
    }

    const onLeave = () => {
      insideRef.current = false
      setVisible(false)
      stopAnimate()
    }

    const onVisibilityChange = () => {
      if (document.hidden) stopAnimate()
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('mouseleave', onLeave)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      stopAnimate()
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('mouseleave', onLeave)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [theme])

  if (theme !== 'ocean' || !enabled) return null

  return (
    <div
      ref={badgeRef}
      aria-hidden="true"
      className={`ocean-cursor-badge ${visible ? 'is-visible' : ''}`}
    >
      <span className="ocean-cursor-dot" />
      <span>Você</span>
    </div>
  )
}
