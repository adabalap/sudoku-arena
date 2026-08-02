import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { api, ApiError } from "../api/client";

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  role: "admin" | "player";
  status: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  accessDeniedMessage: string | null;
  loginWithGoogleCredential: (credential: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Re-fetch the signed-in user, e.g. after they edit their profile. */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(
    null
  );

  const refreshMe = useCallback(async () => {
    try {
      const res = await api.get<{ user: AuthUser }>("/auth/me");
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const loginWithGoogleCredential = useCallback(async (credential: string) => {
    setAccessDeniedMessage(null);
    try {
      const res = await api.post<{ user: AuthUser }>("/auth/google/verify", {
        credential,
      });
      setUser(res.user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAccessDeniedMessage(err.message);
      } else {
        setAccessDeniedMessage(
          "Something went wrong signing you in. Please try again."
        );
      }
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    await api.post("/auth/logout");
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        accessDeniedMessage,
        loginWithGoogleCredential,
        logout,
        refreshUser: refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
