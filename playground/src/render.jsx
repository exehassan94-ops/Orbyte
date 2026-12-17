import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { Docs } from "./Docs.jsx";
import { App } from "./App.jsx";

export function render(page, trail) {
  return page.path === "/" ? renderToString(<App />) :
    renderToStaticMarkup(<Docs page={page} trail={trail} />);
}
