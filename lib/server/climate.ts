import type { MonthClimate } from "../climate";
import { climateUrl, fetchClimate } from "../climateSource";
import type { LatLng } from "../types";
import { DAY_MS, DiskCache } from "./cache";

export { climateUrl };

// Averages over ten years hardly change: keep them for half a year.
const climateCache = new DiskCache<MonthClimate[]>("climate", 180 * DAY_MS);

/** The typical weather month by month at `at`, from the last ten years. */
export function climateAt(at: LatLng): Promise<MonthClimate[]> {
  const url = climateUrl(at);
  return climateCache.getOrFetch(url, () => fetchClimate(url));
}
