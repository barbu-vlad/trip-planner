import type { Metadata, Viewport } from "next";
import { Roboto, Roboto_Flex } from "next/font/google";
import "./globals.css";
import Shell from "../components/Shell";
import AuroraBackground from "../components/AuroraBackground";

/* Material 3 typography: Roboto for body/UI text, Roboto Flex as the public
   stand-in for Google Sans on display headings. */
const roboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "700"] });
const robotoFlex = Roboto_Flex({ subsets: ["latin"], variable: "--font-roboto-flex" });

export const metadata: Metadata = {
  title: "Trip Planner",
  description:
    "Interactive itineraries, maps and shared costs for your trips — pick a trip and dive in.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Trip Planner",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B57D0",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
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
              navigator.serviceWorker.register('/sw.js?v=4').catch(function () {});
            });
          }
        `,
      }}
    />
  );
}