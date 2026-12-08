/* Спільні елементи інтерфейсу студії: створення елементів, запити до сервера, сповіщення, іконки, логотип. */
/* Допоміжні функції інтерфейсу: DOM, іконки, API, сповіщення, меню, модальні вікна. */
// h(тег, властивості, ...вміст) — створює елемент сторінки. Приклад: h("button", { onclick: f }, "Зберегти").
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else if (k === "value") e.value = v;
    else if (k === "checked") e.checked = !!v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  kids.flat(Infinity).forEach((c) => {
    if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  });
  return e;
}

const P = {
  // контури іконок (SVG)
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  up: '<path d="M6 14l6-6 6 6"/>',
  down: '<path d="M6 10l6 6 6-6"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  pkg: '<path d="M12 3l9 5v8l-9 5-9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
};
export function icon(name, size = 18) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size);
  s.setAttribute("height", size);
  s.setAttribute("fill", "none");
  s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "1.8");
  s.setAttribute("stroke-linecap", "round");
  s.setAttribute("stroke-linejoin", "round");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = P[name] || "";
  return s;
}
// Логотип SCORM Studio: квадрат із градієнтом, кнопка «відтворити» (заняття) і смуга прогресу (облік у LMS).
export function logoMark(size = 32) {
  const id = "lg" + Math.random().toString(36).slice(2, 8),
    s = document.createElement("span");
  s.className = "logo-mark";
  s.setAttribute("aria-hidden", "true");
  s.innerHTML =
    `<svg viewBox="0 0 32 32" width="${size}" height="${size}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset=".55" stop-color="#7c3aed"/><stop offset="1" stop-color="#c026d3"/></linearGradient></defs>` +
    `<rect width="32" height="32" rx="9" fill="url(#${id})"/><path d="M11.5 7.6c0-1.3 1.4-2.1 2.5-1.4l8.3 5.1c1.1.7 1.1 2.2 0 2.9L14 19.3c-1.1.7-2.5-.1-2.5-1.4z" fill="#fff"/>` +
    `<rect x="7" y="23" width="18" height="2.6" rx="1.3" fill="#fff" opacity=".35"/><rect x="7" y="23" width="11" height="2.6" rx="1.3" fill="#fff"/></svg>`;
  return s;
}
export function brand() {
  return h(
    "a",
    { class: "brand", href: "#/", "aria-label": "SCORM Studio — на головну" },
    logoMark(32),
    h("span", { class: "wordmark" }, h("b", {}, "SCORM"), h("span", {}, "Studio")),
  );
}

// Запити до сервера: get / post / put повертають JSON або кидають помилку з текстом від сервера.
export const api = {
  async req(method, url, body) {
    const opt = { method, headers: {} };
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) {
      opt.headers["Content-Type"] = "application/json";
      opt.body = JSON.stringify(body);
    }
    const r = await fetch(url, opt);
    if (!r.ok) {
      let m = r.statusText;
      try {
        m = (await r.json()).detail || m;
      } catch (e) {}
      throw new Error(m);
    }
    return r.headers.get("content-type")?.includes("json") ? r.json() : r;
  },
  get: (u) => api.req("GET", u),
  post: (u, b) => api.req("POST", u, b ?? {}),
  put: (u, b) => api.req("PUT", u, b),
  del: (u) => api.req("DELETE", u),
};

// Завантаження файлів із відсотком прогресу (XMLHttpRequest, бо fetch не повідомляє прогрес відправлення).
api.upload = (url, fd, onProgress) =>
  new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    x.onload = () => {
      let body = null;
      try {
        body = JSON.parse(x.responseText);
      } catch (e) {
        /* не JSON */
      }
      if (x.status >= 200 && x.status < 300) resolve(body);
      else reject(new Error((body && body.detail) || x.statusText || "Помилка сервера"));
    };
    x.onerror = () => reject(new Error("Немає зв'язку з сервером (він запущений?)"));
    x.send(fd);
  });

// Коротке сповіщення в правому нижньому куті; помилки — червоні й показуються довше.
export function toast(msg, bad = false) {
  const t = h("div", { class: "toast" + (bad ? " bad" : "") }, msg);
  document.getElementById("toasts").append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 2800);
}

export function field(label, control, hint) {
  return h("label", { class: "f" }, h("span", {}, label), control, hint ? h("div", { class: "hint" }, hint) : null);
}
export function sw(label, checked, onchange) {
  return h(
    "label",
    { class: "switch" },
    h("input", { type: "checkbox", checked, onchange: (e) => onchange(e.target.checked) }),
    h("span", {}, label),
  );
}
export const fmtSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " МБ" : Math.max(1, Math.round(n / 1024)) + " КБ");
