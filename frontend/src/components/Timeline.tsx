import { useState } from 'react';
import { hhmm, type Interval } from '../slots';

export interface Block extends Interval {
  label: string;
}

/**
 * Barra de ocupación del día. Dos pistas para que nada se tape:
 *  - arriba, lo ocupado (rojo) sobre fondo libre (verde);
 *  - abajo, la selección del usuario (azul, o rojo con trama si no es válida).
 * Al pasar el cursor (o enfocar con el teclado) un bloque muestra su horario.
 */
export default function Timeline({
  from,
  to,
  busy,
  selection,
  selectionInvalid,
}: {
  from: number;
  to: number;
  busy: Block[];
  selection: Block | null;
  selectionInvalid: boolean;
}) {
  const [tip, setTip] = useState<{ x: number; text: string } | null>(null);
  const span = to - from;
  const pct = (m: number) => ((m - from) / span) * 100;
  const style = (b: Interval) => ({ left: `${pct(b.start)}%`, width: `${pct(b.end) - pct(b.start)}%` });
  const show = (b: Block) => setTip({ x: pct((b.start + b.end) / 2), text: b.label });
  const hide = () => setTip(null);

  // Escala: el inicio y el fin de la ventana siempre se rotulan; entre ellos, las horas
  // completas que no queden pegadas a los extremos (cada 2 h si el día es largo).
  const firstHour = Math.ceil(from / 60);
  const lastHour = Math.floor(to / 60);
  const every = lastHour - firstHour > 8 ? 2 : 1;
  const ticks: number[] = [from];
  for (let hour = firstHour; hour <= lastHour; hour += every) {
    const m = hour * 60;
    if (m - from >= 90 && to - m >= 90) ticks.push(m);
  }
  ticks.push(to);

  const blockProps = (b: Block) => ({
    tabIndex: 0,
    'aria-label': b.label,
    onMouseEnter: () => show(b),
    onMouseLeave: hide,
    onFocus: () => show(b),
    onBlur: hide,
  });

  return (
    <div className="tl">
      <div className="tl-tipzone" aria-hidden="true">
        <div
          className="tl-tip"
          style={
            tip
              ? {
                  left: `${tip.x}%`,
                  opacity: 1,
                  // Cerca de los bordes el globo se alinea hacia dentro para no salirse de la barra.
                  transform: `translateX(${tip.x < 25 ? '0%' : tip.x > 75 ? '-100%' : '-50%'})`,
                }
              : { opacity: 0 }
          }
        >
          {tip?.text}
        </div>
      </div>
      <div className="tl-row">
        <span className="tl-name">Ocupado</span>
        <div className="tl-track free" role="group" aria-label="Horarios ocupados">
          {busy.map((b, i) => (
            <div key={i} className="tl-block busy" style={style(b)} {...blockProps(b)} />
          ))}
        </div>
      </div>
      <div className="tl-row">
        <span className="tl-name">Tu selección</span>
        <div className="tl-track" role="group" aria-label="Tu selección">
          {selection && <div className={selectionInvalid ? 'tl-block pick bad' : 'tl-block pick'} style={style(selection)} {...blockProps(selection)} />}
        </div>
      </div>
      <div className="tl-row">
        <span className="tl-name" />
        <div className="tl-ticks" aria-hidden="true">
          {ticks.map((m) => (
            <span key={m} style={{ left: `${pct(m)}%` }}>
              {hhmm(m)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
