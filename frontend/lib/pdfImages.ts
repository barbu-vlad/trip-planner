"use client";

/**
 * Pure client-side PDF photo extractor (zero external dependencies).
 *
 * Most photos inside travel PDFs (itineraries, tour brochures, hotel/activity
 * confirmations) are stored as DCTDecode JPEG streams (FF D8 FF ... FF D9).
 * We parse JPEG segment lengths so embedded EXIF thumbnails don't prematurely
 * terminate the scan, validate each candidate with an offscreen Image
 * (filtering out tiny icons/barcodes < 180×120), and downscale to a clean
 * JPEG data URL ready to attach to any proposal card.
 */

function findJpegEnd(bytes: Uint8Array, start: number): number {
  let pos = start + 2; // skip FF D8
  const len = bytes.length;
  while (pos + 1 < len) {
    if (bytes[pos] !== 0xff) return -1;
    // Skip fill bytes (FF FF ...)
    while (pos < len && bytes[pos] === 0xff) pos++;
    if (pos >= len) return -1;
    const marker = bytes[pos++];
    if (marker === 0xd9) return pos; // EOI
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }
    if (pos + 2 > len) return -1;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > len) return -1;
    pos += segLen;

    // After Start of Scan (0xDA), scan entropy-coded data until the next marker.
    if (marker === 0xda) {
      while (pos + 1 < len) {
        if (bytes[pos] === 0xff) {
          const next = bytes[pos + 1];
          if (next === 0x00) {
            pos += 2; // byte-stuffed 0xFF
            continue;
          }
          if (next === 0xd9) return pos + 2; // EOI
          if (next >= 0xd0 && next <= 0xd7) {
            pos += 2; // restart marker
            continue;
          }
          if (next === 0xff) {
            pos++;
            continue;
          }
          // Another marker (e.g. progressive JPEG second scan) — resume outer loop.
          break;
        }
        pos++;
      }
    }
  }
  return -1;
}

function decodeAndDownscale(blob: Blob, maxSide = 1024): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      // Skip tiny icons, spacers, QR codes, or ultra-thin banners.
      if (img.naturalWidth < 180 || img.naturalHeight < 120) {
        resolve(null);
        return;
      }
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio > 5 || ratio < 0.2) {
        resolve(null);
        return;
      }
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** Extract up to `maxImages` real photos embedded inside a PDF File. */
export async function extractPdfImages(file: File, maxImages = 12): Promise<string[]> {
  try {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const candidates: Uint8Array[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < bytes.length - 4; i++) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
        const m = bytes[i + 3];
        // Valid JPEG second marker byte
        if (
          (m >= 0xe0 && m <= 0xef) ||
          m === 0xdb ||
          m === 0xc0 ||
          m === 0xc2 ||
          m === 0xc4 ||
          m === 0xfe
        ) {
          const end = findJpegEnd(bytes, i);
          if (end > i) {
            const size = end - i;
            if (size >= 6_000 && size <= 5_000_000) {
              const sig = `${size}:${bytes[i + 20]}:${bytes[i + 40]}:${bytes[end - 20]}`;
              if (!seen.has(sig)) {
                seen.add(sig);
                candidates.push(bytes.subarray(i, end));
              }
            }
            i = end - 1;
            if (candidates.length >= maxImages * 2) break;
          }
        }
      }
    }

    const out: string[] = [];
    for (const slice of candidates) {
      if (out.length >= maxImages) break;
      const copy = new Uint8Array(slice.byteLength);
      copy.set(slice);
      const dataUrl = await decodeAndDownscale(new Blob([copy], { type: "image/jpeg" }));
      if (dataUrl) out.push(dataUrl);
    }
    return out;
  } catch {
    return [];
  }
}
