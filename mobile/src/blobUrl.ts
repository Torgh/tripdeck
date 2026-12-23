/**
 * One object URL per picture, made once and kept: a few vouchers per trip, so nothing worth freeing –
 * and revoking them on unmount broke pictures still on screen (React runs effects twice in development).
 */
const urls = new WeakMap<Blob, string>();

export function urlOfBlob(blob: Blob): string {
  let url = urls.get(blob);
  if (!url) urls.set(blob, (url = URL.createObjectURL(blob)));
  return url;
}
