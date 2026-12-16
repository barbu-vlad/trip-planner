import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Web Share Target landing route. Anything shareable from another app can
 * land here — a photo, a booking-confirmation PDF, a link (maps, booking
 * sites, articles) or plain text — and is handed back to the app through
 * query params, where the capture dialog lets the user assign or forward it
 * to the booking assistant. No copy-pasting anywhere.
 *
 *   photo/pdf file  → stored under /uploads, ?shared_photo=<name>&shared_kind=…
 *   link            → ?shared_link=<url>&shared_title=<title>
 *   plain text      → ?shared_text=<text>
 */

export const runtime = "nodejs";

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads");
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB, same cap as /api/uploads
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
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

    // 1) A file was shared (photo or PDF) — store it and hand back its name.
    if (file) {
      const ext = EXT_BY_MIME[file.type];
      if (ext && file.size > 0 && file.size <= MAX_BYTES) {
        const name = `${randomUUID()}.${ext}`;
        await mkdir(UPLOAD_DIR, { recursive: true });
        await writeFile(path.join(UPLOAD_DIR, name), Buffer.from(await file.arrayBuffer()));
        const kind = ext === "pdf" ? "pdf" : "image";
        return NextResponse.redirect(
          new URL(
            `/?shared_photo=${encodeURIComponent(name)}&shared_kind=${kind}`,
            appOrigin(req)
          ),
          303
        );
      }
      // Unusable file (bad type / oversize) — fall through to link/text so a
      // share that carried both still lands with whatever we can use.
    }

    // 2) A link was shared (maps, booking sites, articles…).
    const rawUrl = String(form.get("url") || form.get("link") || "").trim();
    if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
      const title = String(form.get("title") || "").trim().slice(0, 200);
      const qs = new URLSearchParams({ shared_link: rawUrl });
      if (title) qs.set("shared_title", title);
      return NextResponse.redirect(new URL(`/?${qs}`, appOrigin(req)), 303);
    }

    // 3) Plain text (addresses, notes, opening hours…).
    const text = String(form.get("text") || "").trim().slice(0, 2000);
    if (text) {
      return NextResponse.redirect(
        new URL(`/?shared_text=${encodeURIComponent(text)}`, appOrigin(req)),
        303
      );
    }

    // Nothing usable shared — land on the app without a capture.
    return NextResponse.redirect(new URL("/", appOrigin(req)), 303);
  } catch {
    return NextResponse.redirect(new URL("/", appOrigin(req)), 303);
  }
}

/** Direct visit (no shared payload) — just go to the app. */
export function GET(req: Request) {
  return NextResponse.redirect(new URL("/", appOrigin(req)), 303);
}