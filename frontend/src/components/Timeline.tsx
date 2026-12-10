import { useState } from 'react';
import { hhmm, type Interval } from '../slots';

/**
 * busy: ocupado, no se puede reservar · info: informativo (p. ej. un equipo apartado dentro de la sala,
 * que no impide reservar la sala completa) · off: no disponible todo el día (mantenimiento).
 */
export type BlockKind = 'busy' | 'info' | 'off';

export interface Block extends Interval {
  label: string;
  kind: BlockKind;
}

export interface Row {
  key: string;
  name: string;
  blocks: Block[];
  active: boolean;
  onSelect?: () => void;
}

/**
 * Barras de ocupación del día: una por la sala completa y una por cada equipo, para ver de un vistazo
 * qué hay libre. Arriba la escala y una pista aparte con la selección del usuario (azul, o roja con
 * trama si no es válida), así nada se tapa. Al pasar el cursor (o enfocar con teclado) un bloque
 * muestra su horario; al pulsar el nombre de una fila se elige esa sala o equipo.
 */
export default function Timeline({
  from,
  to,
  rows,
  selection,
  selectionInvalid,
}: {
  from: number;
  to: number;
  rows: Row[];
  selection: { start: number; end: number; label: string } | null;
  selectionInvalid: boolean;
}) {
  const [tip, setTip] = useState<{ x: number; text: string } | null>(null);
  const span = to - from;
  const pct = (m: number) => ((m - from) / span) * 100;
  const style = (b: Interval) => ({ left: `${pct(b.start)}%`, width: `${pct(b.end) - pct(b.start)}%` });
  const show = (b: Interval, text: string) => setTip({ x: pct((b.start + b.end) / 2), text });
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

  const hover = (b: Interval, text: string) => ({
    tabIndex: 0,
    'aria-label': text,
    onMouseEnter: () => show(b, text),
    onMouseLeave: hide,
    onFocus: () => show(b, text),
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
        <span className="tl-name" />
        <div className="tl-ticks" aria-hidden="true">
          {ticks.map((m) => (
            <span key={m} style={{ left: `${pct(m)}%` }}>
              {hhmm(m)}
            </span>
          ))}
        </div>
      </div>

      <div className="tl-row">
        <span className="tl-name tl-selname">Tu selección</span>
        <div className="tl-track" role="group" aria-label="Tu selección">
          {selection && (
            <div
              className={selectionInvalid ? 'tl-block pick bad' : 'tl-block pick'}
              style={style(selection)}
              {...hover(selection, selection.label)}
            />
          )}
        </div>
      </div>

      <div className="tl-rows">
        {rows.map((r) => (
          <div key={r.key} className={r.active ? 'tl-row active' : 'tl-row'}>
            <button
              type="button"
              className="tl-name tl-pick-row"
              aria-pressed={r.active}
              disabled={!r.onSelect}
              title={r.onSelect ? `Reservar: ${r.name}` : `${r.name} no se puede reservar`}
              onClick={r.onSelect}
            >
              {r.name}
            </button>
            <div className="tl-track free" role="group" aria-label={`Disponibilidad de ${r.name}`}>
              {r.blocks.map((b, i) => (
                <div key={i} className={`tl-block ${b.kind}`} style={style(b)} {...hover(b, b.label)} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
