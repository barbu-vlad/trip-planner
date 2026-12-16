const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
/** Exposed for unauthenticated callers (the public share pages). */
export const API_BASE = BASE;
const TOKEN_KEY = "trip_planner_admin_token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let token: string | null = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }

  const res = await fetch(`${BASE}/api${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    cache: "no-store",
    ...init,
  });

  if (!res.ok) {
    const body = await res.text();
    let message = body;
    try {
      message = JSON.parse(body).error || body;
    } catch {
      /* keep raw text */
    }
    throw new ApiError(`API ${path} failed (${res.status}): ${message}`, res.status);
  }
  return res.json();
}

export const api = {
  list: <T,>(path: string) => req<T[]>(path),
  get: <T,>(path: string) => req<T>(path),
  create: <T,>(path: string, data: Record<string, unknown>) =>
    req<T>(path, { method: "POST", body: JSON.stringify(data) }),
  update: <T,>(path: string, id: number, data: Record<string, unknown>) =>
    req<T>(`${path}/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  put: <T,>(path: string, data: Record<string, unknown>) =>
    req<T>(path, { method: "PUT", body: JSON.stringify(data) }),
  remove: (path: string, id: number) =>
    req<{ ok: boolean }>(`${path}/${id}`, { method: "DELETE" }),
};