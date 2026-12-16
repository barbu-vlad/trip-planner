import type { ReactNode } from "react";
import ShareGate from "./ShareGate";

/**
 * Shared-trip routes (/share/<token>, /map, /costs): the gate handles the
 * password check and renders the read-only app chrome around every page.
 */
export const metadata = {
  title: "Shared trip · Trip Planner",
};

export default function ShareLayout({ children }: { children: ReactNode }) {
  return <ShareGate>{children}</ShareGate>;
}