const button = document.querySelector("button");

async function inspect(row) {
  const [file, type, size] = row.cells;
  try {
    const response = await fetch("/" + file.textContent, { method: "HEAD", cache: "no-store" });
    if (!response.ok) throw new Error("File unavailable");
    type.textContent = response.headers.get("content-type");
    size.textContent = response.headers.get("content-length");
  } catch {
    type.textContent = "Unavailable";
    size.textContent = "—";
  }
}

async function refresh() {
  button.disabled = true;
  await Promise.all(Array.from(document.querySelectorAll("tbody tr"), inspect));
  button.disabled = false;
}

button.addEventListener("click", refresh);
refresh();
