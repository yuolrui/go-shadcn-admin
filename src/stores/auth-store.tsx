import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest, registerUnauthorizedHandler, setAuthToken } from '@/src/lib/request';
import type { AuthProfileDTO, DataScopeSummary, MenuDTO, RoleSummary, UserDTO } from '@/src/types';

interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: UserDTO | null;
  roles: RoleSummary[];
  isSuperAdmin: boolean;
  permissions: string[];
  menus: MenuDTO[];
  dataScope: DataScopeSummary | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(false);
  const [profile, setProfile] = useState<AuthProfileDTO | null>(null);

  const clearSession = useCallback(() => {
    setAuthToken(null);
    setProfile(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    registerUnauthorizedHandler(clearSession);
  }, [clearSession]);

  const refreshProfile = useCallback(async () => {
    const res = await apiRequest<AuthProfileDTO>('get', '/auth/profile');
    setProfile(res.data);
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      setIsLoading(true);
      try {
        const loginRes = await apiRequest<{ token: string; user: UserDTO }>('post', '/auth/login', {
          data: { username, password },
        });
        setAuthToken(loginRes.data.token);
        const profileRes = await apiRequest<AuthProfileDTO>('get', '/auth/profile');
        queryClient.clear();
        setProfile(profileRes.data);
      } catch (err) {
        setAuthToken(null);
        setProfile(null);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('post', '/auth/logout');
    } catch {
      // Ignore logout failure when clearing client session
    } finally {
      clearSession();
    }
  }, [clearSession]);

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: Boolean(profile),
        isLoading,
        user: profile?.user ?? null,
        roles: profile?.roles ?? [],
        isSuperAdmin: profile?.isSuperAdmin ?? false,
        permissions: profile?.permissions ?? [],
        menus: profile?.menus ?? [],
        dataScope: profile?.dataScope ?? null,
        login,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
