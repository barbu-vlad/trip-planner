"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@heroui/react";
import { lastVisitedSlug } from "@/lib/trip";

/**
 * Legacy route: the map moved to /{slug}/map. Redirect to the last visited
 * trip (or the trip list) so old bookmarks and PWA links keep working.
 */
export default function MapRedirect() {
  const router = useRouter();

  useEffect(() => {
    const slug = lastVisitedSlug();
    router.replace(slug ? `/${slug}/map` : "/");
  }, [router]);

  return (
    <div className="flex justify-center py-20">
      <Spinner size="lg" color="accent" />
    </div>
  );
}