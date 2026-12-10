import { useEffect, useRef, useState } from 'react';
import { displayToIso, isoToDisplay, maskDate } from '../dates';

/**
 * Campo de fecha en formato DD/MM/AAAA, igual en cualquier navegador o idioma del sistema
 * (el <input type="date"> nativo cambia según la configuración regional).
 * `value` y `onChange` usan ISO AAAA-MM-DD. Solo se notifica cuando la fecha escrita es real y
 * no anterior a `min`. El botón abre el calendario nativo como ayuda.
 */
export default function DateField({
  value,
  onChange,
  min,
  disabled,
  label = 'Fecha',
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  disabled?: boolean;
  label?: string;
}) {
  const [text, setText] = useState(isoToDisplay(value));
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  // Si el valor cambia desde fuera (calendario, "ir al próximo día"), se refleja en el texto.
  useEffect(() => {
    setText(isoToDisplay(value));
    setError(null);
  }, [value]);

  function validate(t: string): string | null {
    const iso = displayToIso(t);
    if (!iso) return 'Escribe una fecha válida: DD/MM/AAAA';
    if (min && iso < min) return `No puede ser anterior a ${isoToDisplay(min)}`;
    return null;
  }

  function type(raw: string) {
    const masked = maskDate(raw);
    setText(masked);
    if (masked.length < 10) return setError(null); // aún escribiendo
    const err = validate(masked);
    setError(err);
    if (!err) onChange(displayToIso(masked)!);
  }

  function openPicker() {
    const el = picker.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') el.showPicker();
    else el.click();
  }

  return (
    <div className="datefield">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD/MM/AAAA"
        maxLength={10}
        value={text}
        disabled={disabled}
        aria-label={label}
        aria-invalid={!!error}
        aria-describedby={error ? 'datefield-error' : undefined}
        onChange={(e) => type(e.target.value)}
        onBlur={() => {
          // Al salir con una fecha incompleta o inválida se vuelve a la última válida.
          if (validate(text)) {
            setText(isoToDisplay(value));
            setError(null);
          }
        }}
      />
      <button type="button" className="btn small" aria-label="Abrir calendario" disabled={disabled} onClick={openPicker}>
        Calendario
      </button>
      <input
        ref={picker}
        className="datefield-native"
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={min}
        onChange={(e) => e.target.value && onChange(e.target.value)}
      />
      {error && (
        <span id="datefield-error" className="datefield-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
