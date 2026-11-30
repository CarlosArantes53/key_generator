import { useEffect, useState } from 'react'
import Tabs from './Tabs'
import PasswordPanel from './PasswordPanel'
import EnvPanel from './EnvPanel'
import SshPanel from './SshPanel'
import { usePasswordGenerator } from '../hooks/usePasswordGenerator'
import { generateOpenSshKeyPair } from '../utils/openssh'

const DEFAULT_PW_OPTIONS = { length: 16, lower: true, upper: true, digits: true, symbols: true, count: 1 }
const DEFAULT_ENV_OPTIONS = { prefix: '', length: 32, format: 'bash', count: 1 }
const DEFAULT_SSH_OPTIONS = { algorithm: 'ed25519', comment: '' }

export default function GeneratorCard({ onResults, onSshResult, onTabChange }) {
  const [activeTab, setActiveTab] = useState('password')
  const [pwOptions, setPwOptions] = useState(DEFAULT_PW_OPTIONS)
  const [envOptions, setEnvOptions] = useState(DEFAULT_ENV_OPTIONS)
  const [sshOptions, setSshOptions] = useState(DEFAULT_SSH_OPTIONS)
  const [isGeneratingSsh, setIsGeneratingSsh] = useState(false)
  const [sshError, setSshError] = useState(null)
  const { results, generate, clear } = usePasswordGenerator(activeTab)

  useEffect(() => { onResults(results) }, [results, onResults])

  const switchTab = (tab) => {
    setActiveTab(tab)
    clear()
    setSshError(null)
    onSshResult?.(null)
    onTabChange?.(tab)
  }

  const handleGenerate = async () => {
    if (activeTab === 'openssh') {
      setIsGeneratingSsh(true)
      setSshError(null)
      try {
        const pair = await generateOpenSshKeyPair(sshOptions)
        onSshResult?.(pair)
      } catch (err) {
        setSshError(err?.message || 'Erro ao gerar par de chaves OpenSSH.')
      } finally {
        setIsGeneratingSsh(false)
      }
      return
    }
    generate(activeTab === 'password' ? pwOptions : envOptions)
  }

  const buttonLabel = isGeneratingSsh
    ? '⏳ GERANDO PAR SSH...'
    : activeTab === 'openssh'
      ? '▶ GERAR PAR OPENSSH'
      : '▶ GERAR'

  return (
    <div className="card">
      <div className="section-title">// configurações</div>

      <Tabs active={activeTab} onChange={switchTab} />

      <PasswordPanel active={activeTab === 'password'} options={pwOptions} onChange={setPwOptions} />
      <EnvPanel active={activeTab === 'env'} options={envOptions} onChange={setEnvOptions} />
      <SshPanel active={activeTab === 'openssh'} options={sshOptions} onChange={setSshOptions} />

      {sshError && activeTab === 'openssh' && (
        <div className="ssh-error">{sshError}</div>
      )}

      <button className="btn-gen" onClick={handleGenerate} disabled={isGeneratingSsh}>
        {buttonLabel}
      </button>
    </div>
  )
}
