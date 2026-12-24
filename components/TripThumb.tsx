import { tripCover } from "@/lib/tripCover";
import type { Trip } from "@/lib/types";

/** A trip's picture on the trip list, in both apps: its own colours and the outline of its route. */
export function TripThumb({ trip }: { trip: Trip }) {
  const { sky, route } = tripCover(trip);
  const id = `cover-${trip.id}`;
  const end = route.at(-1);
  return (
    <svg className="trip-thumb" viewBox="0 0 48 48" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky[0]} />
          <stop offset="1" stopColor={sky[1]} />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="12" fill={`url(#${id})`} />
      {end ? (
        <>
          <polyline
            points={route.map((p) => p.join(",")).join(" ")}
            fill="none"
            stroke="#fff"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
          />
          <circle cx={route[0][0]} cy={route[0][1]} r="2.6" fill="#fff" />
          <circle cx={end[0]} cy={end[1]} r="3.4" fill={sky[1]} stroke="#fff" strokeWidth="2" />
        </>
      ) : (
        // No places yet: the logo's cards.
        <>
          <rect x="14" y="11" width="20" height="26" rx="4" fill="#fff" opacity=".45" transform="rotate(-8 24 24)" />
          <rect x="16" y="11" width="20" height="26" rx="4" fill="#fff" transform="rotate(6 26 24)" />
        </>
      )}
    </svg>
  );
}
