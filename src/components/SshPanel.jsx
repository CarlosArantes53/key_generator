import { SSH_ALGORITHMS } from '../utils/openssh'

function getCliCommand(algorithm, comment) {
  const cFlag = comment.trim() ? ` -C "${comment.trim().replace(/"/g, '\\"')}"` : ''
  if (algorithm === 'ed25519') return `ssh-keygen -t ed25519${cFlag}`
  if (algorithm === 'rsa-4096') return `ssh-keygen -t rsa -b 4096${cFlag}`
  if (algorithm === 'rsa-2048') return `ssh-keygen -t rsa -b 2048${cFlag}`
  if (algorithm === 'ecdsa-p256') return `ssh-keygen -t ecdsa -b 256${cFlag}`
  if (algorithm === 'ecdsa-p384') return `ssh-keygen -t ecdsa -b 384${cFlag}`
  if (algorithm === 'ecdsa-p521') return `ssh-keygen -t ecdsa -b 521${cFlag}`
  return `ssh-keygen -t ed25519${cFlag}`
}

export default function SshPanel({ active, options, onChange }) {
  const { algorithm, comment } = options
  const currentAlg = SSH_ALGORITHMS.find((a) => a.id === algorithm) || SSH_ALGORITHMS[0]
  const cliEquivalent = getCliCommand(algorithm, comment)

  return (
    <div id="tab-openssh" role="tabpanel" className={`panel ${active ? 'active' : ''}`}>
      <div className="field">
        <span className="field-label">
          Algoritmo &amp; Tamanho: <span>{currentAlg.label}</span>
        </span>
        <div className="ssh-alg-grid">
          {SSH_ALGORITHMS.map((alg) => (
            <button
              key={alg.id}
              type="button"
              className={`ssh-alg-btn ${algorithm === alg.id ? 'active' : ''}`}
              aria-pressed={algorithm === alg.id}
              onClick={() => onChange({ ...options, algorithm: alg.id })}
            >
              <span className="ssh-alg-name">{alg.label}</span>
              <span className="ssh-alg-badge">{alg.badge}</span>
            </button>
          ))}
        </div>
        <p className="ssh-alg-desc">{currentAlg.desc}</p>
      </div>

      <div className="field">
        <label htmlFor="ssh-comment-input">Comentário da chave (opcional, ex: user@host)</label>
        <div className="env-field">
          <input
            id="ssh-comment-input"
            type="text"
            placeholder="dev@workstation"
            value={comment}
            onChange={(e) => onChange({ ...options, comment: e.target.value })}
          />
        </div>
      </div>

      <div className="ssh-cli-hint">
        <span className="ssh-cli-label">Equivalente CLI:</span>
        <code>{cliEquivalent}</code>
      </div>

      <div className="ssh-local-notice">
        🔒 Gerado 100% no seu navegador via <strong>Web Crypto API</strong> — a chave privada nunca trafega pela rede.
      </div>
    </div>
  )
}
