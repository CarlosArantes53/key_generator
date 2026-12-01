import { useEffect, useMemo, useRef } from 'react'

/**
 * Smooth 60fps pointer parallax engine with idle ambient drift.
 * Active only when `enabled` is true (Ocean mode); in Ground mode, resets
 * immediately to (0, 0) and stops the RAF loop.
 */
export default function useParallax(enabled = true) {
  const coordsRef = useRef({ x: 0, y: 0 })
  const targetRef = useRef({ x: 0, y: 0 })
  const subscribersRef = useRef(new Set())
  const lastPointerAtRef = useRef(0)
  const loopControlRef = useRef({ start: () => {}, stop: () => {} })

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches

    if (!enabled || prefersReduced) {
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

    const tick = (now) => {
      if (subscribersRef.current.size === 0 || document.hidden) {
        rafId = null
        return
      }

      const idleElapsed = now - lastPointerAtRef.current
      const isIdle = lastPointerAtRef.current === 0 || idleElapsed > 3200

      let desiredX = targetRef.current.x
      let desiredY = targetRef.current.y

      if (isIdle) {
        const t = now * 0.001
        desiredX = Math.sin(t * 0.42) * 0.22
        desiredY = Math.cos(t * 0.31) * 0.16
      }

      const ease = 0.075
      coordsRef.current.x += (desiredX - coordsRef.current.x) * ease
      coordsRef.current.y += (desiredY - coordsRef.current.y) * ease

      const { x, y } = coordsRef.current
      subscribersRef.current.forEach((cb) => cb(x, y))

      rafId = requestAnimationFrame(tick)
    }

    const startLoop = () => {
      if (rafId !== null || document.hidden || subscribersRef.current.size === 0) {
        return
      }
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
      lastPointerAtRef.current = performance.now()
    }

    const onPointerLeave = () => {
      targetRef.current.x = 0
      targetRef.current.y = 0
      lastPointerAtRef.current = 0
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop()
      } else {
        startLoop()
      }
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('mouseleave', onPointerLeave)
    document.addEventListener('visibilitychange', onVisibilityChange)

    startLoop()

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
        loopControlRef.current.start()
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
