"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "./Skeleton";

/** Embedded map for the split-screen itinerary workspace (right pane).
 *  Same component as the full map page, in `embedded` mode: no hero, filters
 *  or leg accordions — just the interactive map with search + route HUD. */
const TripMap = dynamic(() => import("./TripMap"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full rounded-2xl" />,
});

export default function ItineraryMapPane() {
  return <TripMap embedded />;
}