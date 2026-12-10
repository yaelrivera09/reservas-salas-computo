export type Role = 'ADMIN' | 'USER';
export type EquipmentStatus = 'AVAILABLE' | 'MAINTENANCE' | 'RETIRED';

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
}
export interface Hour {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
}
export interface Equipment {
  id: number;
  roomId: number;
  name: string;
  type: string;
  serialNumber: string | null;
  status: EquipmentStatus;
}
export interface Room {
  id: number;
  name: string;
  location: string | null;
  capacity: number;
  description: string | null;
  timezone: string;
  active: boolean;
  minMinutes: number;
  maxMinutes: number;
  operatingHours: Hour[];
  equipment?: Equipment[];
}
export interface Reservation {
  id: number;
  userId: number;
  roomId: number;
  equipmentId: number | null;
  startAt: string;
  endAt: string;
  status: 'ACTIVE' | 'CANCELLED';
  notes: string | null;
  createdAt: string;
  room?: { id: number; name: string; timezone: string };
  equipment?: { id: number; name: string } | null;
  user?: { id: number; name: string; email: string };
}
export interface Busy {
  equipmentId: number | null;
  startAt: string;
  endAt: string;
}

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }

  /** Mensaje listo para mostrar, con el detalle de validación si existe. */
  get full(): string {
    if (Array.isArray(this.details)) {
      const items = (this.details as { campo?: string; mensaje?: string }[])
        .map((d) => (d.campo ? `${d.campo}: ${d.mensaje}` : d.mensaje))
        .join(' · ');
      return `${this.message} (${items})`;
    }
    return this.message;
  }
}

const TOKEN_KEY = 'token';
let onUnauthorized: () => void = () => {};

export const session = {
  get token() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string | null) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* almacenamiento no disponible: la sesión dura solo mientras la pestaña esté abierta */
    }
  },
  onUnauthorized(fn: () => void) {
    onUnauthorized = fn;
  },
};

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Un 401 con sesión activa significa token vencido o usuario eliminado.
    if (res.status === 401 && session.token && !path.startsWith('/auth/')) onUnauthorized();
    throw new ApiError(res.status, data.error ?? 'Error inesperado', data.details);
  }
  return data as T;
}
