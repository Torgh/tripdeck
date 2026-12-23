import { describe, expect, it } from "vitest";
import { DriveVouchers, planVoucherSync, voucherType, type VoucherInfo } from "./vouchers";

/** Drive as far as vouchers use it: folders, properties, both ways of uploading. */
function fakeDrive() {
  type File = { id: string; name: string; mimeType: string; parents?: string[]; appProperties?: Record<string, string>; content?: string };
  const files = new Map<string, File>();
  const add = (f: Omit<File, "id">) => {
    const file = { ...f, id: `f${files.size + 1}` };
    files.set(file.id, file);
    return Response.json({ id: file.id });
  };
  let pending: Omit<File, "id"> | undefined;
  const request = async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const id = url.pathname.split("/files/")[1];
    const q = url.searchParams.get("q") ?? "";
    if (input === "https://upload.example/session") return add({ ...pending!, content: await (init.body as Blob).text() });
    if (url.searchParams.get("uploadType") === "resumable") {
      pending = JSON.parse(String(init.body));
      return new Response(null, { headers: { location: "https://upload.example/session" } });
    }
    if (url.searchParams.get("uploadType") === "multipart") {
      const lines = (await (init.body as Blob).text()).split("\r\n");
      return add({ ...JSON.parse(lines[3]), content: lines[7] });
    }
    if (id && !files.has(id)) return new Response("{}", { status: 404 });
    if (id && init.method === "DELETE") return files.delete(id), new Response(null, { status: 204 });
    if (id && url.searchParams.get("fields") === "trashed") return Response.json({ trashed: false });
    if (id) return new Response(files.get(id)!.content);
    if (init.method === "POST") return add(JSON.parse(String(init.body)));
    const trip = /value='(.+?)'/.exec(q)?.[1];
    const name = /name='(.+?)'/.exec(q)?.[1];
    return Response.json({
      files: [...files.values()].filter((f) => (trip ? f.appProperties?.voucherTrip === trip : f.name === name && f.mimeType.endsWith("folder"))),
    });
  };
  return { files, store: new DriveVouchers(request) };
}

const info = (id: string, tripId = "malta"): VoucherInfo => ({ id, tripId, itemId: "ferry", name: `${id}.pdf`, type: "application/pdf", addedAt: "2026-12-23T10:00:00Z" });

describe("DriveVouchers", () => {
  it("keeps a trip's files in TripDeck › Vouchers and gives them back", async () => {
    const { files, store } = fakeDrive();
    const saved = await store.put(info("a"), new Blob(["ticket"]));
    await store.put(info("b", "japan"), new Blob(["other"]));
    expect([...files.values()].map((f) => f.name)).toEqual(["TripDeck", "Vouchers", "a.pdf", "b.pdf"]);
    // `tripId` would make it look like a trip's own file.
    expect(files.get(saved.ref!)!.appProperties).not.toHaveProperty("tripId");
    expect(await store.list("malta")).toEqual([saved]);
    expect(await (await store.read("malta", "a"))!.content.text()).toBe("ticket");
    expect(await store.isGone(saved.ref!)).toBe(false);
    await store.delete("malta", "a");
    expect(await store.read("malta", "a")).toBeUndefined();
    expect(await store.isGone(saved.ref!)).toBe(true);
    await store.deleteTrip("japan");
    expect(await store.list("japan")).toEqual([]);
  });

  it("sends a big file in two steps", async () => {
    const { store } = fakeDrive();
    await store.put(info("big"), new Blob(["x".repeat(5 * 1024 * 1024)]));
    expect((await store.read("malta", "big"))!.content.size).toBe(5 * 1024 * 1024);
  });

  it("refuses what is no picture or PDF", async () => {
    await expect(fakeDrive().store.put({ ...info("a"), type: "image/svg+xml" }, new Blob(["<svg/>"]))).rejects.toMatchObject({ status: 415 });
    expect(voucherType({ name: "Bilet.PDF", type: "application/octet-stream" })).toBe("application/pdf");
    expect(voucherType({ name: "page.html", type: "text/html" })).toBeUndefined();
  });
});

describe("planVoucherSync", () => {
  const remote = [{ ...info("both"), ref: "r1" }, { ...info("pc"), ref: "r2" }, { ...info("removed"), ref: "r3" }, { ...info("unnoted"), ref: "r4" }];
  const local = [
    { id: "both", ref: "r1", account: "me" },
    { id: "new" },
    { id: "unnoted" },
    { id: "goneThere", ref: "r9", account: "me" },
    { id: "otherAccount", ref: "r8", account: "old" },
  ];

  it("uploads, downloads and deletes what each side lacks, and only checks what may be gone", () => {
    const plan = planVoucherSync(local, remote, new Set(["removed"]), "me");
    const ids = (list: { id: string }[]) => list.map((v) => v.id);
    expect(ids(plan.download)).toEqual(["pc"]);
    expect(ids(plan.deleteThere)).toEqual(["removed"]);
    // Another account has none of them yet: uploaded again, never taken for deleted.
    expect(ids(plan.upload)).toEqual(["new", "otherAccount"]);
    expect(ids(plan.check)).toEqual(["goneThere"]);
    expect(plan.note.map((n) => [n.local.id, n.ref])).toEqual([["unnoted", "r4"]]);
  });
});
