/* Точка входу: стартова сторінка (#/) або редактор заняття (#/q/<id>). */
import { startPage, editorPage } from "./editor.js";
import { h } from "./ui.js";

const root = document.getElementById("root");
document.documentElement.dataset.ui =
  localStorage.getItem("sg-ui") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

async function route() {
  const m = /^#\/q\/([a-f0-9]+)/.exec(location.hash);
  try {
    if (m) await editorPage(root, m[1]);
    else await startPage(root);
  } catch (e) {
    root.innerHTML = "";
    root.append(
      h(
        "div",
        { class: "qhero" },
        h(
          "div",
          { class: "empty" },
          h("h3", {}, "Не вдалося відкрити"),
          h("p", {}, e.message),
          h("a", { href: "#/" }, "← На головну"),
        ),
      ),
    );
  }
}
window.addEventListener("hashchange", route);
route();
