import { validateCookie } from "./validator.js";

// Internal: return exactly one field value for the existing HTTP serializer.
export function serializeCookie(name, value, options, clear = false) {
  const cookie = validateCookie(name, value, options, clear);
  const parts = [cookie.name + "=" + cookie.value];
  if (cookie.maxAge !== undefined) parts.push("Max-Age=" + cookie.maxAge);
  if (cookie.domain !== undefined) parts.push("Domain=" + cookie.domain);
  parts.push("Path=" + cookie.path);
  if (cookie.expires !== undefined) parts.push("Expires=" + cookie.expires);
  if (cookie.httpOnly) parts.push("HttpOnly");
  if (cookie.secure) parts.push("Secure");
  if (cookie.sameSite !== undefined) {
    const casing = { strict: "Strict", lax: "Lax", none: "None" };
    parts.push("SameSite=" + casing[cookie.sameSite]);
  }
  return parts.join("; ");
}
