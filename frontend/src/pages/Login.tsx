import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { useNotify } from '../components/notify';
import ThemeToggle from '../components/ThemeToggle';
import { Field } from '../components/ui';

export default function Login() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const notify = useNotify();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'login') await login(email, password);
      else await register(name, email, password);
    } catch (err) {
      void notify.error(err, { title: mode === 'login' ? 'No se pudo iniciar sesión' : 'No se pudo crear la cuenta' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="auth-theme">
        <ThemeToggle />
      </div>
      <form className="card" onSubmit={submit}>
        <h1>Reservas de salas de cómputo</h1>
        <p className="muted">{mode === 'login' ? 'Inicia sesión para reservar.' : 'Crea tu cuenta.'}</p>
        {mode === 'register' && (
          <Field label="Nombre">
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" />
          </Field>
        )}
        <Field label="Correo">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </Field>
        <Field label="Contraseña">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={mode === 'register' ? 8 : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />
        </Field>
        <button className="btn primary" disabled={busy}>
          {busy ? 'Un momento…' : mode === 'login' ? 'Entrar' : 'Registrarme'}
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
          }}
        >
          {mode === 'login' ? '¿No tienes cuenta? Regístrate' : '¿Ya tienes cuenta? Inicia sesión'}
        </button>
      </form>
    </main>
  );
}
