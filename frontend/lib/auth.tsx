"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { AppUser } from "./types";

const TOKEN_KEY = "trip_planner_admin_token";
const USER_KEY = "trip_user";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

interface AuthState {
  token: string | null;
  user: AppUser | null;
  ready: boolean;
  isAdmin: boolean;
  /** True when the user may edit content of the given trip (admin or trip editor). */
  canEdit: (slug: string | null | undefined) => boolean;
  login: (username: string, password: string) => Promise<void>;
  /** Store a session returned by the passkey login endpoint. */
  setSession: (token: string, user: AppUser) => void;
  /** Replace the cached user after a profile edit (token unchanged). */
  saveUser: (user: AppUser) => void;
  logout: () => void;
  getToken: () => string | null;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const t = localStorage.getItem(TOKEN_KEY);
      const u = localStorage.getItem(USER_KEY);
      if (t) setToken(t);
      if (u) {
        try {
          setUser(JSON.parse(u));
        } catch {
          /* ignore corrupt cache */
        }
      }
    } catch {
      /* private mode etc. */
    }
    setReady(true);
  }, []);

  // Refresh the user (roles/memberships can change while signed in).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${BASE}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setUser(data.user);
        try {
          localStorage.setItem(USER_KEY, JSON.stringify(data.user));
        } catch {
          /* ignore */
        }
      } catch {
        /* offline — keep cached user */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || "Login failed");
    }
    const data = await res.json();
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
  }, []);

  const setSession = useCallback((t: string, u: AppUser) => {
    localStorage.setItem(TOKEN_KEY, t);
    localStorage.setItem(USER_KEY, JSON.stringify(u));
    setToken(t);
    setUser(u);
  }, []);

  const saveUser = useCallback((u: AppUser) => {
    setUser(u);
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(u));
    } catch {
      /* ignore */
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const canEdit = useCallback(
    (slug: string | null | undefined) => {
      if (!user || !slug) return false;
      if (user.role === "admin") return true;
      return user.trips.some((m) => m.slug === slug && m.role === "editor");
    },
    [user]
  );

  const value = useMemo<AuthState>(
    () => ({
      token,
      user,
      ready,
      isAdmin: user?.role === "admin",
      canEdit,
      login,
      setSession,
      saveUser,
      logout,
      getToken: () => token,
    }),
    [token, user, ready, canEdit, login, setSession, saveUser, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}