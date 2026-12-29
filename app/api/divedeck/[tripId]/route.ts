import { z } from "zod";
import { diveDeckTrip, sendPacked, sendPlan, sendTick } from "@/lib/server/diveDeck";
import { assertLocal, handle, langSchema, readBody } from "@/lib/server/http";

type Ctx = { params: Promise<{ tripId: string }> };

const short = z.string().max(300);
const planSchema = z.object({
  name: short,
  destination: short.optional(),
  startDate: short.optional(),
  endDate: short.optional(),
  flights: z.array(z.object({ date: short, time: short.optional(), from: short.optional(), to: short.optional() })).max(100),
  diveCost: z.object({ amount: z.number(), currency: short }).nullable().optional(),
  dives: z
    .array(
      z.object({
        itemId: short,
        title: short,
        day: z.number().optional(),
        date: short.optional(),
        startTime: short.optional(),
        site: short.optional(),
        center: short.optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
        maxDepthM: z.number().optional(),
        gas: short.optional(),
        dives: z.number().optional(),
      }),
    )
    .max(200),
});

const schema = z.object({
  /** What DiveDeck writes itself comes in the app's language. */
  lang: langSchema,
  /** Dives whose profile the trip has already. */
  profiles: z.array(short).max(500).default([]),
  /** The trip's dives, when they changed since they were last sent. */
  plan: planSchema.optional(),
  /** DiveDeck's to-dos ticked off here. */
  ticks: z.array(z.object({ id: short, done: z.boolean() })).max(100).default([]),
  /** The diver's gear ticked off here. */
  packed: z.array(z.object({ name: short, done: z.boolean() })).max(100).default([]),
});

/** Sends DiveDeck what changed here, and answers with what it knows about the trip. */
export const POST = handle(async (req, { params }: Ctx) => {
  assertLocal(req);
  const { tripId } = await params;
  const { profiles, plan, ticks, packed, lang } = await readBody(req, schema);
  // Read before the new cards arrive: a preparation made there is measured against the cards it was made for.
  const trip = await diveDeckTrip(tripId, profiles, lang);
  for (const tick of ticks) await sendTick(tripId, tick);
  for (const gear of packed) await sendPacked(tripId, gear);
  const sent = plan ? await sendPlan(tripId, plan) : undefined;
  return { trip: trip ?? null, sent };
});
