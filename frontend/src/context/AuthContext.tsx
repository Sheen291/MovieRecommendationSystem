import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { UserProfileResponse } from '../types/api';
import { userApi } from '../api/services';

interface AuthContextType {
  user: UserProfileResponse | null;
  token: string | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (token: string, initialUserData?: Partial<UserProfileResponse>) => Promise<void>;
  logout: () => void;
  refreshProfile: () => Promise<UserProfileResponse | null>;
  setNeedsOnboarding: (val: boolean) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('token'));
  const [user, setUser] = useState<UserProfileResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshProfile = useCallback(async (): Promise<UserProfileResponse | null> => {
    const curToken = localStorage.getItem('token');
    if (!curToken) {
      setUser(null);
      setLoading(false);
      return null;
    }

    try {
      const profile = await userApi.getMe();
      setUser(profile);
      return profile;
    } catch (err) {
      console.error('Failed to fetch user profile:', err);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      refreshProfile();
    } else {
      setUser(null);
      setLoading(false);
    }
  }, [token, refreshProfile]);

  const login = async (newToken: string, initialUserData?: Partial<UserProfileResponse>) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    if (initialUserData) {
      setUser((prev) => ({ ...(prev || {}), ...initialUserData } as UserProfileResponse));
    }
    await refreshProfile();
  };

  const logout = () => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
  };

  const setNeedsOnboarding = (val: boolean) => {
    if (user) {
      setUser({ ...user, needsOnboarding: val });
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        loading,
        login,
        logout,
        refreshProfile,
        setNeedsOnboarding,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

