"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/Skeleton";

/**
 * Read-only map of a shared trip. Leaflet needs the DOM, so the heavy part
 * is dynamically imported client-side (same pattern as the app's MapLoader).
 */
const ShareMapView = dynamic(() => import("./ShareMapView"), {
  ssr: false,
  loading: () => <Skeleton className="h-[60vh] w-full rounded-2xl" />,
});

export default function ShareMapRoute() {
  return <ShareMapView />;
}