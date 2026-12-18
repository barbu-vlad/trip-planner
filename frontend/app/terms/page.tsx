import type { Metadata } from "next";
import Link from "next/link";
import LegalPage from "@/components/LegalPage";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: `Terms and conditions for using ${LEGAL.siteName}.`,
};

export default function TermsPage() {
  return (
    <LegalPage
      current="/terms"
      title="Terms & Conditions"
      intro="The rules for using Trip Planner. Please read them before creating an account."
    >
      <h2 id="provider">1. Who we are and acceptance</h2>
      <p>
        {LEGAL.siteName} ({LEGAL.siteUrl}) is operated by <strong>{LEGAL.controllerName}</strong>,{" "}
        {LEGAL.controllerAddress}
        {LEGAL.registrationId ? ` (registration no. ${LEGAL.registrationId})` : ""} (“we”, “us”). Contact:{" "}
        <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>. By creating an account or using the
        service you agree to these Terms and acknowledge our <Link href="/privacy">Privacy Policy</Link> and{" "}
        <Link href="/cookies">Cookie Policy</Link>. If you do not agree, do not use the service.
      </p>

      <h2 id="service">2. The service</h2>
      <p>
        {LEGAL.siteName} is a private workspace for planning trips with other people: itineraries, maps and routes,
        bookings, shared costs and read-only share links, plus an optional AI-assisted booking assistant
        (“Co-Pilot”). It is provided free of charge unless we tell you otherwise.
      </p>

      <h2 id="accounts">3. Accounts and access</h2>
      <ul>
        <li>The service is invite-only: a new account stays <em>pending</em> until an administrator activates it and assigns you to a trip.</li>
        <li>You must be at least 16 years old and provide accurate information.</li>
        <li>You sign in with a passkey. You are responsible for your devices and for any activity under your account; tell us promptly if a device is lost or compromised.</li>
        <li>Roles: <em>viewers</em> can read a trip, <em>editors</em> can change its content, <em>administrators</em> also manage accounts and trips. Administrators may approve, disable or delete accounts.</li>
      </ul>

      <h2 id="use">4. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>break the law or infringe the rights of others, including privacy rights of your travel companions;</li>
        <li>upload unlawful, abusive, malicious or infringing content, or malware;</li>
        <li>attempt to access accounts, trips or data you are not authorised to see, or probe, overload or disrupt the service (including by automated means);</li>
        <li>circumvent security, sign-in limits or share-link restrictions;</li>
        <li>resell the service or use it for purposes other than planning your own trips.</li>
      </ul>

      <h2 id="content">5. Your content</h2>
      <p>
        You keep ownership of what you add (itineraries, notes, photos, documents). You grant us a limited,
        non-exclusive licence to store, display and process it solely to operate the service for you and the members
        of your trip. You confirm that you have the right to add it and, where it contains other people’s personal
        data (names, booking details, cost shares), that you may lawfully share it with the trip group.
      </p>

      <h2 id="ai">6. AI assistant</h2>
      <p>
        The Co-Pilot sends what you submit to an AI provider (see our <Link href="/privacy#recipients">Privacy Policy</Link>)
        and returns <em>suggestions</em>. AI output can be incomplete or wrong. Nothing is saved until you confirm it.
        You must check prices, dates, names and booking references against the original booking before relying on
        them.
      </p>

      <h2 id="info">7. Costs, maps and travel information</h2>
      <p>
        Cost splits, “settle up” suggestions, currency conversions (based on publicly available exchange rates),
        driving distances and times, flight status and map data are provided <strong>for information only</strong>{" "}
        and may be inaccurate or out of date. They are not financial, legal or travel advice. You are responsible for
        your bookings, travel documents, visas, insurance and driving safely and lawfully. Map data © OpenStreetMap
        contributors; routing by OSRM; tiles by CARTO.
      </p>

      <h2 id="sharing">8. Share links</h2>
      <p>
        Editors can create read-only links protected by a password. Anyone who has both the link and password can see
        the trip view you chose to expose. You are responsible for who you send them to and for revoking them when no
        longer needed. Third-party link shorteners may be used at your request.
      </p>

      <h2 id="third">9. Third-party services and links</h2>
      <p>
        The service relies on and links to third parties (for example Booking.com, airlines, map and AI providers).
        We do not control them and are not responsible for their content, availability or terms.
      </p>

      <h2 id="availability">10. Availability and changes</h2>
      <p>
        We try to keep the service running but do not guarantee uninterrupted or error-free operation, and we may
        change, suspend or discontinue features. Keep your own copy of anything important (for example booking
        confirmations).
      </p>

      <h2 id="liability">11. Liability</h2>
      <p>
        The service is provided “as is” and “as available”. To the maximum extent permitted by law we are not liable
        for indirect or consequential loss, lost bookings, missed trips or extra costs resulting from errors in the
        data, AI suggestions, third-party services or downtime. Nothing in these Terms excludes or limits liability
        that cannot be excluded by law — including liability for intent or gross negligence, for death or personal
        injury, or any mandatory rights you have as a consumer.
      </p>

      <h2 id="termination">12. Suspension and termination</h2>
      <p>
        You may stop using the service and ask us to delete your account at any time. We may suspend or terminate
        accounts that breach these Terms or put the service or others at risk. On termination your access ends;
        see the <Link href="/privacy#retention">Privacy Policy</Link> for what happens to your data.
      </p>

      <h2 id="ip">13. Intellectual property</h2>
      <p>
        The software, design and branding of {LEGAL.siteName} belong to us or our licensors. Open-source components
        remain under their own licences. These Terms give you no rights in them beyond using the service.
      </p>

      <h2 id="law">14. Governing law and disputes</h2>
      <p>
        These Terms are governed by the laws of {LEGAL.governingCountry}, without affecting the mandatory consumer
        protection rules of the country where you live. Courts of {LEGAL.governingCountry} are competent unless
        mandatory law gives you the right to bring proceedings elsewhere. We encourage you to contact us first so we
        can try to resolve any issue amicably.
      </p>

      <h2 id="changes">15. Changes to these Terms</h2>
      <p>
        We may update these Terms. We will give notice of material changes in the app, and continued use after the
        effective date means you accept them. If you disagree, stop using the service and ask us to delete your
        account.
      </p>
    </LegalPage>
  );
}
