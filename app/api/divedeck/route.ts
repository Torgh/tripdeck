import { diveDeckAnswers, diveDeckUrl } from "@/lib/server/diveDeck";
import { assertLocal, handle } from "@/lib/server/http";

/** Whether the connection is on, and whether DiveDeck answers. */
export const GET = handle(async (req) => {
  assertLocal(req);
  const url = diveDeckUrl();
  return { on: !!url, answers: !!url && (await diveDeckAnswers()) };
});
