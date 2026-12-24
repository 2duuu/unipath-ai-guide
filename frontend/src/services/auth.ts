import { getCopy } from '@/i18n';
import { responseError } from '@/services/errors';
import { hasStoredSignIn, hasTabSignIn, refuseTabToken, signInTab, signOutTab, tabToken, uncheckedTabToken } from '@/services/tabSignIn';

// Prefer env-configured backend base; otherwise use Vite proxy via relative /api
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL
  ? `${import.meta.env.VITE_API_BASE_URL}/api`
  : '/api';

export interface User {
  id: number;
  username: string;
  email: string;
  name: string | null;
  is_verified: boolean;
  created_at?: string;
}

export interface LoginRequest {
  username: string; // Can be username or email
  password: string;
}

export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
  name?: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: User;
}

type ApiValidationItem = {
  msg?: string;
};

const getApiErrorMessage = (payload: unknown, fallback: string): string => {
  if (!payload) return fallback;

  if (typeof payload === 'string') return payload;
  if (typeof payload !== 'object') return fallback;

  const { detail, message } = payload as { detail?: unknown; message?: unknown };
  if (typeof detail === 'string') return detail;

  if (Array.isArray(detail)) {
    const messages = detail
      .map((item: ApiValidationItem) => item?.msg)
      .filter((msg): msg is string => Boolean(msg));
    if (messages.length > 0) return messages.join('. ');
  }

  if (typeof message === 'string') return message;

  return fallback;
};

/** Whole minutes until another sign-in attempt is allowed, if the server says so. */
const waitMinutes = (response: Response): number | null => {
  const seconds = response.headers.get('Retry-After') ?? '';
  return /^\d+$/.test(seconds) ? Math.max(1, Math.ceil(Number(seconds) / 60)) : null;
};

class AuthService {
  async register(data: RegisterRequest): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      throw await responseError(response, 'Registration failed', getApiErrorMessage);
    }

    const authData: AuthResponse = await response.json();
    signInTab(authData.access_token, authData.refresh_token);
    return authData;
  }

  async login(data: LoginRequest): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      if (response.status === 429) {
        throw new Error(getCopy().auth.login.tooManyAttempts(waitMinutes(response)));
      }
      throw await responseError(response, 'Login failed', getApiErrorMessage);
    }

    const authData: AuthResponse = await response.json();
    signInTab(authData.access_token, authData.refresh_token);
    return authData;
  }

  async getCurrentUser(): Promise<User | null> {
    const token = tabToken();
    if (!token) {
      signOutTab(); // signed out in another tab while this one was opening
      return null;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/auth/me`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        // Only a refusal ends the sign-in. After another error, a reload tries again.
        if (response.status === 401) refuseTabToken(token);
        else uncheckedTabToken(token);
        return null;
      }

      return await response.json();
    } catch (error) {
      // No connection, or the page is being left.
      console.error('Failed to get current user:', error);
      uncheckedTabToken(token);
      return null;
    }
  }

  logout(): void {
    signOutTab();
  }

  isAuthenticated(): boolean {
    return hasTabSignIn();
  }

  /** Signed out in this tab only because the sign-in could not be checked. */
  isUnchecked(): boolean {
    return !hasTabSignIn() && hasStoredSignIn();
  }
}

export const authService = new AuthService();
