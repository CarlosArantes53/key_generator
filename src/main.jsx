import { render } from 'preact'
import App from './App'
import './index.css'

const FONT_URL =
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@700&display=swap'

function loadDeferredFonts() {
  if (typeof document === 'undefined') return
  if (document.querySelector(`link[href="${FONT_URL}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = FONT_URL
  document.head.appendChild(link)
}

function scheduleDeferredAssets() {
  const schedule = () => {
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(loadDeferredFonts, { timeout: 1200 })
    } else {
      setTimeout(loadDeferredFonts, 50)
    }
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(schedule)
  })

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener(
      'load',
      () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {})
      },
      { once: true }
    )
  }
}

render(<App />, document.getElementById('root'))
scheduleDeferredAssets()
