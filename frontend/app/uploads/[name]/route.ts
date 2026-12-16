import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Serves uploaded images from UPLOAD_DIR at the same-origin URL
 * `/uploads/<name>` returned by the upload endpoint.
 *
 * Filenames are random UUIDs (no user-controlled paths), so lookups are safe;
 * we still strip any path separators defensively. Files are immutable, so they
 * are cached aggressively by the browser and the next/image optimizer.
 */

export const runtime = "nodejs";

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads");

const CONTENT_TYPE: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  // Shared booking confirmations / tickets and calendar files land here
  // too (share-target).
  ".pdf": "application/pdf",
  ".ics": "text/calendar; charset=utf-8",
};

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  // Defensive: a single path segment, no traversal.
  const safe = path.basename(name);
  const ext = path.extname(safe).toLowerCase();
  const type = CONTENT_TYPE[ext];
  if (!safe || !type) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const data = await readFile(path.join(UPLOAD_DIR, safe));
    return new NextResponse(data, {
      headers: {
        "Content-Type": type,
        // Immutable (random filename) — cache hard.
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}