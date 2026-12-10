import { useCallback, useEffect, useRef, useState } from 'react';
import { type User } from './api';
import { AuthProvider, useAuth } from './auth';
import { NotifyProvider } from './components/notify';
import ThemeToggle from './components/ThemeToggle';
import Account from './pages/Account';
import AdminRooms from './pages/AdminRooms';
import AdminUsers from './pages/AdminUsers';
import Book, { type BookPrefs } from './pages/Book';
import Login from './pages/Login';
import MyReservations from './pages/MyReservations';
import Rooms from './pages/Rooms';
import { MOBILE_QUERY, useMediaQuery } from './useMediaQuery';

type View = 'salas' | 'reservar' | 'reservas' | 'cuenta' | 'admin-salas' | 'admin-usuarios';

function Shell() {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Cargando…</p>;
  if (!user) return <Login />;
  // key por usuario: al cambiar de sesión se reinicia todo el estado de navegación y se
  // empieza siempre en "Salas" (antes quedaba la vista del usuario anterior, p. ej. una de admin).
  return <Authenticated key={user.id} user={user} />;
}

function Authenticated({ user }: { user: User }) {
  const { logout } = useAuth();
  const [view, setView] = useState<View>('salas');
  const [bookPrefs, setBookPrefs] = useState<BookPrefs>({});

  const isAdmin = user.role === 'ADMIN';
  const tabs: { id: View; label: string; admin?: boolean }[] = [
    { id: 'salas', label: 'Salas' },
    { id: 'reservar', label: 'Reservar' },
    { id: 'reservas', label: isAdmin ? 'Todas las reservas' : 'Mis reservas' },
    { id: 'cuenta', label: 'Mi cuenta' },
    { id: 'admin-salas', label: 'Administrar salas', admin: true },
    { id: 'admin-usuarios', label: 'Usuarios', admin: true },
  ];
  // Si la vista actual no es válida para este rol, se muestra Salas en lugar de una pantalla vacía.
  const allowed = tabs.some((t) => t.id === view && (!t.admin || isAdmin));
  const current: View = allowed ? view : 'salas';
  const visibleTabs = tabs.filter((t) => !t.admin || isAdmin);

  const isMobile = useMediaQuery(MOBILE_QUERY);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // Al ensanchar la ventana el panel ya no existe: se cierra para no reabrirse al volver a estrechar.
  const open = isMobile && menuOpen;

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    menuButton.current?.focus();
  }, []);

  // Con el panel abierto: Esc lo cierra y la página de fondo no se desplaza.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, closeMenu]);

  const go = (id: View) => {
    setView(id);
    closeMenu(); // al elegir una opción el panel se cierra y se ve la pantalla
  };

  const nav = (
    <nav aria-label="Principal">
      {visibleTabs.map((t) => (
        <button key={t.id} className={current === t.id ? 'tab active' : 'tab'} aria-current={current === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
          {t.label}
        </button>
      ))}
    </nav>
  );

  const account = (
    <span className="who">
      <ThemeToggle />
      <span className="who-name">
        {user.name} <small>({isAdmin ? 'Administrador' : 'Usuario'})</small>
      </span>
      <button className="btn small" onClick={logout}>
        Salir
      </button>
    </span>
  );

  return (
    <>
      {isMobile ? (
        <>
          <header className="topbar topbar-mobile">
            <button
              ref={menuButton}
              type="button"
              className="menu-btn"
              aria-label="Abrir menú"
              aria-expanded={open}
              aria-controls="menu-lateral"
              onClick={() => setMenuOpen(true)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <strong>Salas de cómputo</strong>
            <span className="topbar-current">{visibleTabs.find((t) => t.id === current)?.label}</span>
          </header>
          {open && (
            <>
              <div className="drawer-backdrop" onClick={closeMenu} />
              <aside className="drawer" id="menu-lateral" aria-label="Menú">
                <div className="drawer-head">
                  <strong>Salas de cómputo</strong>
                  <button type="button" className="menu-btn" aria-label="Cerrar menú" onClick={closeMenu} autoFocus>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </div>
                {nav}
                {account}
              </aside>
            </>
          )}
        </>
      ) : (
        <header className="topbar">
          <strong>Salas de cómputo</strong>
          {nav}
          {account}
        </header>
      )}
      <main className="page">
        {current === 'salas' && (
          <Rooms
            onBook={(roomId) => {
              setBookPrefs({ ...bookPrefs, roomId });
              setView('reservar');
            }}
          />
        )}
        {current === 'reservar' && <Book prefs={bookPrefs} onPrefs={setBookPrefs} onGoReservations={() => setView('reservas')} />}
        {current === 'reservas' && <MyReservations />}
        {current === 'cuenta' && <Account />}
        {current === 'admin-salas' && <AdminRooms />}
        {current === 'admin-usuarios' && <AdminUsers />}
      </main>
    </>
  );
}

export default function App() {
  return (
    <NotifyProvider>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </NotifyProvider>
  );
}
