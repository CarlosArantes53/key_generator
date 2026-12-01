import { BAR_COLORS, entropyLevel, estimateCrackTime, estimateSpecEntropy } from '../utils/entropy'

const COUNT_OPTIONS = [1, 3, 5, 10]

export default function PasswordPanel({ active, options, onChange }) {
  const { length, lower, upper, digits, symbols, excludeAmbiguous, count } = options

  const toggle = (key) => onChange({ ...options, [key]: !options[key] })

  const estBits = estimateSpecEntropy({ length, lower, upper, digits, symbols, excludeAmbiguous })
  const estInfo = entropyLevel(estBits)
  const estPct = Math.min(100, estInfo.pct)
  const estTime = estimateCrackTime(estBits)

  return (
    <div id="tab-password" role="tabpanel" className={`panel ${active ? 'active' : ''}`}>
      <div className="field">
        <label htmlFor="pw-length-range">
          Comprimento: <span>{length}</span>
        </label>
        <input
          id="pw-length-range"
          type="range"
          min="8"
          max="64"
          value={length}
          onChange={(e) => onChange({ ...options, length: parseInt(e.target.value, 10) })}
        />
      </div>

      <div className="field">
        <span className="field-label">Caracteres incluídos:</span>
        <div className="checks">
          <label className="check-label" htmlFor="pw-opt-lower">
            <input
              id="pw-opt-lower"
              type="checkbox"
              checked={lower}
              onChange={() => toggle('lower')}
            />
            <span className="check-box" aria-hidden="true" />
            Minúsculas (a-z)
          </label>
          <label className="check-label" htmlFor="pw-opt-upper">
            <input
              id="pw-opt-upper"
              type="checkbox"
              checked={upper}
              onChange={() => toggle('upper')}
            />
            <span className="check-box" aria-hidden="true" />
            Maiúsculas (A-Z)
          </label>
          <label className="check-label" htmlFor="pw-opt-digits">
            <input
              id="pw-opt-digits"
              type="checkbox"
              checked={digits}
              onChange={() => toggle('digits')}
            />
            <span className="check-box" aria-hidden="true" />
            Números (0-9)
          </label>
          <label className="check-label" htmlFor="pw-opt-symbols">
            <input
              id="pw-opt-symbols"
              type="checkbox"
              checked={symbols}
              onChange={() => toggle('symbols')}
            />
            <span className="check-box" aria-hidden="true" />
            Símbolos (!@#…)
          </label>
          <label className="check-label check-label-wide" htmlFor="pw-opt-ambiguous">
            <input
              id="pw-opt-ambiguous"
              type="checkbox"
              checked={excludeAmbiguous}
              onChange={() => toggle('excludeAmbiguous')}
            />
            <span className="check-box" aria-hidden="true" />
            Excluir ambíguos (0 O 1 l I |)
          </label>
        </div>
      </div>

      <div className="live-preview-bar" aria-live="polite">
        <div className="live-preview-top">
          <span>
            Previsão: <strong>~{estBits} bits</strong> · {estTime}
          </span>
          <span className={`entropy-badge ${estInfo.cls}`}>{estInfo.label}</span>
        </div>
        <div className="live-preview-track" aria-hidden="true">
          <div
            className="live-preview-fill"
            style={{ width: `${estPct}%`, backgroundColor: BAR_COLORS[estInfo.cls] }}
          />
        </div>
      </div>

      <div className="field">
        <span className="field-label">Quantidade:</span>
        <div className="count-btns">
          {COUNT_OPTIONS.map((n) => (
            <button
              key={n}
              type="button"
              className={`count-btn ${count === n ? 'active' : ''}`}
              aria-pressed={count === n}
              onClick={() => onChange({ ...options, count: n })}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
