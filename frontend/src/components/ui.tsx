import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../api';

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'ok' | 'warn'; children: ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function errorText(e: unknown) {
  return e instanceof ApiError ? e.full : e instanceof Error ? e.message : 'Error inesperado';
}

/** Carga datos al montar y expone recarga, estado de carga y error. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const run = useCallback(fn, deps);
  const reload = useCallback(() => {
    setLoading(true);
    run()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  }, [run]);

  useEffect(reload, [reload]);
  return { data, error, loading, reload, setData };
}

/** Diálogo modal accesible: se cierra con Escape o con el botón; el foco inicia en el botón principal. */
const TONE_ICON = { ok: '✓', error: '!', warn: '?', info: 'i' } as const;

/**
 * `tone` colorea el borde y muestra un icono: ok (verde), error (rojo), warn (ámbar) o info.
 * Un diálogo de error se anuncia como `alertdialog` para lectores de pantalla.
 */
export function Modal({
  title,
  tone,
  wide,
  dismissOnBackdrop = true,
  children,
  onClose,
}: {
  title: string;
  tone?: keyof typeof TONE_ICON;
  /** Ventana ancha con desplazamiento, para formularios largos. */
  wide?: boolean;
  /** Si es false, pulsar fuera no la cierra (evita perder lo escrito en un formulario). */
  dismissOnBackdrop?: boolean;
  children: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={dismissOnBackdrop ? onClose : undefined}>
      <div
        className={['modal', tone, wide ? 'wide' : ''].filter(Boolean).join(' ')}
        role={tone === 'error' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          {tone && (
            <span className="modal-icon" aria-hidden="true">
              {TONE_ICON[tone]}
            </span>
          )}
          <h2 id="modal-title">{title}</h2>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
