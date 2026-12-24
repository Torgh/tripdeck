import { z } from "zod";
import { searchPlaces } from "@/lib/server/maps";
import { biasSchema, handle, langSchema, readBody } from "@/lib/server/http";

const schema = z.object({
  query: z.string().trim().min(2).max(2000),
  bias: biasSchema.optional(),
  lang: langSchema,
});

export const POST = handle(async (req) => {
  const { query, bias, lang } = await readBody(req, schema);
  return { places: await searchPlaces(query, { bias, lang, maxResults: 8 }) };
});
