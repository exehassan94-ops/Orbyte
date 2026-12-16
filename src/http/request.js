export function addRequestHelpers(request) {
  request.get = (name) => request.headers.get(name.toLowerCase())?.[0];
  request.getAll = (name) => [...(request.headers.get(name.toLowerCase()) ?? [])];
  request.is = (type) => {
    const value = request.get("content-type");
    return value !== undefined && value.split(";", 1)[0].trim().toLowerCase() === type.toLowerCase();
  };
}
