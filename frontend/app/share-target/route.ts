import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Web Share Target landing route. When a user shares a photo from another
 * app (Google Photos, Chrome, …) into the installed PWA, the OS POSTs the
 * file here. We store it like any other upload and hand it back to the app
 * via /?shared_photo=<name>, where the assign flow lets the user pick the
 * trip + stay/activity the picture belongs to — no copy-pasting titles.
 */

export const runtime = "nodejs";

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads");
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB, same cap as /api/uploads
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** Browsers name the shared file differently (file / media / images / photo). */
function sharedFile(form: FormData): File | null {
  for (const key of ["file", "media", "images", "photo"]) {
    const single = form.get(key);
    if (single instanceof File) return single;
    const all = form.getAll(key);
    const found = all.find((v): v is File => v instanceof File);
    if (found) return found;
  }
  return null;
}

/**
 * Where redirects land. NEVER derive this from req.url: behind a reverse
 * proxy the Host header the Next server sees can be the upstream address
 * (in production that was literally 0.0.0.0:3000), and every share then
 * bounced the browser to an unreachable origin. PUBLIC_URL — the same
 * canonical frontend URL the API uses for passkey origin checks — is the
 * trustworthy source; req.url is only the local-dev fallback.
 */
function appOrigin(req: Request): string {
  const configured = process.env.PUBLIC_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return new URL(req.url).origin;
}

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = sharedFile(form);
    const ext = file ? EXT_BY_MIME[file.type] : undefined;
    if (!file || !ext || file.size === 0 || file.size > MAX_BYTES) {
      // Nothing usable shared — land on the app without the photo.
      return NextResponse.redirect(new URL("/", appOrigin(req)), 303);
    }
    const name = `${randomUUID()}.${ext}`;
    await mkdir(UPLOAD_DIR, { recursive: true });
    await writeFile(path.join(UPLOAD_DIR, name), Buffer.from(await file.arrayBuffer()));
    return NextResponse.redirect(
      new URL(`/?shared_photo=${encodeURIComponent(name)}`, appOrigin(req)),
      303
    );
  } catch {
    return NextResponse.redirect(new URL("/", appOrigin(req)), 303);
  }
}

/** Direct visit (no shared payload) — just go to the app. */
export function GET(req: Request) {
  return NextResponse.redirect(new URL("/", appOrigin(req)), 303);
}