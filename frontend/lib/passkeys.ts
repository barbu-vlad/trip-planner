"use client";

import { startRegistration, startAuthentication } from "@simplewebauthn/browser";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

/**
 * Passkey signup: username + first/last name + optional avatar, then a
 * WebAuthn registration ceremony. The account is created as 'pending' —
 * an admin must activate it.
 */
export async function signupWithPasskey(data: {
  username: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  inviteToken?: string;
}): Promise<{ message: string }> {
  const { registrationId, options } = await post<{ registrationId: string; options: unknown }>(
    "/auth/signup",
    data
  );
  const credential = await startRegistration({ optionsJSON: options as Parameters<typeof startRegistration>[0]["optionsJSON"] });
  return post("/auth/signup/verify", { registrationId, credential });
}

/** Passkey login: username first (the server finds the account), then the ceremony. */
export async function loginWithPasskey<T>(username: string): Promise<T> {
  const { authId, options } = await post<{ authId: string; options: unknown }>(
    "/auth/passkey/login/options",
    { username }
  );
  const credential = await startAuthentication({ optionsJSON: options as Parameters<typeof startAuthentication>[0]["optionsJSON"] });
  return post("/auth/passkey/login/verify", { authId, credential });
}

/**
 * Register an additional passkey for the current device. Requires an active
 * session: passkeys are device-bound, so this is how users add a passkey to
 * a second device (e.g. when passkeys don't sync via iCloud/Google).
 */
export async function registerAnotherPasskey(): Promise<void> {
  let token: string | null = null;
  try {
    token = localStorage.getItem("trip_planner_admin_token");
  } catch {
    /* private mode */
  }
  if (!token) throw new Error("Sign in first");

  const post = async (path: string, body: Record<string, unknown>) => {
    const res = await fetch(`${BASE}/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  };

  const { registrationId, options } = await post("/auth/passkeys/register/options", {});
  const credential = await startRegistration({ optionsJSON: options as Parameters<typeof startRegistration>[0]["optionsJSON"] });
  await post("/auth/passkeys/register/verify", { registrationId, credential });
}

/**
 * Resize an image file to a small square JPEG data URL (for avatars stored
 * directly in the users table — no file storage needed).
 */
export function fileToAvatarDataUrl(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas not supported"));
      // Center-crop to a square.
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) / 2;
      const sy = (img.height - side) / 2;
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image"));
    };
    img.src = url;
  });
}