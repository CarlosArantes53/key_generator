const TOOLS = [
  {
    id: 'keygen',
    icon: '🔑',
    name: 'Gerador de Chaves',
    badge: 'CRYPTO · SSH · ENV',
    desc: 'Senhas criptográficas, chaves OpenSSH, scripts .env e entropia',
  },
  {
    id: 'gitcompare',
    icon: '🔀',
    name: 'Git Code Compare',
    badge: 'MYERS DIFF',
    desc: 'Comparador de código estilo GitHub (Lado a Lado / Unificado / .patch)',
  },
  {
    id: 'qrcode',
    icon: '🔳',
    name: 'Gerador de QR Code',
    badge: 'SVG · PNG · HTML',
    desc: 'Geometria customizável, cores por camada, fundo gradiente, logo central e exportação HD',
  },
]

export default function Header({ activeTool, onSelectTool }) {
  return (
    <header className="swiss-header">
      <div className="swiss-badge">🛠️ CANIVETE SUÍÇO DO DEV</div>
      <div className="logo">
        Dev<span>Swiss</span>
      </div>
      <p className="tagline">
        Kit de Ferramentas para Desenvolvedores · Chaves, Git Compare &amp; QR Code Studio
      </p>

      <nav className="swiss-menu" aria-label="Menu de ferramentas">
        {TOOLS.map((tool) => {
          const isActive = activeTool === tool.id
          return (
            <button
              key={tool.id}
              type="button"
              className={`swiss-menu-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTool(tool.id)}
            >
              <div className="swiss-menu-top">
                <span className="swiss-menu-icon">{tool.icon}</span>
                <span className="swiss-menu-title">{tool.name}</span>
                <span className="swiss-menu-tag">{tool.badge}</span>
              </div>
              <p className="swiss-menu-desc">{tool.desc}</p>
            </button>
          )
        })}
      </nav>
    </header>
  )
}
