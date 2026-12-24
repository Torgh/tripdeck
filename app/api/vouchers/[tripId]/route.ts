import { randomUUID } from "node:crypto";
import { assertLocal, handle, HttpError } from "@/lib/server/http";
import { voucherStore } from "@/lib/server/voucherStore";
import { MAX_VOUCHER_BYTES, voucherType } from "@/lib/vouchers";

type Ctx = { params: Promise<{ tripId: string }> };

/** The trip's vouchers, without their files. */
export const GET = handle<Ctx>(async (req, { params }) => {
  assertLocal(req);
  return { vouchers: await voucherStore().list((await params).tripId) };
});

/** `?item=<card id>&name=<file name>` with the file itself as the body. */
export const POST = handle<Ctx>(async (req, { params }) => {
  assertLocal(req);
  const { tripId } = await params;
  const query = new URL(req.url).searchParams;
  const name = (query.get("name") ?? "").trim().slice(0, 160) || "voucher";
  const type = voucherType({ name, type: req.headers.get("content-type") ?? undefined });
  if (!type) throw new HttpError(415, "Only pictures and PDFs can be added.", "fileType");
  if (Number(req.headers.get("content-length")) > MAX_VOUCHER_BYTES) throw new HttpError(413, "That file is too big (over 25 MB).", "fileSize");
  const content = new Blob([await req.arrayBuffer()], { type });
  if (content.size > MAX_VOUCHER_BYTES) throw new HttpError(413, "That file is too big (over 25 MB).", "fileSize");
  if (!content.size) throw new HttpError(400, "The file is empty.", "fileEmpty");
  const voucher = await voucherStore().put(
    { id: randomUUID(), tripId, itemId: query.get("item") ?? "", name, type, addedAt: new Date().toISOString() },
    content,
  );
  return { voucher };
});
