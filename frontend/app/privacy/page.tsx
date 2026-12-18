import type { Metadata } from "next";
import Link from "next/link";
import LegalPage from "@/components/LegalPage";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${LEGAL.siteName} collects, uses and protects personal data (GDPR).`,
};

export default function PrivacyPage() {
  return (
    <LegalPage
      current="/privacy"
      title="Privacy Policy"
      intro="How we collect, use and protect your personal data when you use Trip Planner, in line with the EU General Data Protection Regulation (GDPR)."
    >
      <h2 id="controller">1. Who is responsible for your data</h2>
      <p>
        The data controller is <strong>{LEGAL.controllerName}</strong>, {LEGAL.controllerAddress}
        {LEGAL.registrationId ? ` (registration no. ${LEGAL.registrationId})` : ""}. You can reach us for any
        privacy matter at <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>.
        {LEGAL.dpoEmail && (
          <>
            {" "}
            Our Data Protection Officer: <a href={`mailto:${LEGAL.dpoEmail}`}>{LEGAL.dpoEmail}</a>.
          </>
        )}
      </p>
      <p>
        {LEGAL.siteName} ({LEGAL.siteUrl}) is a private, invite-only workspace where groups plan trips together:
        itineraries, maps, bookings and shared costs.
      </p>

      <h2 id="data">2. What personal data we process</h2>
      <h3>Account data</h3>
      <ul>
        <li>Username, first and last name, and an optional profile photo you choose to upload.</li>
        <li>
          Passkey credentials: a public key, credential ID, counter and transport hints. Your fingerprint, face or
          device PIN <strong>never leaves your device</strong> — we never receive biometric data. We do not store a
          password for members.
        </li>
        <li>Account status (pending, active, disabled), role (admin, editor, viewer) and the trips you are assigned to.</li>
        <li>Administrators additionally have a username and a salted <code>scrypt</code> password hash.</li>
      </ul>
      <h3>Trip content you or your group add</h3>
      <ul>
        <li>
          Itinerary items: flights (airline, flight number, booking reference, times), stays (name, address,
          booking link, photos), activities and transports, with notes and locations.
        </li>
        <li>
          Cost data: prices, currencies, who is assigned a share and who paid — this is personal data about the
          people in the trip.
        </li>
        <li>Photos, screenshots and PDFs you upload or paste into the Co-Pilot assistant.</li>
      </ul>
      <h3>Security and activity data</h3>
      <ul>
        <li>
          An <strong>audit log</strong> recording who did what and when (sign-ins, edits, deletions, account
          approvals), including a short human-readable summary.
        </li>
        <li>
          Failed administrator sign-in attempts, including the <strong>IP address</strong> they came from, and
          temporary in-memory counters of failed attempts per IP address to block brute-force attacks.
        </li>
        <li>
          Standard server and reverse-proxy logs (IP address, time, requested URL, browser user agent) kept by our
          hosting infrastructure for security and troubleshooting.
        </li>
      </ul>
      <h3>Share links</h3>
      <p>
        When an editor creates a read-only share link we store a random token, a salted hash of its password, the
        expiry date, whether sensitive data is hidden, who created it and when it was last opened. People who open a
        share link do not need an account and we do not set tracking identifiers for them.
      </p>
      <h3>Browser storage</h3>
      <p>
        We use local storage on your device to keep you signed in and, only with your consent, to remember
        preferences. Details are in our <Link href="/cookies">Cookie Policy</Link>.
      </p>

      <h2 id="purposes">3. Why we use it and on what legal basis</h2>
      <div className="legal-table">
        <table>
          <thead>
            <tr>
              <th>Purpose</th>
              <th>Data</th>
              <th>Legal basis (GDPR)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Create and run your account, sign you in with passkeys, let admins approve and assign you to trips</td>
              <td>Account data</td>
              <td>Art. 6(1)(b) – performing the service you requested</td>
            </tr>
            <tr>
              <td>Provide itineraries, maps, route calculation, cost splitting and share links</td>
              <td>Trip content, cost data</td>
              <td>Art. 6(1)(b) – performing the service</td>
            </tr>
            <tr>
              <td>Co-Pilot assistant: extract bookings from links, text, photos and PDFs you submit</td>
              <td>Whatever you choose to send</td>
              <td>Art. 6(1)(b) – a feature you actively use</td>
            </tr>
            <tr>
              <td>Keep the service secure, prevent abuse and brute-force attacks, keep an accountability trail of changes</td>
              <td>Audit log, IP addresses, server logs</td>
              <td>Art. 6(1)(f) – our legitimate interest in security and integrity</td>
            </tr>
            <tr>
              <td>Remember theme, filters, last opened trip and similar preferences on your device</td>
              <td>Preference storage</td>
              <td>Art. 6(1)(a) – your consent (revocable at any time) and Art. 5(3) ePrivacy</td>
            </tr>
            <tr>
              <td>Comply with legal obligations and defend legal claims</td>
              <td>As required</td>
              <td>Art. 6(1)(c) and (f)</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        We do <strong>not</strong> use your data for advertising, profiling, analytics or tracking, we do not sell
        it, and we make no decisions about you by purely automated means. The Co-Pilot only <em>proposes</em> items;
        nothing is saved until you press <em>Add</em>.
      </p>

      <h2 id="recipients">4. Who receives your data</h2>
      <p>
        Trip data is visible to the members of that trip according to their role, and to administrators. We rely on
        the following service providers, each only for the purpose shown:
      </p>
      <div className="legal-table">
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th>Purpose</th>
              <th>Data they receive</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Hosting infrastructure</td>
              <td>Running the application and database</td>
              <td>All data described above</td>
            </tr>
            <tr>
              <td>CARTO and OpenStreetMap (tile servers)</td>
              <td>Displaying map tiles in your browser</td>
              <td>Your IP address and the map area you view</td>
            </tr>
            <tr>
              <td>Nominatim (OpenStreetMap Foundation)</td>
              <td>Place and airport search, geocoding</td>
              <td>Your IP address and the text you search for</td>
            </tr>
            <tr>
              <td>OSRM routing service (project-osrm.org)</td>
              <td>Calculating driving routes and times</td>
              <td>Coordinates of trip stops and your IP address</td>
            </tr>
            <tr>
              <td>Overpass API (OpenStreetMap)</td>
              <td>“Nearby places” when you click the map (requested through our server)</td>
              <td>Coordinates of the clicked point</td>
            </tr>
            <tr>
              <td>Wikipedia / Wikimedia (through our server)</td>
              <td>Suggested activity photos and descriptions</td>
              <td>The activity title searched</td>
            </tr>
            <tr>
              <td>Anthropic (Claude)</td>
              <td>Co-Pilot assistant, only when you use it and it is enabled</td>
              <td>The messages, links, images and PDFs you submit, plus the current trip’s items for context</td>
            </tr>
            <tr>
              <td>AeroDataBox via RapidAPI</td>
              <td>Live flight status (if enabled)</td>
              <td>Flight number and date — no personal data</td>
            </tr>
            <tr>
              <td>open.er-api.com</td>
              <td>Currency exchange rates</td>
              <td>None (our server fetches public rates)</td>
            </tr>
            <tr>
              <td>TinyURL</td>
              <td>Optional shortening of share links</td>
              <td>The share URL you ask to shorten</td>
            </tr>
            <tr>
              <td>Booking.com image servers</td>
              <td>Displaying hotel photos you linked</td>
              <td>Your IP address when your browser loads the image</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        These providers act as independent controllers or as our processors depending on the service. We do not
        share data with anyone else unless the law requires it.
      </p>

      <h2 id="transfers">5. Transfers outside the EU/EEA</h2>
      <p>
        Some providers above (for example Anthropic, TinyURL and RapidAPI) are located in or process data in the
        United States. Where this happens we rely on an adequacy decision (such as the EU–US Data Privacy Framework)
        or on the European Commission’s Standard Contractual Clauses. Avoid pasting third-party sensitive data
        into the Co-Pilot if you are not comfortable with such a transfer.
      </p>

      <h2 id="retention">6. How long we keep data</h2>
      <ul>
        <li><strong>Account data</strong> — for as long as your account exists; deleted when an administrator removes your account or you ask us to.</li>
        <li><strong>Trip content and costs</strong> — for as long as the trip exists, or until you delete the item.</li>
        <li><strong>Share links</strong> — until they expire or are revoked.</li>
        <li><strong>Audit log</strong> — kept as long as needed for security and accountability, and reviewed periodically; we delete or anonymise entries about you on request where no overriding interest remains.</li>
        <li><strong>Failed-login counters</strong> — held in server memory only and cleared automatically.</li>
        <li><strong>Server logs</strong> — kept for a short period by the hosting infrastructure for security and troubleshooting.</li>
        <li><strong>Consent record</strong> — on your device only, re-requested after 12 months.</li>
      </ul>

      <h2 id="rights">7. Your rights</h2>
      <p>Under the GDPR you have the right to:</p>
      <ul>
        <li><strong>Access</strong> the personal data we hold about you and receive a copy;</li>
        <li><strong>Rectify</strong> inaccurate data (you can edit your name and photo in <em>My account</em>);</li>
        <li><strong>Erase</strong> your data (“right to be forgotten”);</li>
        <li><strong>Restrict</strong> processing in certain cases;</li>
        <li><strong>Data portability</strong> — receive your data in a structured, machine-readable format;</li>
        <li><strong>Object</strong> to processing based on legitimate interests;</li>
        <li><strong>Withdraw consent</strong> at any time via “Cookie settings”, without affecting earlier processing.</li>
      </ul>
      <p>
        To exercise a right, email <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>. We will answer
        within one month and may need to verify your identity. You also have the right to lodge a complaint with a
        supervisory authority — in {LEGAL.governingCountry}: <a href={LEGAL.authorityUrl}>{LEGAL.authorityName}</a> —
        or with the authority in your own EU country.
      </p>

      <h2 id="security">8. How we protect your data</h2>
      <ul>
        <li>Passwordless sign-in with passkeys (WebAuthn); admin and share-link passwords are stored only as salted hashes.</li>
        <li>Signed, expiring session tokens (7 days) and role-based access to each trip.</li>
        <li>Encrypted connections (HTTPS) in production and brute-force protection on administrator sign-in.</li>
        <li>Share links can hide sensitive information (per-person costs, payers and crew list) and can be revoked at any time.</li>
      </ul>
      <p>No system is perfectly secure; if a breach affects your rights we will notify you and the authority as the law requires.</p>

      <h2 id="children">9. Children</h2>
      <p>
        The service is not intended for people under 16. If you believe a child has created an account, contact us
        and we will delete it.
      </p>

      <h2 id="changes">10. Changes to this policy</h2>
      <p>
        We may update this policy when our practices change. The “last updated” date above shows the current
        version, and we will notify members of material changes in the app.
      </p>
    </LegalPage>
  );
}
