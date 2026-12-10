import { api, type Equipment, type Room } from '../api';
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

const STATUS_LABEL = { AVAILABLE: 'Disponible', MAINTENANCE: 'Mantenimiento', RETIRED: 'Baja' } as const;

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
  return (
    <article className="card">
      <div className="row between">
        <h3>{room.name}</h3>
        {!room.active && <span className="badge bad">Inactiva</span>}
      </div>
      <p className="muted">
        {room.location ?? 'Sin ubicación'} · Capacidad {room.capacity}
      </p>
      {room.description && <p>{room.description}</p>}
      <details>
        <summary>Horario ({room.timezone})</summary>
        <HoursSummary room={room} />
      </details>
      <details>
        <summary>Equipos ({equipment?.length ?? '…'})</summary>
        <ul>
          {equipment?.map((e) => (
            <li key={e.id}>
              {e.name} <span className={e.status === 'AVAILABLE' ? 'badge ok' : 'badge bad'}>{STATUS_LABEL[e.status]}</span>
            </li>
          ))}
        </ul>
      </details>
      <button className="btn primary" disabled={!room.active} onClick={() => onBook(room.id)}>
        Reservar
      </button>
    </article>
  );
}
