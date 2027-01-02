const NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const VALUE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*$/;
const CONTROL = /[\x00-\x1f\x7f-\x9f]/;

function trimOWS(value) {
  let start = 0;
  let end = value.length;
  while (start < end && (value[start] === " " || value[start] === "\t")) start++;
  while (end > start && (value[end - 1] === " " || value[end - 1] === "\t")) end--;
  return value.slice(start, end);
}

function decode(value) {
  if (!value.includes("%")) return value;
  try {
    const decoded = decodeURIComponent(value);
    // Never introduce controls through decoding; keep the original encoded value.
    return CONTROL.test(decoded) ? value : decoded;
  } catch {
    return value;
  }
}

// Internal: callers supply Cookie fields in arrival order, after HTTP header limits.
// Semicolons always delimit pairs; quotes do not escape separators or backslashes.
export function parseCookies(fields) {
  const cookies = Object.create(null);
  if (fields === undefined) return Object.freeze(cookies);
  if (!Array.isArray(fields)) throw new TypeError("Expected Cookie fields as an array of strings");
  for (const field of fields) {
    if (typeof field !== "string") throw new TypeError("Expected a Cookie field string");
    let start = 0;
    while (start < field.length) {
      const separator = field.indexOf(";", start);
      const end = separator === -1 ? field.length : separator;
      const pair = field.slice(start, end);
      start = end + 1;
      const equals = pair.indexOf("=");
      if (equals === -1) continue;
      const name = trimOWS(pair.slice(0, equals));
      if (!NAME.test(name) || Object.hasOwn(cookies, name)) continue;
      let value = trimOWS(pair.slice(equals + 1));
      if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1);
      }
      if (!VALUE.test(value)) continue;
      cookies[name] = decode(value);
    }
  }
  return Object.freeze(cookies);
}
