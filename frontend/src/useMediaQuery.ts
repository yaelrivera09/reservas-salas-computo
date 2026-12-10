import { useSyncExternalStore } from 'react';

/** true mientras la consulta CSS coincida (p. ej. '(max-width: 760px)'); se actualiza al cambiar el tamaño. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', notify);
      return () => mq.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * Punto de corte del menú lateral: por debajo, la navegación va en un panel y no en la barra.
 * Con las seis opciones del administrador, más el tema y el usuario, la barra horizontal mide unos
 * 1150 px (medido); a 800 px se partía en tres filas y a 1100 px en dos. Se deja margen para nombres largos.
 */
export const MOBILE_QUERY = '(max-width: 1200px)';
