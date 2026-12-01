export default function ThemeSwitch({ theme, onToggle }) {
  const isGround = theme === 'ground'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isGround}
      aria-label={isGround ? 'Alternar para tema Oceano fluido claro' : 'Alternar para tema Terra sólido'}
      onClick={onToggle}
      className={`theme-switch ${isGround ? 'is-ground' : 'is-ocean'}`}
    >
      <span className="theme-switch-track" aria-hidden="true">
        {!isGround ? (
          <>
            <span className="switch-bubble b1" />
            <span className="switch-bubble b2" />
            <span className="switch-bubble b3" />
          </>
        ) : (
          <span className="switch-strata-lines">
            <i />
            <i />
          </span>
        )}
      </span>

      <span className="theme-switch-label">{isGround ? 'Terra' : 'Oceano'}</span>

      <span className="theme-switch-knob" aria-hidden="true">
        {!isGround ? (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 2.8C12 2.8 6 10.1 6 14.5C6 17.8 8.7 20.5 12 20.5C15.3 20.5 18 17.8 18 14.5C18 10.1 12 2.8 12 2.8Z"
              fill="currentColor"
            />
            <path
              d="M9.5 14.8C9.5 16.4 10.7 17.6 12.2 17.8"
              stroke="#ffffff"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.85"
            />
          </svg>
        ) : (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 19h18" />
            <path d="M5 19l5.5-9 3.5 5 2.5-3.5L19 19" />
          </svg>
        )}
      </span>
    </button>
  )
}
