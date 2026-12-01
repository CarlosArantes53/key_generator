import { useEffect, useMemo, useRef } from 'react'

/**
 * On-demand pointer parallax engine (desktop fine-pointer only).
 * Runs RAF only while converging toward the pointer target and stops automatically at rest.
 */
export default function useParallax(enabled = true) {
  const coordsRef = useRef({ x: 0, y: 0 })
  const targetRef = useRef({ x: 0, y: 0 })
  const subscribersRef = useRef(new Set())
  const loopControlRef = useRef({ start: () => {}, stop: () => {} })

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    const desktopFine =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(pointer: fine) and (min-width: 1024px)')?.matches

    if (!enabled || prefersReduced || !desktopFine) {
      coordsRef.current = { x: 0, y: 0 }
      targetRef.current = { x: 0, y: 0 }
      subscribersRef.current.forEach((cb) => cb(0, 0))
      loopControlRef.current = { start: () => {}, stop: () => {} }
      return undefined
    }

    let rafId = null

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const tick = () => {
      if (subscribersRef.current.size === 0 || document.hidden) {
        rafId = null
        return
      }

      const dx = targetRef.current.x - coordsRef.current.x
      const dy = targetRef.current.y - coordsRef.current.y

      if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002) {
        coordsRef.current.x = targetRef.current.x
        coordsRef.current.y = targetRef.current.y
        subscribersRef.current.forEach((cb) => cb(coordsRef.current.x, coordsRef.current.y))
        rafId = null
        return
      }

      const ease = 0.12
      coordsRef.current.x += dx * ease
      coordsRef.current.y += dy * ease
      subscribersRef.current.forEach((cb) => cb(coordsRef.current.x, coordsRef.current.y))
      rafId = requestAnimationFrame(tick)
    }

    const startLoop = () => {
      if (rafId !== null || document.hidden || subscribersRef.current.size === 0) return
      rafId = requestAnimationFrame(tick)
    }

    loopControlRef.current = { start: startLoop, stop: stopLoop }

    const onPointerMove = (e) => {
      const vw = window.innerWidth || 1
      const vh = window.innerHeight || 1
      const nx = (e.clientX / vw) * 2 - 1
      const ny = (e.clientY / vh) * 2 - 1
      targetRef.current.x = Math.max(-1, Math.min(1, nx))
      targetRef.current.y = Math.max(-1, Math.min(1, ny))
      startLoop()
    }

    const onPointerLeave = () => {
      targetRef.current.x = 0
      targetRef.current.y = 0
      startLoop()
    }

    const onVisibilityChange = () => {
      if (document.hidden) stopLoop()
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('mouseleave', onPointerLeave)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      stopLoop()
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('mouseleave', onPointerLeave)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [enabled])

  return useMemo(
    () => ({
      coordsRef,
      subscribe(cb) {
        subscribersRef.current.add(cb)
        return () => {
          subscribersRef.current.delete(cb)
          if (subscribersRef.current.size === 0) {
            loopControlRef.current.stop()
          }
        }
      },
    }),
    []
  )
}
