/* Плеєр заняття (єдиний SCO): меню кроків, послідовне відкриття, прогрес, дизайн, збереження стану в LMS.
   Стан кроку: [код, найкращий бал, спроб]; код: 0 — не розпочато, 1 — розпочато, 2 — виконано, 3 — тест складено, 4 — не складено. */
(function (w) {
  "use strict";
  const C = w.__COURSE,
    { h, T, sleep } = w.Components;
  const steps = C.steps,
    quiz = steps.find((s) => s.type === "quiz");
  // У перегляді студії кроки відкриваються вільно; у режимі «як у слухача» (?mode=learner) і в LMS — по черзі.
  const learnerView = /[?&]mode=learner/.test(location.search),
    FREE = C.preview && !learnerView; // у перегляді кроки можна відкривати вільно
  // Стан заняття: i — стан кожного кроку, l — позиція всередині кроку (сторінка, секунда відео), cur — поточний крок.
  const S = { i: {}, l: {}, cur: null };
  const LABELS = { next: "Далі →", prev: "← Назад", done: "Позначити як опрацьоване", finish: "Завершити заняття" };
  const label = (k) => ((C.theme.labels || {})[k] || "").trim() || LABELS[k];
  const TYPE = { video: "Відео", pdf: "Документ", presentation: "Презентація", quiz: "Тест" };
  let cur = -1,
    view = null,
    userScale = 1;

  /* ---------- стан і звітування в LMS */
  // Стан кроку: [код, найкращий бал, кількість спроб].
  const st = (id) => S.i[id] || (S.i[id] = [0, null, 0]);
  const done = (s) => st(s.id)[0] === 2 || st(s.id)[0] === 3;
  // Крок заблоковано, якщо хоча б один попередній ще не виконано.
  const locked = (k) => !FREE && steps.slice(0, k).some((s) => !done(s));
  // Підсумок заняття: чи завершено, чи вичерпано спроби тесту, бал, прохідний бал, відсоток прогресу.
  function compute() {
    const n = steps.filter(done).length,
      complete = n === steps.length;
    const score = quiz ? st(quiz.id)[1] || 0 : null;
    const exhausted = !complete && !!quiz && quiz.attempts > 0 && st(quiz.id)[2] >= quiz.attempts && st(quiz.id)[0] === 4;
    return {
      complete,
      exhausted,
      graded: !!quiz,
      score,
      mark: quiz ? quiz.pass : null,
      passed: complete && !!quiz,
      progress: Math.round((n / steps.length) * 100),
    };
  }
  // Зберігає стан у LMS (cmi.suspend_data); для SCORM 1.2 стежимо за лімітом 4096 символів.
  function save() {
    const data = JSON.stringify({ i: S.i, l: S.l, c: S.cur });
    Scorm.setSuspend(data.length > 3900 && Scorm.ver === "1.2" ? JSON.stringify({ i: S.i, c: S.cur }) : data); // ліміт SCORM 1.2 — 4096 символів
    if (S.cur) Scorm.setLocation(S.cur);
  }

  function report() {
    // статус і бал повідомляються лише по завершенні заняття
    const r = compute();
    if (r.complete) {
      if (r.graded) Scorm.score(r.score, r.mark);
      else Scorm.complete();
    } else if (r.exhausted) Scorm.score(r.score, r.mark); // спроби вичерпано — «не складено»
    save();
    Scorm.commit();
    refresh();
  }

  /* ---------- інтерфейс */
  const ICON = {
    done: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.6 8.2l2.2 2.2 4.6-4.8" stroke="#fff" stroke-width="1.8" fill="none"/></svg>',
    todo: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
    lock: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
    bad: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6" stroke="#fff" stroke-width="1.8"/></svg>',
  };
  const E = {}; // посилання на елементи сторінки
  // Створює каркас сторінки один раз: шапка, меню кроків, область кроку, кнопки навігації, підвал.
  function build() {
    E.fill = h("div", { class: "sg-fill" });
    E.pct = h("span", { class: "sg-pct" });
    E.prog = h(
      "div",
      { class: "sg-prog" },
      h("div", { class: "sg-progress", role: "progressbar", "aria-label": "Прогрес заняття" }, E.fill),
      E.pct,
    );
    E.logo = h("span", { class: "sg-logowrap" });
    E.title = h("div", { class: "sg-title" });
    E.links = h("div", { class: "sg-links" });
    const zoom = (d) => {
      userScale = Math.min(1.5, Math.max(0.85, userScale + d));
      paint();
    };
    const dark = () => {
      const r = document.documentElement;
      r.dataset.theme = r.dataset.theme === "dark" ? C.theme.preset || "classic" : "dark";
    };
    const header = h(
      "header",
      { class: "sg-header" },
      h(
        "button",
        { class: "sg-icon menu", "aria-label": "Меню", onclick: () => document.body.classList.toggle("nav-open") },
        "☰",
      ),
      E.logo,
      E.title,
      C.preview ? h("span", { class: "sg-previewtag" }, learnerView ? "Як у слухача" : "Перегляд") : null,
      E.prog,
      E.links,
      h(
        "div",
        { class: "sg-tools" },
        h("button", { class: "sg-icon", "aria-label": "Зменшити шрифт", onclick: () => zoom(-0.1) }, "A−"),
        h("button", { class: "sg-icon", "aria-label": "Збільшити шрифт", onclick: () => zoom(0.1) }, "A+"),
        h("button", { class: "sg-icon", "aria-label": "Темна тема", onclick: dark }, "◐"),
      ),
    );
    E.nav = h("nav", { class: "sg-nav-side", "aria-label": "Кроки заняття" });
    E.h2 = h("h2", { tabindex: "-1" });
    E.chip = h("span", { class: "sg-chip" });
    E.stepinfo = h("span", { class: "sg-stepinfo" });
    E.content = h("div", { class: "sg-content" });
    E.hint = h("span", { class: "sg-hint" });
    E.prev = h("button", { class: "sg-btn secondary", id: "prev", onclick: () => go(cur - 1) });
    E.next = h("button", {
      class: "sg-btn",
      id: "next",
      onclick: () => {
        if (cur < steps.length - 1) go(cur + 1);
        else {
          const r = compute();
          if (r.complete || r.exhausted || FREE) showDone();
        }
      },
    });
    E.main = h(
      "main",
      { class: "sg-main" },
      h("div", { class: "sg-head" }, E.h2, E.chip, E.stepinfo),
      E.content,
      h("div", { class: "sg-bottom" }, E.prev, E.hint, E.next),
    );
    E.footer = h("footer", { class: "sg-footer" });
    document.getElementById("app").append(header, h("div", { class: "sg-body" }, E.nav, E.main), E.footer);
    paint();
  }

  function paint() {
    // застосовує дизайн; викликається й під час живого перегляду в редакторі
    const t = C.theme,
      r = document.documentElement;
    Object.assign(r.dataset, {
      theme: t.preset || "classic",
      radius: t.radius || "round",
      btn: t.btn || "filled",
      font: t.font || "system",
      nav: t.nav || "bottom",
      layout: t.layout === "sidebar" || t.layout === "compact" ? t.layout : steps.length > 3 ? "sidebar" : "compact",
    });
    r.style.fontSize = Math.round(100 * (t.fscale || 1) * userScale) + "%";
    t.accent ? r.style.setProperty("--accent", t.accent) : r.style.removeProperty("--accent");
    document.title = C.title;
    E.logo.innerHTML = "";
    if (t.logo) E.logo.append(h("img", { class: "sg-logo", alt: "", src: t.logo }));
    E.title.innerHTML = "";
    E.title.append(h("strong", {}, t.header || C.title));
    if (t.header && t.header !== C.title) E.title.append(h("span", {}, C.title));
    E.prog.style.display = t.progress === false ? "none" : "";
    E.links.innerHTML = "";
    (t.links || []).forEach((l) =>
      E.links.append(
        h("a", { class: "sg-btn small secondary", href: l.url, target: "_blank", rel: "noopener noreferrer" }, l.label),
      ),
    );
    E.footer.textContent = t.footer || "";
    E.prev.textContent = label("prev");
    T.markDone = label("done");
    refresh();
  }
  // Підказка біля неактивної кнопки «Далі»: що саме треба зробити на цьому кроці.
  function hint(s, last) {
    const a = last ? "Щоб завершити, " : "Щоб продовжити, ";
    return (
      a +
      {
        video: "перегляньте відео до кінця",
        pdf: `прокрутіть документ до кінця або натисніть «${label("done")}»`,
        presentation: "перегляньте всі слайди",
        quiz: "складіть тест",
      }[s.type]
    );
  }
  // Оновлює прогрес, меню кроків (виконано / заблоковано / не складено) і стан кнопок навігації.
  function refresh() {
    if (!E.nav) return;
    const r = compute(),
      p = r.complete ? 100 : r.progress;
    E.fill.style.width = p + "%";
    E.pct.textContent = p + "%";
    E.nav.innerHTML = "";
    steps.forEach((s, k) => {
      const code = st(s.id)[0],
        cls = locked(k) ? "lock" : done(s) ? "done" : code === 4 ? "bad" : "todo";
      E.nav.append(
        h(
          "button",
          { class: `sg-nav-item ${cls}${k === cur ? " current" : ""}`, disabled: cls === "lock", onclick: () => go(k) },
          h("span", { class: "sg-ico", html: ICON[cls] }),
          h("span", { class: "sg-lbl" }, s.title, h("small", {}, TYPE[s.type])),
        ),
      );
    });
    if (cur < 0) return;
    const last = cur === steps.length - 1;
    E.prev.disabled = cur === 0;
    E.next.textContent = last ? label("finish") : label("next");
    E.next.disabled = last ? !(r.complete || r.exhausted || FREE) : locked(cur + 1);
    E.hint.textContent = E.next.disabled ? hint(steps[cur], last) : "";
    E.stepinfo.textContent = `Крок ${cur + 1} із ${steps.length}`;
  }
  // Перехід до кроку k: прибирає попередній компонент і показує новий (components.js).
  function go(k, opts) {
    if (k < 0 || k >= steps.length || locked(k)) return false;
    if (view && view.destroy) view.destroy();
    cur = k;
    const s = steps[k],
      state = st(s.id);
    S.cur = s.id;
    if (state[0] === 0) state[0] = 1;
    E.h2.textContent = s.title;
    E.chip.textContent = TYPE[s.type];
    E.content.innerHTML = "";
    E.main.scrollTop = 0;
    document.body.classList.remove("nav-open");
    view = Components.mount(s, E.content, {
      scroller: E.main,
      saved: { loc: S.l[s.id], done: done(s), best: state[1], attempts: state[2] },
      save: (loc) => {
        S.l[s.id] = loc;
        save();
      },
      complete: () => {
        if (state[0] !== 3) state[0] = 2;
        report();
      },
      graded: (best, passed, attempts) => {
        state[0] = passed ? 3 : 4;
        state[1] = best;
        state[2] = attempts;
        report();
      },
    });
    save();
    refresh();
    if (!(opts && opts.quiet)) E.h2.focus({ preventScroll: true });
    return true;
  }
  // Екран завершення: «Заняття завершено» або «Заняття не зараховано» з результатом тесту.
  function showDone() {
    const r = compute(),
      fail = r.exhausted && !r.complete;
    E.content.innerHTML = "";
    E.h2.textContent = fail ? "Спроби вичерпано" : "Заняття завершено";
    E.chip.textContent = "";
    E.stepinfo.textContent = "";
    const text =
      FREE && !r.complete
        ? "Це перегляд: у слухача заняття завершиться після виконання всіх кроків."
        : r.graded
          ? `Результат: ${Math.round(r.score)}%. ` + (fail ? "Заняття не зараховано." : "Заняття зараховано.")
          : "Дякуємо! Результат збережено.";
    E.content.append(
      h(
        "div",
        { class: "sg-card sg-done" },
        h("div", { class: "sg-done-ico" + (fail ? " bad" : ""), html: fail ? ICON.bad : ICON.done }),
        h("h3", {}, fail ? "Заняття не зараховано" : "Заняття завершено"),
        h("p", {}, text),
        h("button", { class: "sg-btn secondary", onclick: () => go(0) }, "Переглянути знову"),
      ),
    );
  }

  /* ---------- запуск */
  Scorm.init();
  try {
    const o = JSON.parse(Scorm.getSuspend() || "{}");
    S.i = o.i || {};
    S.l = o.l || {};
    S.cur = o.c || null;
  } catch (e) {
    /* перший вхід */
  }
  build();
  let k = steps.findIndex((s) => s.id === S.cur);
  if (k < 0 || locked(k))
    k = Math.max(
      0,
      steps.findIndex((s, j) => !done(s) && !locked(j)),
    );
  if (FREE) {
    const j = steps.findIndex((s) => s.id === new URLSearchParams(location.search).get("start"));
    if (j >= 0) k = j;
  }
  go(k, { quiet: true });
  report();

  w.__player = {
    // для редактора (живий дизайн) і для автоматичної перевірки
    state: () => S,
    compute,
    go,
    items: () => steps.map((s) => s.id),
    applyTheme: (t) => {
      const before = label("done");
      C.theme = Object.assign({}, C.theme, t || {});
      paint();
      if (label("done") !== before) go(cur, { quiet: true });
    },
    selfTest: async () => {
      for (let i = 0; i < steps.length; i++) {
        if (!go(i, { quiet: true })) throw new Error("крок заблоковано: " + steps[i].id);
        await view.selfTest();
        await sleep(2);
      }
    },
  };
})(window);
