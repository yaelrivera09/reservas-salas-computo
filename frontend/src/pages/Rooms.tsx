import { api, type Equipment, type Room } from '../api';
import EquipmentMatrix, { STATUS_LABEL } from '../components/EquipmentMatrix';
import { useNotify } from '../components/notify';
import { formatMinutes } from '../slots';
import { Alert, useLoad } from '../components/ui';
import { DAY_NAMES } from '../time';

const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function HoursSummary({ room }: { room: Room }) {
  return (
    <table aria-label={`Horario de ${room.name}`}>
      <tbody>
        {ORDER.map((d) => {
          const h = room.operatingHours.find((x) => x.dayOfWeek === d);
          return (
            <tr key={d}>
              <td>{DAY_NAMES[d]}</td>
              <td>{h ? `${h.openTime} – ${h.closeTime}` : <span className="muted">Cerrado</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function Rooms({ onBook }: { onBook: (roomId: number) => void }) {
  const { data: rooms, error, loading } = useLoad(() => api<Room[]>('/rooms'), []);

  if (loading) return <p className="muted">Cargando salas…</p>;
  if (error) return <Alert>{error}</Alert>;
  if (!rooms?.length) return <p className="muted">Todavía no hay salas registradas.</p>;

  return (
    <section>
      <h2>Salas disponibles</h2>
      <div className="grid">
        {rooms.map((room) => (
          <RoomCard key={room.id} room={room} onBook={onBook} />
        ))}
      </div>
    </section>
  );
}

function RoomCard({ room, onBook }: { room: Room; onBook: (roomId: number) => void }) {
  const { data: equipment } = useLoad(() => api<Equipment[]>(`/rooms/${room.id}/equipment`), [room.id]);
  const notify = useNotify();
  return (
    <article className="card">
      <div className="row between">
        <h3>{room.name}</h3>
        {!room.active && <span className="badge bad">Inactiva</span>}
      </div>
      <p className="muted">
        {room.location ?? 'Sin ubicación'} · Capacidad {room.capacity}
      </p>
      <p className="muted">
        Cada reserva dura de {formatMinutes(room.minMinutes)} a {formatMinutes(room.maxMinutes)}.
      </p>
      {room.description && <p>{room.description}</p>}
      <details>
        <summary>Horario ({room.timezone})</summary>
        <HoursSummary room={room} />
      </details>
      <details>
        <summary>Equipos ({equipment?.length ?? '…'})</summary>
        {equipment && equipment.length > 0 ? (
          <>
            <EquipmentMatrix
              items={equipment}
              onPick={(e) =>
                void notify.show({
                  title: e.name,
                  tone: e.status === 'AVAILABLE' ? 'ok' : e.status === 'MAINTENANCE' ? 'error' : 'info',
                  body: (
                    <dl className="eq-details">
                      <dt>Estado</dt>
                      <dd>{STATUS_LABEL[e.status]}</dd>
                      <dt>Tipo</dt>
                      <dd>{e.type}</dd>
                    </dl>
                  ),
                  closeLabel: 'Cerrar',
                })
              }
            />
            <p className="eq-caption muted">Verde: disponible · Rojo: en mantenimiento</p>
          </>
        ) : (
          <p className="muted">Sin equipos registrados.</p>
        )}
      </details>
      <button className="btn primary" disabled={!room.active} onClick={() => onBook(room.id)}>
        Reservar
      </button>
    </article>
  );
}
