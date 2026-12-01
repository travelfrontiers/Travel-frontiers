import { createHmac, timingSafeEqual } from "node:crypto";

export const nasIdPattern = /^nas_([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;
export const nasTypes = ["application/pdf", "image/jpeg", "image/png"];
export const nasMaxBytes = 20 * 1024 * 1024;
type Claims = { aud: "tf-crm-nas"; op: string; id: string; exp: number; [key: string]: unknown };
export function nasConfig() {
  const key = process.env.CRM_NAS_SIGNING_KEY || "";
  const endpoint = process.env.CRM_NAS_URL || "";
  if (!/^[a-f0-9]{64}$/i.test(key)) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".ts.net") || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return { key, origin: url.origin };
  } catch { return null; }
}
export function signNasTicket(key: string, claims: Omit<Claims, "aud" | "exp">, lifetime = 300) {
  const body = Buffer.from(JSON.stringify({ ...claims, aud: "tf-crm-nas", exp: Math.floor(Date.now()/1000) + lifetime })).toString("base64url");
  return body + "." + createHmac("sha256", key).update(body).digest("base64url");
}
export function verifyNasTicket(key: string, token: unknown, op: string): Claims | null {
  if (typeof token !== "string" || token.length > 2048 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const [body, signature] = token.split(".");
    const expected = createHmac("sha256", key).update(body).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return null;
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Claims;
    const now = Math.floor(Date.now()/1000);
    return c.aud === "tf-crm-nas" && c.op === op && Number.isInteger(c.exp) && c.exp > now && c.exp <= now + 300 && nasIdPattern.test("nas_" + c.id) ? c : null;
  } catch { return null; }
}
