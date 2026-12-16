import { readFileSync, writeFileSync } from "node:fs";

/**
 * Post-build manifest patcher (run by the Dockerfile after `next build`).
 *
 * Android/Chrome only registers the PWA as a share destination reliably
 * when share_target.action is an ABSOLUTE URL, but committing one would
 * pin every environment to a single domain. So the committed manifest
 * keeps a relative action (works for local dev), and the deployment
 * environment supplies the absolute one:
 *
 *   SHARE_TARGET_URL=https://trip.isabar.org/share-target
 *
 * When the variable is empty the relative action is kept untouched.
 */
const manifestPath = new URL("../public/manifest.webmanifest", import.meta.url);

const target = (process.env.SHARE_TARGET_URL || "").trim();
if (!target) {
  console.log(
    "[set-share-target] SHARE_TARGET_URL not set — keeping relative action"
  );
  process.exit(0);
}

try {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!manifest.share_target) {
    throw new Error("manifest has no share_target section");
  }
  const url = new URL(target);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    // Share targets need a trustworthy origin; warn loudly instead of
    // baking a URL that Chrome will silently reject.
    console.warn(
      `[set-share-target] WARNING: ${target} is not https — Chrome may ignore it`
    );
  }
  manifest.share_target.action = url.toString().replace(/\/$/, "");
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log(
    `[set-share-target] share_target.action -> ${manifest.share_target.action}`
  );
} catch (err) {
  console.error(`[set-share-target] failed: ${err.message}`);
  process.exit(1);
}