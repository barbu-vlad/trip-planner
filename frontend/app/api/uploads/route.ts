import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Image upload endpoint — the disk-backed half of the shared photo control.
 *
 * Accepts a multipart form with a single `file` field, validates it is a real
 * image under the size cap, stores it in UPLOAD_DIR under a random name and
 * returns the same-origin URL (`/uploads/<name>`) to persist on the entity.
 *
 * Serving + optimization is handled by app/uploads/[name]/route.ts and
 * next/image (same-origin, so the optimizer works with no extra config).
 *
 * NOTE: this endpoint is intentionally open (no login token required) so the
 * sign-up avatar can be attached before an account exists. It is protected by
 * a strict image allow-list, a size cap and a per-IP rate limit instead. If the
 * app ever becomes publicly reachable, gate it behind a session check.
 */

export const runtime = "nodejs";

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads");
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

// Simple in-memory per-IP rate limit (single-instance app; resets on restart).
const hits = new Map<string, number[]>();
const RATE_MAX = 40;
const RATE_WINDOW_MS = 10 * 60 * 1000;
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

export async function POST(req: Request) {
  if (rateLimited(clientIp(req))) {
    return NextResponse.json({ error: "Too many uploads — please try again later." }, { status: 429 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a multipart form with a `file` field." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
  }

  const ext = EXT_BY_MIME[file.type];
  if (!ext) {
    return NextResponse.json({ error: "Only JPEG, PNG, WebP or GIF images are accepted." }, { status: 415 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That image is larger than 10 MB." }, { status: 413 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "That file is empty." }, { status: 400 });
  }

  const name = `${randomUUID()}.${ext}`;
  try {
    await mkdir(UPLOAD_DIR, { recursive: true });
    await writeFile(path.join(UPLOAD_DIR, name), Buffer.from(await file.arrayBuffer()));
  } catch {
    return NextResponse.json({ error: "Could not store the image." }, { status: 500 });
  }

  return NextResponse.json({ url: `/uploads/${name}` });
}