import { z } from "zod";
import { osmArea } from "@/lib/server/osm";
import { handle, readBody } from "@/lib/server/http";

const schema = z.object({ query: z.string().trim().min(2).max(200) });

/** The region a trip's destination names, for the map and the search of a trip without places yet. */
export const POST = handle(async (req) => {
  const { query } = await readBody(req, schema);
  return { area: (await osmArea(query)) ?? null };
});
