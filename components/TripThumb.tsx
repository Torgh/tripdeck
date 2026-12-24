import { useMemo } from "react";
import { coverSrc } from "@/lib/tripCover";
import type { Trip } from "@/lib/types";

/** A trip's picture on the trip list, in both apps: the logo in its region's scene, or just the logo. */
export function TripThumb({ trip: { cover } }: { trip: Trip }) {
  const src = useMemo(() => coverSrc(cover), [cover]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="trip-thumb" />;
}
