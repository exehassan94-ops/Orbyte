import { breadcrumbs, home, pages } from "./pages.js";

function escape(value) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function schema(page, origin) {
  if (page === home) {
    return {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Orbyte", url: origin, inLanguage: "en",
      description: page.description,
      about: {
        "@type": "SoftwareSourceCode", name: "Orbyte",
        programmingLanguage: "JavaScript", runtimePlatform: "Node.js",
        codeRepository: "https://github.com/exehassan94-ops/Orbyte",
      },
    };
  }
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: breadcrumbs(page).map(({ name, path }, index) => ({
      "@type": "ListItem", position: index + 1, name, item: new URL(path, origin).href,
    })),
  };
}

export function metadata(page, origin) {
  const url = new URL(page.path, origin).href;
  const image = new URL("/assets/brand/orbyte-banner.png", origin).href;
  const alt = "Orbyte server logo and Build Web Servers Your Way banner";
  const fields = {
    description: page.description, robots: "index, follow, max-image-preview:large",
    "og:type": "website", "og:site_name": "Orbyte", "og:url": url,
    "og:title": page.title, "og:description": page.description,
    "og:image": image, "og:image:alt": alt, "og:image:width": "2172", "og:image:height": "724",
    "twitter:card": "summary_large_image", "twitter:title": page.title,
    "twitter:description": page.description, "twitter:image": image, "twitter:image:alt": alt,
  };
  const data = JSON.stringify(schema(page, origin)).replaceAll("<", "\\u003c");
  const tags = [
    '<title>' + escape(page.title) + '</title>',
    '<link rel="canonical" href="' + escape(url) + '">',
    ...Object.entries(fields).map(([key, value]) => {
      const attr = key.startsWith("og:") ? "property" : "name";
      return '<meta ' + attr + '="' + key + '" content="' + escape(value) + '">';
    }),
    '<script type="application/ld+json">' + data + '</script>',
  ];
  if (page === home) tags.push('<script type="module" src="app.js"></script>');
  return tags.join("\n  ");
}

export function sitemap(origin) {
  const entries = pages.map(({ path }) =>
    "  <url><loc>" + escape(new URL(path, origin).href) + "</loc></url>");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries, "</urlset>", "",
  ].join("\n");
}
