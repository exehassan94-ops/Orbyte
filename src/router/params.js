// A null segment matches one nonempty parameter. Literal segments stay encoded.
export const REST = Symbol("rest");

export function compilePath(path) {
  const names = new Set();
  const parts = path.split("/").map((part, index, segments) => {
    const rest = part.startsWith("*");
    if (!rest && !part.startsWith(":")) return part;
    if (rest && index !== segments.length - 1) throw new TypeError("Wildcard must be last");
    if (part === "*") {
      names.add("*");
      return REST;
    }
    const name = part.slice(1);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || names.has(name)) {
      throw new TypeError("Invalid or repeated route parameter: " + part);
    }
    names.add(name);
    return rest ? REST : null;
  });
  return { parts, names: [...names] };
}

export function specificity(a, b) {
  for (let i = 0; i < a.parts.length; i++) {
    if (a.parts[i] === REST || b.parts[i] === REST) {
      return Number(a.parts[i] === REST) - Number(b.parts[i] === REST);
    }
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
