"use client";

import AssetImage from "@/components/AssetImage";
import { Icon } from "@/components/Icon";

/**
 * Trip logo: the uploaded image when one exists, otherwise the emoji flag
 * (or a compass) as fallback.
 */
export default function TripLogo({
  logoUrl,
  flag,
  className = "",
  imgClassName = "",
}: {
  logoUrl?: string | null;
  flag?: string | null;
  className?: string;
  imgClassName?: string;
}) {
  if (logoUrl) {
    return (
      <AssetImage
        src={logoUrl}
        alt=""
        width={64}
        height={64}
        className={`block h-full w-full object-cover object-center ${className} ${imgClassName}`}
      />
    );
  }
  return (
    <span className={className}>
      {flag ? flag : <Icon name="compass" />}
    </span>
  );
}