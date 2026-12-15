// A null segment matches one nonempty parameter. Literal segments stay encoded.
export function compilePath(path) {
  const names = new Set();
  const parts = path.split("/").map((part) => {
    if (!part.startsWith(":")) return part;
    const name = part.slice(1);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || names.has(name)) {
      throw new TypeError("Invalid or repeated route parameter: " + part);
    }
    names.add(name);
    return null;
  });
  return { parts, names: [...names] };
}

export function specificity(a, b) {
  for (let i = 0; i < a.parts.length; i++) {
    const order = Number(a.parts[i] === null) - Number(b.parts[i] === null);
    if (order) return order;
  }
  return 0;
}

export function parameters(names, values) {
  const params = Object.create(null);
  for (let i = 0; i < names.length; i++) {
    params[names[i]] = decodeURIComponent(values[i]);
  }
  return Object.freeze(params);
}
