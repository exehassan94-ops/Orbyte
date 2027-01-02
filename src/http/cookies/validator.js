const INVALID_NAME = /[^!#$%&'*+.^_`|~0-9A-Za-z-]/;
const CONTROL = /[\x00-\x1f\x7f-\x9f]/;
const KEYS = new Set(["httpOnly", "secure", "sameSite", "path", "domain", "maxAge", "expires"]);

function optionsSnapshot(options) {
  if (!options || typeof options !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(options))) {
    throw new TypeError("Expected a plain cookie options object");
  }
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(options)) {
    if (!KEYS.has(key)) throw new TypeError("Unsupported cookie option");
    const property = Object.getOwnPropertyDescriptor(options, key);
    if (!property || !Object.hasOwn(property, "value")) {
      throw new TypeError("Cookie options must be data properties");
    }
    result[key] = property.value;
  }
  return result;
}

function domainValue(value) {
  if (typeof value !== "string") throw new TypeError("Expected a cookie domain string");
  const domain = value.startsWith(".") ? value.slice(1) : value;
  if (!domain || domain.length > 253 || /[^A-Za-z0-9.-]/.test(domain)) {
    throw new TypeError("Invalid cookie domain");
  }
  for (const label of domain.split(".")) {
    if (!label || label.length > 63 || label.startsWith("-") || label.endsWith("-")) {
      throw new TypeError("Invalid cookie domain");
    }
  }
  return domain.toLowerCase();
}

function expirationValue(value) {
  let time;
  try {
    // Use the Date internal slot, not user-provided conversion methods.
    time = Date.prototype.getTime.call(value);
  } catch {
    throw new TypeError("Expected a cookie expiration Date");
  }
  const date = new Date(time);
  const year = date.getUTCFullYear();
  if (!Number.isFinite(time) || year < 1601 || year > 9999) {
    throw new RangeError("Invalid cookie expiration date");
  }
  return date.toUTCString();
}

export function validateCookie(name, value, options = {}, clear = false) {
  if (typeof name !== "string" || !name || INVALID_NAME.test(name)) {
    throw new TypeError("Invalid cookie name");
  }
  if (typeof value !== "string" || CONTROL.test(value)) {
    throw new TypeError("Invalid cookie value");
  }
  let encoded;
  try {
    encoded = encodeURIComponent(value);
  } catch {
    throw new TypeError("Invalid cookie Unicode value");
  }
  const settings = optionsSnapshot(options);
  // Override lifetimes on the private snapshot before validating reused options.
  if (clear) {
    settings.maxAge = 0;
    settings.expires = new Date(0);
  }
  for (const key of ["httpOnly", "secure"]) {
    if (settings[key] !== undefined && typeof settings[key] !== "boolean") {
      throw new TypeError("Expected boolean cookie security attributes");
    }
  }
  if (settings.sameSite !== undefined && !["strict", "lax", "none"].includes(settings.sameSite)) {
    throw new TypeError("Invalid cookie SameSite value");
  }
  if (settings.sameSite === "none" && settings.secure !== true) {
    throw new TypeError("SameSite=None requires Secure");
  }
  if (settings.path === undefined) settings.path = "/";
  if (typeof settings.path !== "string" || !settings.path.startsWith("/") ||
      /[^\x20-\x7e]|;/.test(settings.path) || settings.path.endsWith(" ")) {
    throw new TypeError("Invalid cookie path");
  }
  if (settings.domain !== undefined) settings.domain = domainValue(settings.domain);
  if (settings.maxAge !== undefined) {
    if (!Number.isSafeInteger(settings.maxAge) || settings.maxAge < 0) {
      throw new RangeError("Expected nonnegative safe integer cookie maxAge milliseconds");
    }
    settings.maxAge = Math.floor(settings.maxAge / 1000);
  }
  if (settings.expires !== undefined) settings.expires = expirationValue(settings.expires);
  const lowerName = name.toLowerCase();
  if ((lowerName.startsWith("__secure-") || lowerName.startsWith("__host-")) && settings.secure !== true) {
    throw new TypeError("Cookie prefix requires Secure");
  }
  if (lowerName.startsWith("__host-") && (settings.path !== "/" || settings.domain !== undefined)) {
    throw new TypeError("Host cookie prefix requires Path=/ and no Domain");
  }
  settings.name = name;
  settings.value = encoded;
  return settings;
}
