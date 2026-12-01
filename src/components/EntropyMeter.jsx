import { useState } from 'react'
import {
  charsetSize,
  estimateEntropy,
  estimateCrackTime,
  entropyLevel,
  BAR_COLORS,
} from '../utils/entropy'

export default function EntropyMeter() {
  const [pw, setPw] = useState('')

  const visible = pw.length > 0
  const ent = visible ? estimateEntropy(pw) : 0
  const info = visible ? entropyLevel(ent) : null
  const pct = visible ? Math.min(100, info.pct) : 0
  const cs = visible ? charsetSize(pw) : 0
  const crackTime = visible ? estimateCrackTime(ent) : '—'

  return (
    <div className="card meter-card">
      <div className="section-title">// verificar entropia de uma senha</div>
      <div className="meter-input-row">
        <label htmlFor="entropy-meter-input" className="sr-only">
          Digite ou cole uma senha para análise de entropia
        </label>
        <input
          id="entropy-meter-input"
          className="meter-input"
          type="text"
          placeholder="Digite ou cole uma senha para análise em tempo real..."
          value={pw}
          onChange={(e) => setPw(e.target.value)}
        />
        {pw.length > 0 && (
          <button
            type="button"
            className="btn-check"
            onClick={() => setPw('')}
            aria-label="Limpar senha analisada"
          >
            LIMPAR
          </button>
        )}
      </div>

      <div className={`meter-result ${visible ? 'visible' : ''}`} aria-live="polite">
        <div className="entropy-bar-wrap">
          <div
            className="entropy-bar"
            style={{ width: `${pct}%`, background: visible ? BAR_COLORS[info.cls] : undefined }}
          />
        </div>
        <div className="meter-stats">
          <span>
            Entropia: <strong>{visible ? ent : '—'}</strong> bits
          </span>
          <span>
            Charset: <strong>{visible ? cs : '—'}</strong>
          </span>
          <span>
            Tamanho: <strong>{visible ? pw.length : '—'}</strong>
          </span>
          <span>
            Tempo (10B/s): <strong>{crackTime}</strong>
          </span>
        </div>
        {visible && (
          <div className={`strength-label entropy-badge ${info.cls}`}>{info.label}</div>
        )}
      </div>
    </div>
  )
}
