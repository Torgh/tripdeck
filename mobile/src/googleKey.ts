/** The PC's browser key, only in builds made with it (.env.local); published builds have none. */
export const GOOGLE_KEY = import.meta.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || undefined;
