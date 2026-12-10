import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useNotify } from '../components/notify';
import ThemeToggle from '../components/ThemeToggle';
import { Field } from '../components/ui';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

const COPY: Record<Mode, { title: string; hint: string; submit: string }> = {
  login: { title: 'Reservas de salas de cómputo', hint: 'Inicia sesión para reservar.', submit: 'Entrar' },
  register: { title: 'Reservas de salas de cómputo', hint: 'Crea tu cuenta.', submit: 'Registrarme' },
  forgot: {
    title: 'Recuperar contraseña',
    hint: 'Escribe tu correo y te enviamos un enlace para elegir una contraseña nueva.',
    submit: 'Enviar enlace',
  },
  reset: { title: 'Nueva contraseña', hint: 'Elige una contraseña nueva para tu cuenta.', submit: 'Guardar contraseña' },
};

/** Acepta el enlace completo o solo el código: devuelve el token. */
function extractToken(value: string): string {
  const match = /[?&]reset=([\w-]+)/.exec(value);
  return (match ? match[1] : value).trim();
}

export default function Login() {
  const { login, register } = useAuth();
  // Si se llega desde el enlace del correo (?reset=...), se abre directo el formulario de contraseña nueva.
  const urlToken = new URLSearchParams(window.location.search).get('reset') ?? '';
  const [mode, setMode] = useState<Mode>(urlToken ? 'reset' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [token, setToken] = useState(urlToken);
  const [busy, setBusy] = useState(false);
  const notify = useNotify();

  function go(next: Mode) {
    setMode(next);
    setPassword('');
    setConfirm('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'login') await login(email, password);
      else if (mode === 'register') await register(name, email, password);
      else if (mode === 'forgot') {
        const r = await api<{ message: string }>('/auth/forgot', { method: 'POST', body: { email } });
        go('reset');
        void notify.ok('Revisa tu correo', <p>{r.message}</p>);
      } else {
        if (password !== confirm) {
          void notify.show({ tone: 'error', title: 'Las contraseñas no coinciden', body: <p>Escribe la misma contraseña en los dos campos.</p> });
          return;
        }
        const r = await api<{ message: string }>('/auth/reset', { method: 'POST', body: { token: extractToken(token), password } });
        // El enlace ya se usó: se quita de la dirección para que no se reutilice al recargar.
        window.history.replaceState({}, '', window.location.pathname);
        setToken('');
        go('login');
        void notify.ok('Contraseña actualizada', <p>{r.message}</p>);
      }
    } catch (err) {
      const titles: Record<Mode, string> = {
        login: 'No se pudo iniciar sesión',
        register: 'No se pudo crear la cuenta',
        forgot: 'No se pudo enviar el enlace',
        reset: 'No se pudo cambiar la contraseña',
      };
      void notify.error(err, { title: titles[mode] });
    } finally {
      setBusy(false);
    }
  }

  const c = COPY[mode];
  const needsEmail = mode !== 'reset';
  const needsPassword = mode !== 'forgot';

  return (
    <main className="auth">
      <div className="auth-theme">
        <ThemeToggle />
      </div>
      <form className="card" onSubmit={submit}>
        <h1>{c.title}</h1>
        <p className="muted">{c.hint}</p>
        {mode === 'register' && (
          <Field label="Nombre">
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" />
          </Field>
        )}
        {needsEmail && (
          <Field label="Correo">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </Field>
        )}
        {mode === 'reset' && (
          <Field label="Enlace o código del correo">
            <input value={token} onChange={(e) => setToken(e.target.value)} required placeholder="Pega aquí el enlace o el código" autoComplete="off" />
          </Field>
        )}
        {needsPassword && (
          <Field label={mode === 'reset' ? 'Contraseña nueva' : 'Contraseña'}>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'login' ? 1 : 8}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </Field>
        )}
        {mode === 'reset' && (
          <Field label="Repite la contraseña nueva">
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} autoComplete="new-password" />
          </Field>
        )}
        {(mode === 'register' || mode === 'reset') && <p className="muted pw-hint">Mínimo 8 caracteres.</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Un momento…' : c.submit}
        </button>

        <div className="auth-links">
          {mode === 'login' && (
            <>
              <button type="button" className="link" onClick={() => go('forgot')}>
                ¿Olvidaste tu contraseña?
              </button>
              <button type="button" className="link" onClick={() => go('register')}>
                ¿No tienes cuenta? Regístrate
              </button>
            </>
          )}
          {mode === 'register' && (
            <button type="button" className="link" onClick={() => go('login')}>
              ¿Ya tienes cuenta? Inicia sesión
            </button>
          )}
          {mode === 'forgot' && (
            <>
              <button type="button" className="link" onClick={() => go('reset')}>
                Ya tengo un enlace o código
              </button>
              <button type="button" className="link" onClick={() => go('login')}>
                Volver a iniciar sesión
              </button>
            </>
          )}
          {mode === 'reset' && (
            <>
              <button type="button" className="link" onClick={() => go('forgot')}>
                Pedir un enlace nuevo
              </button>
              <button type="button" className="link" onClick={() => go('login')}>
                Volver a iniciar sesión
              </button>
            </>
          )}
        </div>
      </form>
    </main>
  );
}
