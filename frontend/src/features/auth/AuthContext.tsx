import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { registerUnauthorizedHandler } from '../../shared/api/axiosClient';
import { fetchCurrentUserRequest, loginRequest } from './authApi';
import { clearAuthSession, getStoredToken, getStoredUser, setAuthSession } from './authStorage';
import type { AuthUser, LoginPayload } from './auth.types';
import { AuthContext } from './useAuth';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser());
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const logout = useCallback(() => {
    clearAuthSession();
    setUser(null);
    queryClient.clear();
    void navigate('/login', { replace: true });
  }, [navigate, queryClient]);

  useEffect(() => {
    const unregister = registerUnauthorizedHandler(() => {
      setUser(null);
      queryClient.clear();
      void navigate('/login', { replace: true });
    });
    return unregister;
  }, [navigate, queryClient]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      return;
    }

    let isMounted = true;
    fetchCurrentUserRequest()
      .then((currentUser) => {
        if (!isMounted) return;
        setAuthSession(token, currentUser);
        setUser(currentUser);
      })
      .catch(() => {
        if (!isMounted) return;
        clearAuthSession();
        setUser(null);
      })
      .finally(() => {
        if (isMounted) {
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const login = useCallback(async (payload: LoginPayload) => {
    const result = await loginRequest(payload);
    setAuthSession(result.accessToken, result.user);
    setUser(result.user);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user && getStoredToken()),
        isLoading,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
