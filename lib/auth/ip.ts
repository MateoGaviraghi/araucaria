import { createHmac } from "node:crypto";

type HeaderReader = { get(name: string): string | null };

// Cloudflare sets cf-connecting-ip itself and drops any value the visitor sends (D-058).
// x-forwarded-for is NOT read: on Cloudflare the visitor can prepend addresses to it and
// get a fresh rate-limit bucket per request. Locally the header is absent: one shared bucket.
export function clientIp(headers: HeaderReader): string {
  return headers.get("cf-connecting-ip")?.trim() || "unknown";
}

// Raw IPs are never stored or logged (docs/08-SECURITY.md §5).
export function hashIp(ip: string): string {
  const salt = process.env.IP_HASH_SALT;
  if (!salt) throw new Error("IP_HASH_SALT is not set");
  return createHmac("sha256", salt).update(ip).digest("hex");
}
