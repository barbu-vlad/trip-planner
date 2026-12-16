import type { Metadata, Viewport } from "next";
import { Roboto, Roboto_Flex } from "next/font/google";
import "./globals.css";
import Shell from "../components/Shell";
import AuroraBackground from "../components/AuroraBackground";

/* Material 3 typography: Roboto for body/UI text, Roboto Flex as the public
   stand-in for Google Sans on display headings. */
const roboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "700"] });
const robotoFlex = Roboto_Flex({ subsets: ["latin"], variable: "--font-roboto-flex" });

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
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    siteName: "Trip Planner",
    title: "Trip Planner",
    description:
      "Interactive itineraries, maps and shared costs for your trips — pick a trip and dive in.",
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512, alt: "Trip Planner" }],
  },
  twitter: {
    card: "summary",
    title: "Trip Planner",
    description:
      "Interactive itineraries, maps and shared costs for your trips — pick a trip and dive in.",
    images: ["/icons/icon-512.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Trip Planner",
  },
};

export const viewport: Viewport = {
  themeColor: "#0F766E",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
      </head>
      <body
        className={`${roboto.className} ${robotoFlex.variable} min-h-screen bg-background text-foreground antialiased`}
      >
        <AuroraBackground />
        <Shell>{children}</Shell>
        <ServiceWorkerRegistrar />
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