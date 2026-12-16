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
 *   photo(s)        → stored under /uploads, ?shared_photo=<name[,name…]>&shared_kind=…
 *   pdf / ics file  → stored under /uploads, same params, kind=pdf|ics
 *   link (incl. geo: pins) → ?shared_link=<url>&shared_title=<title>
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
  "text/calendar": "ics",
};

/** Collect EVERY shared file (share sheets often send several photos at
 *  once). Browsers name the field differently (file / media / images /
 *  photo), and one key can carry multiple entries. */
function sharedFiles(form: FormData): File[] {
  const out: File[] = [];
  for (const key of ["file", "media", "images", "photo"]) {
    for (const v of form.getAll(key)) if (v instanceof File) out.push(v);
  }
  return out;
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
    const files = sharedFiles(form);
    const usable = files.filter(
      (f) => EXT_BY_MIME[f.type] && f.size > 0 && f.size <= MAX_BYTES
    );

    // 1) Files were shared. Several photos → "images" (the assistant builds
    //    items from them, up to its 4-image budget); a single file keeps its
    //    own kind. Unusable files are skipped — a share that carried both a
    //    photo and a link still lands with whatever we can use.
    if (usable.length > 0) {
      await mkdir(UPLOAD_DIR, { recursive: true });
      const stored: { name: string; ext: string }[] = [];
      for (const f of usable) {
        const ext = EXT_BY_MIME[f.type];
        const name = `${randomUUID()}.${ext}`;
        await writeFile(path.join(UPLOAD_DIR, name), Buffer.from(await f.arrayBuffer()));
        stored.push({ name, ext });
      }
      const imageNames = stored.filter((s) => s.ext !== "pdf" && s.ext !== "ics");
      let kind: string;
      let names: string[];
      if (imageNames.length >= 2) {
        kind = "images";
        names = imageNames.map((s) => s.name);
      } else {
        const first = stored[0];
        kind = first.ext === "pdf" ? "pdf" : first.ext === "ics" ? "ics" : "image";
        names = [first.name];
      }
      const qs = new URLSearchParams({
        shared_photo: names.map(encodeURIComponent).join(","),
        shared_kind: kind,
      });
      return NextResponse.redirect(new URL(`/?${qs}`, appOrigin(req)), 303);
    }

    // 2) A link was shared (maps, booking sites, articles, geo: pins…).
    const rawUrl = String(form.get("url") || form.get("link") || "").trim();
    if (rawUrl && /^(https?:|geo:)/i.test(rawUrl)) {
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