import { assertLocal, handle, HttpError } from "@/lib/server/http";
import { voucherStore } from "@/lib/server/voucherStore";

type Ctx = { params: Promise<{ tripId: string; id: string }> };

/** The file, to open in the browser. */
export const GET = handle<Ctx>(async (req, { params }) => {
  assertLocal(req);
  const { tripId, id } = await params;
  const voucher = await voucherStore().read(tripId, id);
  if (!voucher) throw new HttpError(404, "Voucher not found.");
  return new Response(voucher.content, {
    headers: {
      "Content-Type": voucher.info.type,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(voucher.info.name)}`,
      // Shown as the picture or PDF it says it is, never as a page.
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
});

export const DELETE = handle<Ctx>(async (req, { params }) => {
  assertLocal(req);
  const { tripId, id } = await params;
  await voucherStore().delete(tripId, id);
  return { ok: true };
});
