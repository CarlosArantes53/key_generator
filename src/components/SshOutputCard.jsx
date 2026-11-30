import { useEffect, useRef, useState } from 'react'
import { useClipboard } from '../hooks/useClipboard'

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export default function SshOutputCard({ result }) {
  const cardRef = useRef(null)
  const [hidePrivate, setHidePrivate] = useState(false)
  const pubClip = useClipboard(1800)
  const privClip = useClipboard(1800)
  const fpClip = useClipboard(1800)

  useEffect(() => {
    if (result) {
      cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [result])

  if (!result) return null

  const { keyType, bits, filename, publicKey, privateKey, fingerprint, randomArt } = result
  const pubFilename = `${filename}.pub`

  return (
    <div className="card ssh-output-card" ref={cardRef}>
      <div className="ssh-output-header">
        <div className="section-title" style={{ marginBottom: 0 }}>// par de chaves openssh</div>
        <span className="entropy-badge lvl-excellent">
          {keyType} · {bits} bits
        </span>
      </div>

      {/* Chave Pública */}
      <div className="ssh-block">
        <div className="ssh-block-bar">
          <div className="ssh-block-title">
            <span className="ssh-dot pub"></span>
            Chave Pública <code>({pubFilename})</code>
          </div>
          <div className="ssh-actions">
            <button
              type="button"
              className={`ssh-action-btn ${pubClip.copied ? 'copied' : ''}`}
              onClick={() => pubClip.copy(publicKey)}
            >
              {pubClip.copied ? '✓ Copiada' : '⧉ Copiar .pub'}
            </button>
            <button
              type="button"
              className="ssh-action-btn"
              onClick={() => downloadTextFile(pubFilename, publicKey + '\n')}
            >
              ⬇ Baixar
            </button>
          </div>
        </div>
        <pre className="ssh-code ssh-code-pub">{publicKey}</pre>
        <div className="ssh-hint">
          Adicione em <code>~/.ssh/authorized_keys</code> no servidor ou nas configurações SSH do GitHub / GitLab.
        </div>
      </div>

      {/* Chave Privada */}
      <div className="ssh-block">
        <div className="ssh-block-bar">
          <div className="ssh-block-title">
            <span className="ssh-dot priv"></span>
            Chave Privada <code>({filename})</code>
          </div>
          <div className="ssh-actions">
            <button
              type="button"
              className="ssh-action-btn"
              onClick={() => setHidePrivate(v => !v)}
            >
              {hidePrivate ? '👁 Mostrar' : '🙈 Ocultar'}
            </button>
            <button
              type="button"
              className={`ssh-action-btn ${privClip.copied ? 'copied' : ''}`}
              onClick={() => privClip.copy(privateKey)}
            >
              {privClip.copied ? '✓ Copiada' : '⧉ Copiar Privada'}
            </button>
            <button
              type="button"
              className="ssh-action-btn"
              onClick={() => downloadTextFile(filename, privateKey)}
            >
              ⬇ Baixar
            </button>
          </div>
        </div>
        <pre className={`ssh-code ssh-code-priv ${hidePrivate ? 'is-blurred' : ''}`}>
          {privateKey}
        </pre>
        <div className="ssh-hint">
          Salve em <code>~/.ssh/{filename}</code> e aplique permissão restrita: <code>chmod 600 ~/.ssh/{filename}</code>
        </div>
      </div>

      {/* Fingerprint & Randomart */}
      <div className="ssh-meta-grid">
        <div className="ssh-fp-box">
          <div className="ssh-block-bar">
            <span className="ssh-block-title">Fingerprint SHA-256</span>
            <button
              type="button"
              className={`ssh-action-btn ${fpClip.copied ? 'copied' : ''}`}
              onClick={() => fpClip.copy(fingerprint)}
            >
              {fpClip.copied ? '✓' : '⧉'}
            </button>
          </div>
          <div className="ssh-fp-value">{fingerprint}</div>
        </div>

        <div className="ssh-art-box">
          <pre className="ssh-randomart">{randomArt}</pre>
        </div>
      </div>
    </div>
  )
}
