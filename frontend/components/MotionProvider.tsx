"use client";

import { MotionConfig } from "motion/react";

/** Root motion wrapper — honours the user's reduced-motion preference for
 *  every animated component in the app (revamp kit: MotionConfig reducedMotion). */
export default function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
