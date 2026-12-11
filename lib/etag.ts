import { createHash } from "crypto";

/**
 * JSON response with an ETag (a fingerprint of the exact body), so a browser
 * that already holds this list gets an empty "304 Not Modified" instead of
 * the whole list again.
 *
 * Why: the dashboard re-downloads every entity on each auto-sync, and those
 * full lists were most of the project's Vercel Fast Origin Transfer. With
 * `private, no-cache` the browser keeps the last reply, sends its ETag back
 * on the next fetch (If-None-Match) and, on 304, hands the app its kept copy —
 * the client code doesn't change and always sees the current data.
 *
 * Safe by construction: the ETag is taken from the final body *after* auth,
 * tombstones, queued invoices and pay-hiding, so any difference in what this
 * caller would receive changes the ETag and sends the full body.
 */
export function jsonWithEtag(req: Request, payload: unknown): Response {
  const body = JSON.stringify(payload);
  const etag = `"${createHash("sha1").update(body).digest("base64url")}"`;
  // private: never stored by Vercel's CDN or any shared cache. no-cache: the
  // browser may keep it but must ask the server every time before using it.
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (etagMatches(req.headers.get("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { headers: { ...headers, "Content-Type": "application/json" } });
}

/** If-None-Match can list several tags, and a CDN that compresses may have weakened ours to W/"…". */
export function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch.split(",").some((t) => t.trim().replace(/^W\//, "") === etag);
}
