import { z } from "zod";
import { MAX_POINTS } from "@/lib/forecast";
import { fetchForecast } from "@/lib/forecastSource";
import { handle, latLngSchema, readBody } from "@/lib/server/http";

const pointSchema = latLngSchema.extend({ sea: z.boolean().optional() });

/** The daily weather forecast for the places of a trip's coming days. */
export const POST = handle(async (req) => {
  const { points } = await readBody(req, z.object({ points: z.array(pointSchema).min(1).max(MAX_POINTS) }));
  return { forecasts: await Promise.all(points.map(fetchForecast)) };
});
