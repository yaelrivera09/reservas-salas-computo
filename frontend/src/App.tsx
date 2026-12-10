import { useState } from 'react';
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

  return (
    <>
      <header className="topbar">
        <strong>Salas de cómputo</strong>
        <nav aria-label="Principal">
          {tabs
            .filter((t) => !t.admin || isAdmin)
            .map((t) => (
              <button
                key={t.id}
                className={current === t.id ? 'tab active' : 'tab'}
                aria-current={current === t.id ? 'page' : undefined}
                onClick={() => setView(t.id)}
              >
                {t.label}
              </button>
            ))}
        </nav>
        <span className="who">
          <ThemeToggle />
          {user.name} <small>({isAdmin ? 'Administrador' : 'Usuario'})</small>
          <button className="btn small" onClick={logout}>
            Salir
          </button>
        </span>
      </header>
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
