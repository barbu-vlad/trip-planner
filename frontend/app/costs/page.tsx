"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@heroui/react";
import { lastVisitedSlug } from "@/lib/trip";

/**
 * Legacy route: costs moved to /{slug}/costs. Redirect to the last visited
 * trip (or the trip list) so old bookmarks keep working.
 */
export default function CostsRedirect() {
  const router = useRouter();

  useEffect(() => {
    const slug = lastVisitedSlug();
    router.replace(slug ? `/${slug}/costs` : "/");
  }, [router]);

  return (
    <div className="flex justify-center py-20">
      <Spinner size="lg" color="accent" />
    </div>
  );
}