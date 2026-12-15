"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "./Skeleton";
import { ChatAssistant } from "./ChatAssistant";

const TripMap = dynamic(() => import("./TripMap"), {
  ssr: false,
  loading: () => <Skeleton className="h-[60vh] w-full rounded-2xl" />,
});

export default function MapLoader() {
  return (
    <>
      <TripMap />
      {/* Booking assistant is available on the map page too. */}
      <ChatAssistant />
    </>
  );
}
