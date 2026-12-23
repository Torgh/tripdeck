import { expect, it, vi } from "vitest";
import { download, fileBase, saveFilesWith } from "./download";

it("hands files to the phone app when it has taken them over", () => {
  const save = vi.fn();
  saveFilesWith(save);
  const blob = new Blob(["x"]);
  download(blob, "trip.ics");
  expect(save).toHaveBeenCalledWith(blob, "trip.ics");
});

it("makes a file name of a trip's name", () => {
  expect(fileBase("Tajlandia: Święta 2027!")).toBe("tajlandia-święta-2027");
  expect(fileBase("🏝️")).toBe("trip");
});
