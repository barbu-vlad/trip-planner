import type { Metadata } from "next";
import Link from "next/link";
import LegalPage from "@/components/LegalPage";
import CookieSettingsButton from "@/components/CookieSettingsButton";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Cookie Policy",
  description: `Which cookies and browser storage ${LEGAL.siteName} uses and how to control them.`,
};

export default function CookiePolicyPage() {
  return (
    <LegalPage
      current="/cookies"
      title="Cookie Policy"
      intro="Which cookies and similar browser storage Trip Planner uses, why, and how you can control them (ePrivacy Directive and GDPR)."
    >
      <h2 id="what">1. What this covers</h2>
      <p>
        “Cookies” in this policy means cookies and similar technologies that store or read information on your
        device, such as <em>local storage</em>, <em>session storage</em> and service-worker caches. {LEGAL.siteName}{" "}
        currently sets <strong>no HTTP cookies</strong>; it uses local and session storage instead. The same rules and
        your same choices apply.
      </p>
      <p>
        <strong>We do not use advertising, analytics, social-media or any other tracking technologies.</strong>
      </p>

      <h2 id="manage">2. Your choices</h2>
      <p>
        When you first visit you are asked to accept all, reject non-essential, or customise. Rejecting is as easy as
        accepting and the app works fully either way. You can change or withdraw your choice at any time:
      </p>
      <p>
        <CookieSettingsButton />
      </p>
      <p>
        Withdrawing consent immediately deletes the optional items from your device. You can also clear site data in
        your browser settings at any time.
      </p>

      <h2 id="necessary">3. Strictly necessary (always on)</h2>
      <p>
        These are required to provide the service you asked for, so they do not need consent (Art. 5(3) ePrivacy
        Directive).
      </p>
      <div className="legal-table">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Purpose</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>trip_planner_admin_token</code></td>
              <td>Local storage, first party</td>
              <td>Signed session token that keeps you signed in</td>
              <td>Until you sign out (token expires after 7 days)</td>
            </tr>
            <tr>
              <td><code>trip_user</code></td>
              <td>Local storage, first party</td>
              <td>Cached copy of your name, role and trip memberships for faster loading</td>
              <td>Until you sign out</td>
            </tr>
            <tr>
              <td><code>tp-consent</code></td>
              <td>Local storage, first party</td>
              <td>Remembers your cookie choice and when you made it (proof of consent)</td>
              <td>12 months</td>
            </tr>
            <tr>
              <td><code>share_pass_…</code></td>
              <td>Session storage, first party</td>
              <td>Keeps a share-link password for the open tab so you are not asked on every page</td>
              <td>Until the tab is closed</td>
            </tr>
            <tr>
              <td><code>assistant-seed</code></td>
              <td>Session storage, first party</td>
              <td>Briefly carries a photo or text you shared into the app to the Co-Pilot</td>
              <td>Until used / tab closed</td>
            </tr>
            <tr>
              <td>Service worker cache <code>trip-planner-…</code></td>
              <td>Cache storage, first party</td>
              <td>Lets the installed app open offline and load faster (app pages only; trip data is not cached)</td>
              <td>Until replaced by a newer version</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="preferences">4. Preferences (optional — only with your consent)</h2>
      <p>
        Without your consent these values live only in memory for the current page visit and are never written to
        your device.
      </p>
      <div className="legal-table">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Purpose</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>tp-theme</code></td>
              <td>Local storage, first party</td>
              <td>Remembers light or dark mode</td>
              <td>Until you withdraw consent or clear data</td>
            </tr>
            <tr>
              <td><code>trip_status_filter</code></td>
              <td>Local storage, first party</td>
              <td>Remembers your All / Confirmed / Drafts filter</td>
              <td>Until you withdraw consent or clear data</td>
            </tr>
            <tr>
              <td><code>last_trip_slug</code></td>
              <td>Local storage, first party</td>
              <td>Remembers the last trip you opened (for old bookmarks)</td>
              <td>Until you withdraw consent or clear data</td>
            </tr>
            <tr>
              <td><code>airport-coords-v2</code></td>
              <td>Local storage, first party</td>
              <td>Caches airport coordinates so flight arcs load without repeated look-ups</td>
              <td>Up to 90 days</td>
            </tr>
            <tr>
              <td><code>pwa-dismissed</code></td>
              <td>Local storage, first party</td>
              <td>Remembers that you dismissed the “install app” suggestion</td>
              <td>Until you withdraw consent or clear data</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="third-party">5. Third-party content</h2>
      <p>
        Maps, place search, routing and hotel photos are loaded from third-party servers (for example CARTO,
        OpenStreetMap, Nominatim, OSRM and Booking.com image servers). When your browser requests them, those
        providers receive your IP address and technical data. They are needed to display the content you asked for
        and are described in our <Link href="/privacy#recipients">Privacy Policy</Link>. We do not embed any of their
        tracking scripts.
      </p>

      <h2 id="browser">6. Browser controls</h2>
      <p>
        You can block or delete site data in your browser (Chrome, Firefox, Safari and Edge all offer this under
        Settings → Privacy). Blocking <em>necessary</em> storage will prevent you from staying signed in.
      </p>

      <h2 id="changes">7. Changes and contact</h2>
      <p>
        If we add or change categories of storage we will update this page and ask for your consent again. Questions:{" "}
        <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>. See also our{" "}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </LegalPage>
  );
}
