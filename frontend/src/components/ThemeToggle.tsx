import { useTheme } from '../theme';

/** Cambia entre modo día y modo noche. Muestra a qué modo se pasará al pulsarlo. */
export default function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const toNight = theme === 'light';
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggle}
      aria-label={toNight ? 'Cambiar a modo noche' : 'Cambiar a modo día'}
      title={toNight ? 'Modo noche' : 'Modo día'}
    >
      {toNight ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      )}
      <span>{toNight ? 'Noche' : 'Día'}</span>
    </button>
  );
}
