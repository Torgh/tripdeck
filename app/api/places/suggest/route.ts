import { z } from "zod";
import { osmSuggest } from "@/lib/server/osm";
import { biasSchema, handle, langSchema, readBody } from "@/lib/server/http";

const schema = z.object({
  query: z.string().trim().min(2).max(200),
  bias: biasSchema.optional(),
  lang: langSchema,
  anywhere: z.boolean().optional(),
});

/** Suggestions while one types: always OpenStreetMap's, as Google bills every request. */
export const POST = handle(async (req) => {
  const { query, bias, lang, anywhere } = await readBody(req, schema);
  return { places: await osmSuggest(query, { bias, lang, anywhere, maxResults: 5 }) };
});
