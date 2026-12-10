import type { Equipment, EquipmentStatus } from '../api';

export const STATUS_LABEL: Record<EquipmentStatus, string> = {
  AVAILABLE: 'Disponible',
  MAINTENANCE: 'Mantenimiento',
  RETIRED: 'Baja',
};

/**
 * Matriz de recuadros de equipos: verde = disponible, rojo = mantenimiento, gris = de baja.
 * Con `onPick` cada recuadro es un botón (p. ej. para abrir sus acciones); sin él es solo informativo.
 */
export default function EquipmentMatrix({ items, onPick }: { items: Equipment[]; onPick?: (e: Equipment) => void }) {
  return (
    <div className="eq-matrix">
      {items.map((eq) => {
        const cls = eq.status === 'AVAILABLE' ? 'ok' : eq.status === 'MAINTENANCE' ? 'off' : 'gone';
        return (
          <button
            key={eq.id}
            type="button"
            className={`eq-tile ${cls}`}
            title={`${eq.name} · ${STATUS_LABEL[eq.status]}`}
            aria-label={`${eq.name}: ${STATUS_LABEL[eq.status]}`}
            onClick={() => onPick?.(eq)}
            disabled={!onPick}
          >
            <span className="eq-tile-name">{eq.name}</span>
            <span className="eq-tile-state">{STATUS_LABEL[eq.status]}</span>
          </button>
        );
      })}
    </div>
  );
}
