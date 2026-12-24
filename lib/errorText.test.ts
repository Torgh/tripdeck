import { describe, expect, it, vi } from "vitest";
import { errorText } from "./errorText";
import { HttpError } from "./server/errors";

// Whatever language this computer speaks.
vi.mock("./useLang", () => ({ readLang: () => "en" }));

describe("errorText", () => {
  it("says a known error in the app's words, whatever the service said", () => {
    expect(errorText(new HttpError(503, "OpenStreetMap services are unreachable", "offline"))).toBe("No connection – check the internet and try again.");
  });
  it("keeps the message of an error it does not know, and never says nothing", () => {
    expect(errorText(new HttpError(400, "Budget: enter a number."))).toBe("Budget: enter a number.");
    expect(errorText({})).toBe("That didn't work – try again in a moment.");
  });
});
