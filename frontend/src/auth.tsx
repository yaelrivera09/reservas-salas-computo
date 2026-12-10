import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, session, type User } from './api';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    session.set(null);
    setUser(null);
  }, []);

  useEffect(() => {
    session.onUnauthorized(logout);
    if (!session.token) {
      setLoading(false);
      return;
    }
    api<User>('/users/me')
      .then(setUser)
      .catch(() => session.set(null))
      .finally(() => setLoading(false));
  }, [logout]);

  const value = useMemo<AuthState>(() => {
    const start = (r: { user: User; token: string }) => {
      session.set(r.token);
      setUser(r.user);
    };
    return {
      user,
      loading,
      logout,
      login: async (email, password) => start(await api('/auth/login', { method: 'POST', body: { email, password } })),
      register: async (name, email, password) =>
        start(await api('/auth/register', { method: 'POST', body: { name, email, password } })),
    };
  }, [user, loading, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fuera de AuthProvider');
  return ctx;
}
