const TABS = [
  { id: 'password', label: '🔑 Senha' },
  { id: 'env', label: '⚙️ Script / ENV' },
  { id: 'openssh', label: '🛡️ OpenSSH' },
]

export default function Tabs({ active, onChange }) {
  return (
    <div className="tabs" role="tablist" aria-label="Tipo de chave">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          className={`tab ${active === tab.id ? 'active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
