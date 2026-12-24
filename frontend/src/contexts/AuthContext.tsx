import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { openedSignedOut } from '@/lib/keptComparison';
import { clearResults, signedInAs } from '@/lib/keptResults';
import { authService, User, LoginRequest, RegisterRequest } from '@/services/auth';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (data: LoginRequest) => Promise<User>;
  register: (data: RegisterRequest) => Promise<User>;
  logout: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  /** Someone signed in or out in this tab, so the answer about the stored sign-in is too late. */
  const hasChanged = useRef(false);

  useEffect(() => {
    // Earlier versions kept a quiz here for a later sign-in.
    localStorage.removeItem('pendingQuizSave');
    // Check if user is already logged in on mount
    const initAuth = async () => {
      try {
        if (authService.isAuthenticated()) {
          const currentUser = await authService.getCurrentUser();
          if (hasChanged.current) return;
          if (currentUser) signedInAs(currentUser.id);
          setUser(currentUser);
        }
      } catch (error) {
        console.error('Failed to initialize auth:', error);
      } finally {
        if (!authService.isAuthenticated()) openedSignedOut(authService.isUnchecked());
        setLoading(false);
      }
    };

    initAuth();
  }, []);

  const login = async (data: LoginRequest) => {
    const response = await authService.login(data);
    hasChanged.current = true;
    signedInAs(response.user.id);
    setUser(response.user);
    return response.user;
  };

  const register = async (data: RegisterRequest) => {
    const response = await authService.register(data);
    hasChanged.current = true;
    signedInAs(response.user.id);
    setUser(response.user);
    return response.user;
  };

  const logout = () => {
    hasChanged.current = true;
    authService.logout();
    // The next person on this computer must not get this student's quiz.
    clearResults();
    setUser(null);
  };

  const value: AuthContextType = {
    user,
    loading,
    login,
    register,
    logout,
    isAuthenticated: user !== null,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
