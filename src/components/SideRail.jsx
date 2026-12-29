const NAV_ITEMS = [
  { id: 'hub', tool: null, keygenTab: null, label: 'Início', icon: HubIcon },
  { id: 'keygen-pw', tool: 'keygen', keygenTab: 'password', label: 'Chaves & .ENV', dockLabel: 'Chaves', icon: KeyIcon },
  { id: 'keygen-ssh', tool: 'keygen', keygenTab: 'openssh', label: 'OpenSSH', icon: ShieldIcon },
  { id: 'gitcompare', tool: 'gitcompare', keygenTab: null, label: 'Git Compare', dockLabel: 'Compare', icon: DiffIcon },
  { id: 'qrcode', tool: 'qrcode', keygenTab: null, label: 'QR Studio', icon: QrIcon },
  { id: 'converter', tool: 'converter', keygenTab: null, label: 'Conversão de arquivo', dockLabel: 'Converter', icon: ConvertIcon },
]

export default function SideRail({ activeTool, keygenTab, onNavigate, onPrefetch, theme, onToggleTheme }) {
  const isItemActive = (item) => {
    if (item.tool === null) return activeTool === null
    if (item.tool === 'keygen') {
      if (activeTool !== 'keygen') return false
      if (item.keygenTab === 'openssh') return keygenTab === 'openssh'
      return keygenTab !== 'openssh'
    }
    return activeTool === item.tool
  }

  return (
    <>
      {/* Desktop Left Icon Rail */}
      <aside className="side-rail" aria-label="Navegação principal">
        <button
          type="button"
          className="rail-brand"
          onClick={() => onNavigate(null)}
          title="Voltar ao início (DevSwiss)"
          aria-label="Voltar ao início"
        >
          DS
        </button>

        <nav className="rail-nav" aria-label="Ferramentas">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = isItemActive(item)
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.tool, item.keygenTab)}
                onPointerEnter={() => item.tool && onPrefetch?.(item.tool)}
                onFocus={() => item.tool && onPrefetch?.(item.tool)}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`rail-btn ${active ? 'is-active' : ''}`}
              >
                <Icon size={18} />
                {active && <span className="rail-indicator" aria-hidden="true" />}
                <span className="rail-tooltip">{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="rail-bottom">
          <div className="rail-local-badge" title="Processamento 100% local no navegador">
            <LockIcon size={15} />
            <span className="rail-tooltip">100% Local</span>
          </div>
          <button
            type="button"
            className="rail-theme-mini"
            onClick={onToggleTheme}
            title={theme === 'ocean' ? 'Mudar para Terra' : 'Mudar para Oceano'}
            aria-label={theme === 'ocean' ? 'Mudar para Terra' : 'Mudar para Oceano'}
          >
            {theme === 'ocean' ? <DropletMiniIcon /> : <TerrainMiniIcon />}
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Floating Bottom Dock */}
      <nav className="bottom-dock" aria-label="Navegação rápida">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const active = isItemActive(item)
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.tool, item.keygenTab)}
              onPointerEnter={() => item.tool && onPrefetch?.(item.tool)}
              onFocus={() => item.tool && onPrefetch?.(item.tool)}
              aria-current={active ? 'page' : undefined}
              className={`dock-btn ${active ? 'is-active' : ''}`}
            >
              <Icon size={16} />
              <span>{item.dockLabel || item.label}</span>
            </button>
          )
        })}
      </nav>
    </>
  )
}

function HubIcon({ size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  )
}

function KeyIcon({ size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M10.8 12.2L20 3" />
      <path d="M16.5 6.5l2.5 2.5" />
      <path d="M14 9l2 2" />
    </svg>
  )
}

function ShieldIcon({ size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2l8 3.5v6c0 5.2-3.4 9.6-8 10.5-4.6-.9-8-5.3-8-10.5v-6L12 2z" />
      <path d="M9.5 12l2 2 3.5-4" />
    </svg>
  )
}

function DiffIcon({ size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="6" r="3" />
      <circle cx="18" cy="18" r="3" />
      <path d="M13 6h3a2 2 0 0 1 2 2v7" />
      <path d="M6 9v12" />
    </svg>
  )
}

function QrIcon({ size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM19 14h2M14 19h2M19 19h2v2h-2z" />
    </svg>
  )
}

function ConvertIcon({ size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9h14" />
      <path d="M14.5 5.5L18 9l-3.5 3.5" />
      <path d="M20 16H6" />
      <path d="M9.5 12.5L6 16l3.5 3.5" />
    </svg>
  )
}

function LockIcon({ size = 15 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

function DropletMiniIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 3C12 3 6.5 9.8 6.5 14a5.5 5.5 0 0 0 11 0C17.5 9.8 12 3 12 3z" />
    </svg>
  )
}

function TerrainMiniIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 19h18" />
      <path d="M5 19l5.5-9 3.5 5 2.5-3.5L19 19" />
    </svg>
  )
}
