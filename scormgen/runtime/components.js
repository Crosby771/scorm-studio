/* Кроки заняття: відео, документ PDF, презентація, тест. Кожен компонент малює крок у контейнері root,
   повідомляє плеєр про виконання (ctx.complete / ctx.graded) і має selfTest — автоматичне проходження для перевірки. */
(function (w) {
  "use strict";
  const T = {
    next: "Далі →",
    prev: "← Назад",
    markDone: "Позначити як опрацьоване",
    submit: "Завершити тест",
    retry: "Спробувати ще раз",
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Створення елемента сторінки (та сама ідея, що й у студії, але без залежностей — пакет автономний).
  function h(tag, props, ...kids) {
    // створення елемента сторінки
    const e = document.createElement(tag);
    for (const k in props || {}) {
      const v = props[k];
      if (k === "class") e.className = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, "");
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    kids.flat().forEach((c) => {
      if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
    return e;
  }
  // Рядок стану під кроком (наприклад, «Переглянуто: 45% (потрібно 90%)»).
  const status = (root) =>
    root.querySelector(".sg-status") || root.appendChild(h("div", { class: "sg-status", "aria-live": "polite" }));

  /* ---------------- відео: зараховується, якщо переглянуто threshold % (перемотування вперед не враховується) */
  function video(step, root, ctx) {
    const v = h("video", { controls: true, preload: "metadata", src: step.src }),
      st = status(root),
      thr = step.threshold || 90;
    root.prepend(h("div", { class: "sg-card" }, v));
    let watched = 0,
      done = !!ctx.saved.done,
      lastSave = 0;
    const pct = () => (v.duration > 0 ? Math.min(100, Math.round((watched / v.duration) * 100)) : 0);
    const finish = () => {
      if (done) return;
      done = true;
      st.innerHTML = '<span class="sg-ok">Відео переглянуто.</span>';
      ctx.complete();
    };
    v.addEventListener("loadedmetadata", () => {
      const t = parseFloat(ctx.saved.loc);
      if (t > 0 && t < v.duration - 1) v.currentTime = t;
    });
    v.addEventListener("timeupdate", () => {
      if (v.currentTime > watched && v.currentTime - watched < 3) watched = v.currentTime; // лише неперервний перегляд
      if (!done) st.textContent = `Переглянуто: ${pct()}% (потрібно ${thr}%)`;
      if (Date.now() - lastSave > 5000) {
        lastSave = Date.now();
        ctx.save(Math.floor(v.currentTime));
      }
      if (pct() >= thr) finish();
    });
    v.addEventListener("ended", finish);
    return {
      selfTest: async () => {
        let t = 0;
        Object.defineProperty(v, "duration", { value: 100, configurable: true });
        Object.defineProperty(v, "currentTime", {
          get: () => t,
          set: (x) => {
            t = x;
          },
          configurable: true,
        });
        for (let x = 0; x <= thr + 2; x += 2) {
          t = x;
          v.dispatchEvent(new Event("timeupdate"));
        }
      },
    };
  }

  /* ---------------- PDF: сторінки-зображення; зараховується прокруткою до кінця або кнопкою */
  function pdf(step, root, ctx) {
    const st = status(root);
    let done = !!ctx.saved.done;
    const finish = () => {
      if (done) return;
      done = true;
      st.innerHTML = '<span class="sg-ok">Документ опрацьовано.</span>';
      ctx.complete();
    };
    root.prepend(
      h(
        "div",
        { class: "sg-card" },
        step.pages.map((p, i) => h("img", { class: "sg-page", loading: "lazy", alt: `Сторінка ${i + 1}`, src: p })),
      ),
    );
    const btn = h("button", { class: "sg-btn secondary", id: "mark-done", onclick: finish }, T.markDone);
    root.append(h("div", { class: "sg-nav" }, btn));
    const atEnd = (el) => el.scrollHeight > el.clientHeight + 40 && el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    const onScroll = () => {
      if (atEnd(document.scrollingElement || document.documentElement) || atEnd(ctx.scroller)) finish();
    };
    w.addEventListener("scroll", onScroll, { passive: true });
    ctx.scroller.addEventListener("scroll", onScroll, { passive: true });
    return {
      selfTest: async () => btn.click(),
      destroy: () => {
        w.removeEventListener("scroll", onScroll);
        ctx.scroller.removeEventListener("scroll", onScroll);
      },
    };
  }

  /* ---------------- презентація: слайди з кнопками; зараховується показом останнього слайда */
  function presentation(step, root, ctx) {
    const st = status(root),
      n = step.slides.length;
    let i = 0,
      done = !!ctx.saved.done;
    const img = h("img", { class: "sg-page", alt: "Слайд" }),
      counter = h("span", { class: "sg-counter" });
    const prev = h(
      "button",
      {
        class: "sg-btn secondary",
        id: "sg-prev",
        onclick: () => {
          if (i > 0) {
            i--;
            show();
          }
        },
      },
      T.prev,
    );
    const next = h(
      "button",
      {
        class: "sg-btn",
        id: "sg-next",
        onclick: () => {
          if (i < n - 1) {
            i++;
            show();
          }
        },
      },
      T.next,
    );
    root.prepend(h("div", { class: "sg-card" }, img), h("div", { class: "sg-nav" }, prev, counter, next));
    const saved = parseInt(ctx.saved.loc, 10);
    if (saved >= 1 && saved <= n) i = saved - 1;
    function show() {
      img.src = step.slides[i];
      counter.textContent = `Слайд ${i + 1} з ${n}`;
      prev.disabled = i === 0;
      next.disabled = i === n - 1;
      ctx.save(i + 1);
      if (i === n - 1 && !done) {
        done = true;
        st.innerHTML = '<span class="sg-ok">Презентацію переглянуто.</span>';
        ctx.complete();
      }
    }
    show();
    return {
      selfTest: async () => {
        while (i < n - 1) next.click();
      },
    };
  }

  /* ---------------- тест: питання з одним або кількома правильними варіантами; найкращий результат, ліміт спроб */
  function quiz(step, root, ctx) {
    const st = status(root),
      max = step.attempts || 0;
    let attempts = ctx.saved.attempts || 0,
      best = ctx.saved.best != null ? ctx.saved.best : null;
    const box = h("div", {}),
      submit = h("button", { class: "sg-btn", id: "submit" }, T.submit),
      retry = h("button", { class: "sg-btn secondary", id: "retry", style: "display:none" }, T.retry);
    root.prepend(box);
    root.append(h("div", { class: "sg-nav" }, submit, retry));
    let cards = [];
    function draw() {
      box.innerHTML = "";
      cards = step.questions.map((q, qi) => {
        const multi = q.type === "multiple",
          card = h("fieldset", { class: "sg-card sg-q", "data-q": qi }, h("legend", {}, `${qi + 1}. ${q.text}`));
        if (multi) card.append(h("p", { class: "sg-qhint" }, "(оберіть усі правильні)"));
        const inputs = q.options.map((o, oi) => {
          const inp = h("input", { type: multi ? "checkbox" : "radio", name: "q" + qi, value: oi });
          card.append(h("label", { class: "sg-opt", "data-o": oi }, inp, " ", o));
          return inp;
        });
        card.append(h("div", { class: "sg-fb" }));
        box.append(card);
        return { q, card, inputs };
      });
      submit.style.display = "";
      retry.style.display = "none";
      st.textContent = max ? `Залишилось спроб: ${max - attempts}` : "";
    }
    function grade() {
      let right = 0;
      cards.forEach(({ q, card, inputs }) => {
        const chosen = inputs.filter((x) => x.checked).map((x) => +x.value);
        const ok = chosen.length === q.correct.length && chosen.every((c) => q.correct.includes(c)); // точний збіг
        if (ok) right++;
        card.classList.add(ok ? "sg-right" : "sg-wrong");
        inputs.forEach((x) => {
          x.disabled = true;
        });
        if (!ok)
          card.querySelector(".sg-fb").textContent = "Правильна відповідь: " + q.correct.map((c) => q.options[c]).join("; ");
      });
      attempts++;
      const pct = (right / cards.length) * 100;
      if (best == null || pct > best) best = pct;
      const passed = best >= step.pass,
        left = max ? max - attempts : null;
      ctx.graded(best, passed, attempts);
      st.innerHTML =
        `Результат: ${Math.round(pct)}% (${right} з ${cards.length}). ` +
        (pct >= step.pass
          ? '<span class="sg-ok">Тест складено.</span>'
          : `<span class="sg-bad">Тест не складено (потрібно ${step.pass}%).</span>`) +
        (left === null ? "" : left > 0 ? ` Залишилось спроб: ${left}` : " Спроби вичерпано.");
      submit.style.display = "none";
      retry.style.display = left === null || left > 0 ? "" : "none";
    }
    submit.addEventListener("click", grade);
    retry.addEventListener("click", draw);
    draw();
    if (max && attempts >= max) {
      box.innerHTML = "";
      submit.style.display = "none";
      st.textContent = `Спроби вичерпано (${Math.round(best || 0)}%).`;
      return { selfTest: async () => {} };
    }
    return {
      selfTest: async () => {
        cards.forEach(({ q, inputs }) =>
          inputs.forEach((x) => {
            x.checked = q.correct.includes(+x.value);
          }),
        );
        submit.click();
      },
    };
  }

  // Таблиця «тип кроку → функція, що його малює»; плеєр викликає Components.mount().
  const KINDS = { video, pdf, presentation, quiz };
  w.Components = { T, h, sleep, mount: (step, root, ctx) => KINDS[step.type](step, root, ctx) };
})(window);
