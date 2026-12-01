import { useEffect, useRef, useState } from 'react'
import Tabs from './Tabs'
import PasswordPanel from './PasswordPanel'
import EnvPanel from './EnvPanel'
import SshPanel from './SshPanel'
import { usePasswordGenerator } from '../hooks/usePasswordGenerator'
import { generateOpenSshKeyPair } from '../utils/openssh'

const DEFAULT_PW_OPTIONS = {
  length: 16,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  excludeAmbiguous: false,
  count: 1,
}
const DEFAULT_ENV_OPTIONS = { prefix: '', length: 32, format: 'bash', count: 1 }
const DEFAULT_SSH_OPTIONS = { algorithm: 'ed25519', comment: '' }

export default function GeneratorCard({
  activeTab: controlledTab,
  onResults,
  onSshResult,
  onTabChange,
}) {
  const [localTab, setLocalTab] = useState(controlledTab || 'password')
  const activeTab = controlledTab ?? localTab
  const [pwOptions, setPwOptions] = useState(DEFAULT_PW_OPTIONS)
  const [envOptions, setEnvOptions] = useState(DEFAULT_ENV_OPTIONS)
  const [sshOptions, setSshOptions] = useState(DEFAULT_SSH_OPTIONS)
  const [isGeneratingSsh, setIsGeneratingSsh] = useState(false)
  const [sshError, setSshError] = useState(null)
  const { results, generate, clear } = usePasswordGenerator(activeTab)
  const prevTabRef = useRef(activeTab)

  useEffect(() => {
    onResults(results)
  }, [results, onResults])

  useEffect(() => {
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab
      clear()
      setSshError(null)
      onSshResult?.(null)
    }
  }, [activeTab, clear, onSshResult])

  const switchTab = (tab) => {
    setLocalTab(tab)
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

  const onFormSubmit = (e) => {
    e.preventDefault()
    if (!isGeneratingSsh) handleGenerate()
  }

  const buttonLabel = isGeneratingSsh
    ? '⏳ GERANDO PAR SSH...'
    : activeTab === 'openssh'
      ? '▶ GERAR PAR OPENSSH'
      : '▶ GERAR'

  return (
    <form className="card" onSubmit={onFormSubmit}>
      <div className="section-title">// configurações</div>

      <Tabs active={activeTab} onChange={switchTab} />

      <PasswordPanel active={activeTab === 'password'} options={pwOptions} onChange={setPwOptions} />
      <EnvPanel active={activeTab === 'env'} options={envOptions} onChange={setEnvOptions} />
      <SshPanel active={activeTab === 'openssh'} options={sshOptions} onChange={setSshOptions} />

      {sshError && activeTab === 'openssh' && (
        <div className="ssh-error" role="alert" aria-live="polite">
          {sshError}
        </div>
      )}

      <button type="submit" className="btn-gen" disabled={isGeneratingSsh}>
        {buttonLabel}
      </button>
    </form>
  )
}
