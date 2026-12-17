import type { Metadata, Viewport } from "next";
import { Instrument_Serif, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import Shell from "../components/Shell";
import AuroraBackground from "../components/AuroraBackground";
import MotionProvider from "../components/MotionProvider";

/* 2026 editorial type system (revamp kit v2):
   - Instrument Serif  → destination titles & landing headlines (--font-display)
   - Plus Jakarta Sans → UI labels, nav pills, card body (--font-sans)
   - JetBrains Mono    → IATA codes, booking refs, OSRM telemetry, amounts */
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
});
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plus-jakarta-sans",
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
});

/* Absolute URLs for OG/Twitter crawlers — override NEXT_PUBLIC_APP_URL in
   production so share previews resolve outside localhost. */
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "Trip Planner",
    template: "%s · Trip Planner",
  },
  description:
    "Interactive itineraries, maps and shared costs for your trips — pick a trip and dive in.",
  applicationName: "Trip Planner",
  keywords: ["trip planner", "itinerary", "travel", "map", "costs", "shared trip"],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/brand/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    siteName: "Trip Planner",
    title: "Trip Planner",
    description:
      "Interactive itineraries, maps and shared costs for your trips — pick a trip and dive in.",
    images: [{ url: "/brand/og-image.png", width: 1200, height: 630, alt: "Trip Planner" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Trip Planner",
    description:
      "Interactive itineraries, maps and shared costs for your trips — pick a trip and dive in.",
    images: ["/brand/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Trip Planner",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B5D51",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${jakarta.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <link rel="icon" type="image/svg+xml" href="/brand/favicon.svg" />
        <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />
        {/* Apply the saved theme before first paint — no light-mode flash. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("tp-theme");if(t!=="light"&&t!=="dark")t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.classList.toggle("dark",t==="dark");document.documentElement.setAttribute("data-theme",t);}catch(e){}`,
          }}
        />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
      </head>
      <body
        className={`${jakarta.className} min-h-screen bg-background font-sans text-foreground antialiased`}
      >
        <MotionProvider>
          <AuroraBackground />
          <Shell>{children}</Shell>
          <ServiceWorkerRegistrar />
        </MotionProvider>
      </body>
    </html>
  );
}

function ServiceWorkerRegistrar() {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `
          if ('serviceWorker' in navigator) {
            window.addEventListener('load', function () {
              // Versioned URL: bypasses the browser's 24h script cache so
              // deploys replace the old service worker immediately.
              navigator.serviceWorker.register('/sw.js?v=5').catch(function () {});
            });
          }
        `,
      }}
    />
  );
}