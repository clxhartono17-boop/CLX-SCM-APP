import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthUser } from '../../lib/types';
import { apiFetch, setAuthToken } from '../utils/apiClient';

interface AuthContextValue {
  user: AuthUser | null;
  mode: 'google-sheets' | 'sandbox';
  loading: boolean;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  demoLogin: (email: string) => Promise<AuthUser>;
  bootstrapAdmin: (email: string, userName: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mode, setMode] = useState<'google-sheets' | 'sandbox'>('sandbox');
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const res = await apiFetch<{
        authenticated?: boolean;
        user: AuthUser | null;
        mode: 'google-sheets' | 'sandbox';
      }>('/api/auth/me');
      setUser(res.user);
      setMode(res.mode);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await apiFetch<{
      user: AuthUser;
      token?: string;
      mode: 'google-sheets' | 'sandbox';
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    if (res.token) setAuthToken(res.token);
    setUser(res.user);
    setMode(res.mode);
    return res.user;
  }, []);

  const demoLogin = useCallback(async (email: string) => {
    const res = await apiFetch<{
      user: AuthUser;
      token?: string;
      mode: 'google-sheets' | 'sandbox';
    }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    if (res.token) setAuthToken(res.token);
    setUser(res.user);
    setMode(res.mode);
    return res.user;
  }, []);

  const bootstrapAdmin = useCallback(
    async (email: string, userName: string, password: string) => {
      const res = await apiFetch<{
        user: AuthUser;
        token?: string;
        mode: 'google-sheets' | 'sandbox';
      }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({ email, userName, password }),
      });
      if (res.token) setAuthToken(res.token);
      setUser(res.user);
      setMode(res.mode);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setAuthToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, mode, loading, login, demoLogin, bootstrapAdmin, logout, refreshSession }}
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
