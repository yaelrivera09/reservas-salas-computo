import { useState } from 'react';
import { AuthProvider, useAuth } from './auth';
import AdminRooms from './pages/AdminRooms';
import AdminUsers from './pages/AdminUsers';
import Book from './pages/Book';
import Login from './pages/Login';
import MyReservations from './pages/MyReservations';
import Rooms from './pages/Rooms';

type View = 'salas' | 'reservar' | 'reservas' | 'admin-salas' | 'admin-usuarios';

function Shell() {
  const { user, loading, logout } = useAuth();
  const [view, setView] = useState<View>('salas');
  const [bookRoom, setBookRoom] = useState<number | undefined>();

  if (loading) return <p className="center muted">Cargando…</p>;
  if (!user) return <Login />;

  const isAdmin = user.role === 'ADMIN';
  const tabs: { id: View; label: string; admin?: boolean }[] = [
    { id: 'salas', label: 'Salas' },
    { id: 'reservar', label: 'Reservar' },
    { id: 'reservas', label: isAdmin ? 'Todas las reservas' : 'Mis reservas' },
    { id: 'admin-salas', label: 'Administrar salas', admin: true },
    { id: 'admin-usuarios', label: 'Usuarios', admin: true },
  ];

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
                className={view === t.id ? 'tab active' : 'tab'}
                aria-current={view === t.id ? 'page' : undefined}
                onClick={() => setView(t.id)}
              >
                {t.label}
              </button>
            ))}
        </nav>
        <span className="who">
          {user.name} <small>({isAdmin ? 'Administrador' : 'Usuario'})</small>
          <button className="btn small" onClick={logout}>
            Salir
          </button>
        </span>
      </header>
      <main className="page">
        {view === 'salas' && (
          <Rooms
            onBook={(id) => {
              setBookRoom(id);
              setView('reservar');
            }}
          />
        )}
        {view === 'reservar' && <Book initialRoomId={bookRoom} />}
        {view === 'reservas' && <MyReservations />}
        {view === 'admin-salas' && isAdmin && <AdminRooms />}
        {view === 'admin-usuarios' && isAdmin && <AdminUsers />}
      </main>
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
