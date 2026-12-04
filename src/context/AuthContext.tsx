import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthUser } from '../../lib/types';
import { apiFetch, onUnauthorized, setAuthToken } from '../utils/apiClient';

interface AuthContextValue {
  user: AuthUser | null;
  mode: 'google-sheets';
  loading: boolean;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const res = await apiFetch<{
        authenticated?: boolean;
        user: AuthUser | null;
      }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  // Sesi berakhir saat aplikasi sedang dipakai: kembalikan ke halaman login alih-alih error acak di tiap halaman.
  useEffect(
    () =>
      onUnauthorized(() => {
        setAuthToken(null);
        setUser(null);
      }),
    []
  );

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await apiFetch<{
      user: AuthUser;
      token?: string;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    if (res.token) setAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Tetap keluar di sisi klien walaupun request logout gagal (mis. offline).
    } finally {
      setAuthToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, mode: 'google-sheets', loading, login, logout, refreshSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
