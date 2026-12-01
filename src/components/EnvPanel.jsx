import { ENV_FORMATS } from '../utils/constants'

const COUNT_OPTIONS = [1, 3, 5]

export default function EnvPanel({ active, options, onChange }) {
  const { prefix, length, format, count } = options

  return (
    <div id="tab-env" role="tabpanel" className={`panel ${active ? 'active' : ''}`}>
      <div className="field">
        <label htmlFor="env-prefix-input">Prefixo da variável (ex: DB_PASSWORD)</label>
        <div className="env-field">
          <input
            id="env-prefix-input"
            type="text"
            placeholder="MY_SECRET_KEY"
            value={prefix}
            onChange={(e) => onChange({ ...options, prefix: e.target.value })}
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="env-length-range">
          Comprimento do valor: <span>{length}</span>
        </label>
        <input
          id="env-length-range"
          type="range"
          min="16"
          max="128"
          value={length}
          onChange={(e) => onChange({ ...options, length: parseInt(e.target.value, 10) })}
        />
      </div>

      <div className="field">
        <span className="field-label">Formato de saída:</span>
        <div className="count-btns">
          {ENV_FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              className={`count-btn ${format === f.value ? 'active' : ''}`}
              aria-pressed={format === f.value}
              onClick={() => onChange({ ...options, format: f.value })}
            >
              {f.label}
            </button>
          ))}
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
