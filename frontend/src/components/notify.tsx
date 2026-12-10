import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ApiError } from '../api';
import { describeReservation, parseBlocking } from '../blocking';
import { Modal } from './ui';

type Tone = 'ok' | 'error' | 'warn' | 'info';

export interface NotifyAction {
  label: string;
  onClick: () => void | Promise<void>;
}

interface ShowOptions {
  title: string;
  body?: ReactNode;
  tone?: Tone;
  /** Botones extra junto a «Entendido» (p. ej. «Desactivar sala»). Cada uno cierra la alerta y ejecuta su acción. */
  actions?: NotifyAction[];
  closeLabel?: string;
}

interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** La acción es destructiva: el botón de confirmar se pinta en rojo. */
  danger?: boolean;
}

interface Item {
  id: number;
  tone: Tone;
  title: string;
  body?: ReactNode;
  actions: NotifyAction[];
  closeLabel: string;
  confirm?: { confirmLabel: string; cancelLabel: string; danger: boolean };
  resolve: (accepted: boolean) => void;
}

interface Notify {
  /** Alerta informativa; devuelve una promesa que se cumple al cerrarla. */
  show: (o: ShowOptions) => Promise<void>;
  ok: (title: string, body?: ReactNode) => Promise<void>;
  /** Alerta de error a partir de una excepción (usa el mensaje y los detalles del servidor). */
  error: (e: unknown, o?: { title?: string; body?: ReactNode; actions?: NotifyAction[] }) => Promise<void>;
  /** Pregunta de confirmación: true si el usuario acepta. */
  confirm: (o: ConfirmOptions) => Promise<boolean>;
}

const NotifyContext = createContext<Notify | null>(null);

/** Título por defecto según el código HTTP (los mismos del diagrama de flujo de la reserva). */
export function errorTitle(e: unknown): string {
  if (!(e instanceof ApiError)) return 'Algo salió mal';
  switch (e.status) {
    case 0:
      return 'Sin conexión con el servidor';
    case 400:
      return 'Datos no válidos';
    case 401:
      return 'No autenticado';
    case 403:
      return 'Acción no permitida';
    case 404:
      return 'No encontrado';
    case 409:
      return 'No se pudo completar por un conflicto';
    case 422:
      return 'No se puede completar la acción';
    case 429:
      return 'Demasiados intentos';
    default:
      return 'Error inesperado';
  }
}

function errorBody(e: unknown): ReactNode {
  if (!(e instanceof ApiError)) return <p>{e instanceof Error ? e.message : 'Error inesperado.'}</p>;
  const fields = Array.isArray(e.details) ? (e.details as { campo?: string; mensaje?: string }[]) : [];
  // 409 de sala: lista las reservas que impiden desactivarla o cambiar su horario.
  const blocking = parseBlocking(e.details);
  return (
    <>
      <p>{e.message}</p>
      {blocking && blocking.reservations.length > 0 && (
        <>
          <ul>
            {blocking.reservations.map((r) => (
              <li key={r.id}>
                {describeReservation(r, blocking.timezone)}
                {r.reason ? <span className="muted"> — {r.reason}</span> : null}
              </li>
            ))}
          </ul>
          {blocking.count > blocking.reservations.length && (
            <p className="muted">
              y {blocking.count - blocking.reservations.length} más. Búscalas en «Todas las reservas» (filtra por esta sala).
            </p>
          )}
        </>
      )}
      {fields.length > 0 && (
        <ul>
          {fields.map((f, i) => (
            <li key={i}>
              {f.campo ? <strong>{f.campo}: </strong> : null}
              {f.mensaje}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

let nextId = 1;

/**
 * Sistema único de alertas: todas las respuestas del sistema (éxitos, errores, confirmaciones)
 * se muestran como la ventana de «borrar sala»: icono, título, mensaje y botones.
 */
export function NotifyProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Item[]>([]);

  const push = useCallback(
    (item: Omit<Item, 'id' | 'resolve'>) =>
      new Promise<boolean>((resolve) => {
        setQueue((q) => [...q, { ...item, id: nextId++, resolve }]);
      }),
    [],
  );

  const api: Notify = useMemo(() => {
    const show = async (o: ShowOptions) => {
      await push({ tone: o.tone ?? 'info', title: o.title, body: o.body, actions: o.actions ?? [], closeLabel: o.closeLabel ?? 'Entendido' });
    };
    return {
      show,
      ok: (title, body) => show({ tone: 'ok', title, body, closeLabel: 'Aceptar' }),
      error: (e, o) => show({ tone: 'error', title: o?.title ?? errorTitle(e), body: o?.body ?? errorBody(e), actions: o?.actions }),
      confirm: (o) =>
        push({
          tone: o.danger ? 'warn' : 'info',
          title: o.title,
          body: o.body,
          actions: [],
          closeLabel: '',
          confirm: { confirmLabel: o.confirmLabel ?? 'Aceptar', cancelLabel: o.cancelLabel ?? 'Cancelar', danger: !!o.danger },
        }),
    };
  }, [push]);

  const current = queue[0];

  function close(accepted: boolean, then?: NotifyAction) {
    if (!current) return;
    current.resolve(accepted);
    setQueue((q) => q.slice(1));
    // La acción extra se ejecuta cuando la ventana ya se cerró.
    if (then) void then.onClick();
  }

  return (
    <NotifyContext.Provider value={api}>
      {children}
      {current && (
        <Modal key={current.id} title={current.title} tone={current.tone} onClose={() => close(false)}>
          {current.body}
          <div className="row">
            {current.confirm ? (
              <>
                <button className={current.confirm.danger ? 'btn danger' : 'btn primary'} onClick={() => close(true)}>
                  {current.confirm.confirmLabel}
                </button>
                <button className="btn" autoFocus onClick={() => close(false)}>
                  {current.confirm.cancelLabel}
                </button>
              </>
            ) : (
              <>
                <button className="btn primary" autoFocus onClick={() => close(true)}>
                  {current.closeLabel}
                </button>
                {current.actions.map((a) => (
                  <button key={a.label} className="btn" onClick={() => close(true, a)}>
                    {a.label}
                  </button>
                ))}
              </>
            )}
          </div>
        </Modal>
      )}
    </NotifyContext.Provider>
  );
}

export function useNotify(): Notify {
  const ctx = useContext(NotifyContext);
  if (!ctx) throw new Error('useNotify fuera de NotifyProvider');
  return ctx;
}
