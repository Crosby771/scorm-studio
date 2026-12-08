/* Сторінки студії.
   startPage  — стартова сторінка: зона завантаження файлів і кнопка «Спробувати на прикладі».
   editorPage — редактор заняття: блоки «Заняття», «Тест», «Дизайн», «SCORM-пакет» і перегляд очима слухача.
   Інтерфейс будується функцією h() з ui.js; стан заняття й автозбереження — у store.js. */
/* Сторінки студії: стартова (завантаження файлів) і редактор заняття (кроки, тест, дизайн, пакет, перегляд). */
import { h, icon, api, toast, field, sw, fmtSize, brand } from "./ui.js";
import { S, hooks, touch, flush, loadLesson, addFiles, uploadLogo } from "./store.js";
import { parseQuestions } from "./parser.js";

const ACCEPT = ".pdf,.pptx,.ppt,.odp,.mp4,.webm,.m4v";
export const PRESETS = {
  classic: { name: "Класична", c: ["#f4f6fa", "#ffffff", "#2f5d9e", "#eaf0fa"] },
  olive: { name: "Оливкова", c: ["#f2f3ec", "#ffffff", "#4b5a2a", "#e7ead9"] },
  ocean: { name: "Морська", c: ["#eef6f8", "#ffffff", "#0b6e8a", "#dcedf2"] },
  dark: { name: "Темна", c: ["#10151c", "#18202b", "#2f5d9e", "#1f2a38"] },
  contrast: { name: "Висококонтрастна", c: ["#000000", "#000000", "#ffeb3b", "#111111"] },
};
const LV = {
  1: "Структура пакета",
  2: "Правила схеми",
  3: "Проходження заняття в імітованій LMS",
  4: "Сумісність і доступність",
};

// Верхня панель студії: логотип, стан збереження, «Нове заняття», перемикач темної теми.
export function topbar(extra) {
  const dark = () => {
    const n = document.documentElement.dataset.ui === "dark" ? "light" : "dark";
    document.documentElement.dataset.ui = n;
    localStorage.setItem("sg-ui", n);
  };
  return h(
    "div",
    { class: "qtop" },
    brand(),
    h("div", { class: "grow" }),
    extra,
    h("a", { class: "btn plain sm", href: "#/" }, "Нове заняття"),
    h("button", { class: "ib", "aria-label": "Темна тема", onclick: dark }, icon("moon")),
  );
}

/* логотип: вибір із завантажених зображень або завантаження нового */
// Поле вибору логотипа: список уже завантажених зображень + кнопка завантаження нового файла.
function logoSelect(value, onchange) {
  const images = S.files.filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f.name));
  const sel = h(
    "select",
    { onchange: (e) => onchange(e.target.value) },
    h("option", { value: "" }, "— без логотипа —"),
    images.map((f) => h("option", { value: f.name }, f.name)),
  );
  sel.value = value || "";
  const fin = h("input", {
    type: "file",
    accept: ".png,.jpg,.jpeg,.gif,.webp",
    style: "display:none",
    onchange: async (e) => {
      const n = await uploadLogo(e.target.files);
      if (n) onchange(n);
    },
  });
  return h(
    "div",
    { class: "row" },
    h("div", { class: "grow" }, sel),
    h("button", { type: "button", class: "btn plain sm", onclick: () => fin.click() }, icon("upload", 16), "Завантажити"),
    fin,
  );
}

/* ----------------------------------------------------------------- початок */
export async function startPage(root) {
  root.innerHTML = "";
  const input = h("input", {
    type: "file",
    id: "quick-file",
    multiple: true,
    accept: ACCEPT,
    style: "display:none",
    onchange: (e) => go(e.target.files),
  });
  // Відправляє вибрані файли на сервер (з відсотком завантаження) і відкриває редактор нового заняття.
  async function go(files) {
    if (!files.length) return;
    const fd = new FormData();
    [...files].forEach((f) => fd.append("files", f));
    const msg = h("div", {}, "Завантажуємо файли… 0%");
    drop.innerHTML = "";
    drop.append(h("span", { class: "spin" }), msg);
    try {
      const r = await api.upload("/api/lessons", fd, (p) => {
        msg.textContent = p < 100 ? `Завантажуємо файли… ${p}%` : "Обробляємо файли (це може тривати до хвилини)…";
      });
      sessionStorage.setItem("sg-report", JSON.stringify(r));
      location.hash = "#/q/" + r.id;
    } catch (e) {
      toast(e.message, true);
      startPage(root);
    }
  }
  const drop = h(
    "div",
    { class: "bigdrop", id: "quick-drop", tabindex: 0, onclick: () => input.click() },
    icon("upload", 44),
    h("h2", {}, "Перетягніть сюди PDF, презентацію або відео"),
    h("p", {}, "Система перетворить матеріал на SCORM-пакет із готовим інтерфейсом для Moodle та ILIAS"),
    h(
      "div",
      { class: "types" },
      ["PDF", "PPTX", "MP4"].map((t) => h("span", { class: "chip" }, t)),
    ),
    input,
  );
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    go(e.dataTransfer.files);
  });
  root.append(
    h(
      "div",
      { class: "qpage" },
      topbar(),
      h(
        "div",
        { class: "qhero" },
        drop,
        h(
          "div",
          { class: "row", style: "justify-content:center;margin-top:18px" },
          h(
            "button",
            {
              class: "btn ghost",
              id: "quick-sample",
              onclick: async () => {
                const r = await api.post("/api/sample");
                if (r.warnings && r.warnings.length) toast(r.warnings.join(" "), true);
                location.hash = "#/q/" + r.id;
              },
            },
            icon("play"),
            "Спробувати на прикладі",
          ),
        ),
        h(
          "ol",
          { class: "how" },
          h("li", {}, h("b", {}, "Завантажте"), " файл(и) — кілька файлів стануть кроками заняття"),
          h("li", {}, h("b", {}, "Налаштуйте дизайн і тест"), " — результат видно одразу"),
          h("li", {}, h("b", {}, "Завантажте SCORM-пакет"), " і додайте його в Moodle або ILIAS"),
        ),
      ),
    ),
  );
}

/* ----------------------------------------------------------------- редактор */
export async function editorPage(root, id) {
  await loadLesson(id);
  const P = S.lesson;
  const rep = JSON.parse(sessionStorage.getItem("sg-report") || "null");
  sessionStorage.removeItem("sg-report");
  let frame,
    overlay,
    status,
    designBox,
    stepsBox,
    testBox,
    resultBox,
    rebuildTimer,
    device = "desktop",
    previewStart = null,
    viewMode = "free",
    lastPreview = null;
  // Адреса завантаженого файла заняття (потрібна для показу логотипа в перегляді).
  const assetUrl = (n) => `/api/lessons/${S.id}/file/${encodeURIComponent(n)}`;
  const previewTheme = () => ({ ...P.theme, logo: P.theme.logo ? assetUrl(P.theme.logo) : "" });
  // «Живий» дизайн: передає поточні параметри теми плеєру в iframe без повторного формування пакета.
  const live = () => {
    try {
      frame.contentWindow.__player && frame.contentWindow.__player.applyTheme(previewTheme());
    } catch (e) {
      /* iframe ще не завантажено */
    }
  };
  hooks.status = () => {
    if (status)
      status.textContent = { saved: "Збережено ✓", dirty: "Зберігаю…", saving: "Зберігаю…", error: "Помилка збереження" }[S.save];
  };
  hooks.problems = () => {
    const el = document.getElementById("test-problems");
    if (!el) return;
    const pr = S.problems.filter((p) => p.item === "test");
    el.innerHTML = "";
    if (P.test_enabled && pr.length)
      el.append(
        h(
          "div",
          { class: "pbox" },
          h(
            "ul",
            {},
            pr.map((p) => h("li", {}, p.msg)),
          ),
        ),
      );
  };
  // Обгортка для кнопок дизайну: змінити параметр → зберегти → оновити перегляд → перемалювати панель.
  const design = (fn) => (v) => {
    fn(v);
    touch();
    live();
    drawDesign();
  };

  // Позначка «перегляд оновлюється» (data-busy на iframe): використовується в автоматичних тестах.
  const busy = (v) => {
    if (frame) frame.dataset.busy = v ? "1" : "0";
  };
  // Повне оновлення перегляду: зберігаємо зміни, сервер формує пакет-перегляд, iframe завантажує його.
  // Помилки (наприклад, немає LibreOffice) показуються поверх перегляду.
  async function rebuild() {
    clearTimeout(rebuildTimer);
    busy(true);
    overlay.hidden = false;
    overlay.innerHTML = "";
    overlay.append(h("span", { class: "spin" }), h("div", {}, "Оновлюю перегляд…"));
    await flush();
    try {
      const r = await api.post(`/api/lessons/${S.id}/preview`, {});
      if (r.error) {
        overlay.innerHTML = "";
        overlay.append(
          h(
            "div",
            { class: "pbox" },
            h("b", {}, "Перегляд неможливий:"),
            h(
              "ul",
              {},
              r.problems.map((p) => h("li", {}, p.msg)),
            ),
          ),
        );
        busy(false);
        return;
      }
      lastPreview = r;
      loadFrame();
      overlay.hidden = true;
    } catch (e) {
      overlay.innerHTML = "";
      overlay.append(h("div", { class: "pbox" }, e.message));
      busy(false);
    }
  }
  // Завантажує перегляд у iframe; ?start=test відкриває одразу тест, ?mode=learner — режим «як у слухача».
  const loadFrame = () => {
    if (lastPreview)
      frame.src =
        `${lastPreview.url}?t=${Date.now()}` +
        (previewStart ? `&start=${previewStart}` : "") +
        (viewMode === "learner" ? "&mode=learner" : "");
  };
  // Відкладене оновлення: кілька змін поспіль дають лише одне перезбирання перегляду.
  const rebuildSoon = (ms = 900) => {
    busy(true);
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuild, ms);
  };

  /* ---- кроки заняття */
  // Список кроків заняття: перейменування, зміна порядку стрілками, видалення (останній крок не видаляється).
  function drawSteps() {
    stepsBox.innerHTML = "";
    P.steps.forEach((s, i) =>
      stepsBox.append(
        h(
          "div",
          { class: "qstep" },
          h("span", { class: "chip" }, i + 1),
          icon(s.type, 16),
          (() => {
            const inp = h("input", { type: "text", value: s.title, "aria-label": "Назва кроку" });
            inp.addEventListener("input", () => {
              s.title = inp.value;
              touch();
            });
            inp.addEventListener("change", () => {
              previewStart = null;
              rebuildSoon();
            });
            return inp;
          })(),
          h(
            "button",
            {
              class: "ib",
              "aria-label": "Вгору",
              disabled: i === 0,
              onclick: () => {
                [P.steps[i - 1], P.steps[i]] = [P.steps[i], P.steps[i - 1]];
                touch();
                drawSteps();
                rebuildSoon();
              },
            },
            icon("up", 16),
          ),
          h(
            "button",
            {
              class: "ib",
              "aria-label": "Вниз",
              disabled: i === P.steps.length - 1,
              onclick: () => {
                [P.steps[i + 1], P.steps[i]] = [P.steps[i], P.steps[i + 1]];
                touch();
                drawSteps();
                rebuildSoon();
              },
            },
            icon("down", 16),
          ),
          h(
            "button",
            {
              class: "ib danger",
              "aria-label": "Видалити крок",
              disabled: P.steps.length === 1,
              onclick: () => {
                P.steps.splice(i, 1);
                touch();
                drawSteps();
                rebuildSoon();
              },
            },
            icon("x", 16),
          ),
        ),
      ),
    );
    if (!P.steps.length) stepsBox.append(h("div", { class: "hint" }, "Немає кроків — додайте файли."));
  }
  // Після додавання файлів оновлюємо всі блоки редактора, щоб вони працювали з актуальним станом заняття.
  const redrawAll = () => {
    drawSteps();
    drawTest();
    drawDesign();
    if (titleIn) titleIn.value = P.title;
  };
  const addIn = h("input", {
    type: "file",
    multiple: true,
    accept: ACCEPT,
    id: "quick-add",
    style: "display:none",
    onchange: async (e) => {
      const prog = (p) => {
        overlay.hidden = false;
        overlay.innerHTML = "";
        overlay.append(h("span", { class: "spin" }), h("div", {}, p < 100 ? `Завантажуємо файли… ${p}%` : "Обробляємо файли…"));
      };
      try {
        const r = await addFiles(e.target.files, prog);
        redrawAll();
        toast((r.report[0] || "Додано") + (r.warnings.length ? ` · зауважень: ${r.warnings.length}` : ""), r.warnings.length > 0);
        if (r.warnings.length) alert(r.warnings.join("\n"));
        rebuild();
      } catch (err) {
        overlay.hidden = true;
        toast(err.message, true);
      }
      e.target.value = "";
    },
  });

  /* ---- тест: максимально просто */
  // Порожнє питання за замовчуванням: один правильний варіант, три поля для варіантів.
  const blankQ = () => ({
    type: "single",
    text: "",
    options: ["", "", ""],
    correct: [],
    points: 1,
    explanation: "",
    image: "",
    image_alt: "",
  });
  // Будь-яка зміна тесту: перегляд після оновлення відкриється на тесті.
  const testChanged = (ms) => {
    previewStart = "test";
    rebuildSoon(ms);
  };
  // Перевірки повноти питання — для підказок під карткою (порожні рядки при цьому ігноруються).
  const filled = (q) => (q.options || []).filter((o) => o.trim()).length;
  const complete = (q) =>
    !!q.text.trim() &&
    (q.options || []).filter((o) => o.trim()).length >= 2 &&
    (q.correct || []).some((c) => (q.options[c] || "").trim());
  // Ряд кнопок-перемикачів (наприклад, «50% 60% 70%…»); обрана кнопка підсвічується.
  function chipsRow(opts, val, pick) {
    return h(
      "div",
      { class: "chips" },
      opts.map(([v, t]) =>
        h(
          "button",
          { type: "button", class: "chip-btn" + (val === v ? " on" : ""), "aria-pressed": val === v, onclick: () => pick(v) },
          t,
        ),
      ),
    );
  }
  // Картка одного питання: текст, варіанти з позначкою правильного, Enter додає варіант,
  // перемикач «кілька правильних», кнопки видалення; під карткою — підказка, чого бракує.
  function qCard(q, i) {
    const qs = P.test.questions;
    const del = h(
      "button",
      {
        class: "ib danger",
        "aria-label": "Видалити питання",
        title: "Видалити питання",
        onclick: () => {
          qs.splice(i, 1);
          touch();
          drawTest();
          testChanged();
        },
      },
      icon("trash", 16),
    );
    const qin = h("input", {
      type: "text",
      class: "tq-text",
      value: q.text,
      placeholder: "Текст питання",
      "aria-label": `Питання ${i + 1}`,
    });
    const warn = h("div", { class: "tq-warn" });
    const refreshWarn = () => {
      warn.textContent =
        !q.text.trim() && filled(q)
          ? "Введіть текст питання"
          : q.text.trim() && !complete(q)
            ? q.options.filter((o) => o.trim()).length < 2
              ? "Потрібно щонайменше 2 варіанти"
              : "Відмітьте правильну відповідь"
            : "";
    };
    qin.addEventListener("input", () => {
      q.text = qin.value;
      touch();
      refreshWarn();
    });
    qin.addEventListener("change", () => testChanged());
    const card = h("div", { class: "tq" }, h("div", { class: "tq-head" }, h("span", { class: "chip" }, i + 1), qin, del));
    const multi = q.type === "multiple";
    card.append(h("div", { class: "hint" }, multi ? "Відмітьте всі правильні відповіді" : "Відмітьте правильну відповідь"));
    const addOpt = () => {
      q.options.push("");
      touch();
      drawTest();
      const c = testBox.querySelectorAll(".tq")[i];
      if (c) {
        const ins = c.querySelectorAll(".tq-opt");
        ins[ins.length - 1].focus();
      }
    };
    q.options.forEach((o, oi) => {
      const mark = h("input", {
        type: multi ? "checkbox" : "radio",
        name: "tq" + i,
        checked: q.correct.includes(oi),
        "aria-label": "Правильна відповідь",
      });
      mark.addEventListener("change", () => {
        q.correct = multi ? (mark.checked ? [...new Set([...q.correct, oi])].sort() : q.correct.filter((x) => x !== oi)) : [oi];
        touch();
        refreshWarn();
        testChanged();
      });
      const inp = h("input", {
        type: "text",
        class: "tq-opt",
        value: o,
        placeholder: `Варіант ${oi + 1}`,
        "aria-label": `Варіант ${oi + 1}`,
      });
      inp.addEventListener("input", () => {
        q.options[oi] = inp.value;
        touch();
        refreshWarn();
      });
      inp.addEventListener("change", () => testChanged());
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (oi === q.options.length - 1) addOpt();
          else {
            const ins = card.querySelectorAll(".tq-opt");
            ins[oi + 1].focus();
          }
        }
      });
      card.append(
        h(
          "div",
          { class: "opt" },
          mark,
          inp,
          q.options.length > 2
            ? h(
                "button",
                {
                  class: "ib",
                  "aria-label": "Видалити варіант",
                  onclick: () => {
                    q.options.splice(oi, 1);
                    q.correct = q.correct.filter((x) => x !== oi).map((x) => (x > oi ? x - 1 : x));
                    touch();
                    drawTest();
                    testChanged();
                  },
                },
                icon("x", 16),
              )
            : h("span", { style: "width:32px" }),
        ),
      );
    });
    card.append(
      h(
        "div",
        { class: "tq-foot" },
        h("button", { class: "btn plain sm", onclick: addOpt }, icon("plus", 16), "Варіант"),
        sw("Можна обрати кілька правильних", multi, (v) => {
          q.type = v ? "multiple" : "single";
          if (!v && q.correct.length > 1) q.correct = [q.correct[0]];
          touch();
          drawTest();
          testChanged();
        }),
      ),
      warn,
    );
    refreshWarn();
    return card;
  }
  // Вікно «Вставити з Word»: текст розбирається функцією parseQuestions (parser.js) і додається до тесту.
  function pasteDialog() {
    const ta = h("textarea", {
      id: "tq-paste-text",
      rows: 12,
      placeholder:
        "1. Яка першочергова дія?\nа) Підійти й оглянути\nб) Зупинити рух і доповісти *\nв) Продовжити рух\n\n2. Що з перелічного правильне?\nа) Охорона *\nб) Огляд самостійно\nв) Безпечна відстань *",
    });
    const m = h(
      "div",
      { class: "modal", role: "dialog", "aria-modal": "true" },
      h(
        "div",
        { class: "mbox", style: "max-width:680px;margin:auto;flex:none" },
        h(
          "header",
          {},
          h("b", {}, "Вставити питання з Word або тексту"),
          h("div", { class: "grow" }),
          h("button", { class: "ib", id: "tq-paste-close", "aria-label": "Закрити", onclick: () => m.remove() }, icon("x")),
        ),
        h(
          "div",
          { style: "padding:16px 20px" },
          h(
            "p",
            { class: "hint", style: "margin-top:0" },
            "Питання — з номером, варіанти — «а)», «б)» або «-». Правильний варіант позначте зірочкою «*» в кінці або рядком «Відповідь: б» після варіантів. Питання розділяйте порожнім рядком.",
          ),
          ta,
          h(
            "div",
            { class: "row", style: "margin-top:12px" },
            h(
              "button",
              {
                class: "btn",
                id: "tq-paste-ok",
                onclick: () => {
                  const r = parseQuestions(ta.value);
                  if (!r.questions.length) {
                    toast("Не вдалося розпізнати питання. Перевірте формат (див. приклад у полі).", true);
                    return;
                  }
                  P.test.questions = P.test.questions
                    .filter((q) => q.text.trim() || q.options.some((o) => o.trim()))
                    .concat(r.questions);
                  m.remove();
                  touch();
                  drawTest();
                  testChanged(400);
                  toast(
                    `Додано питань: ${r.questions.length}` +
                      (r.noCorrect ? `. Без правильної відповіді: ${r.noCorrect} — відмітьте її` : "") +
                      (r.skipped ? `. Пропущено (менше 2 варіантів): ${r.skipped}` : ""),
                    r.noCorrect > 0 || r.skipped > 0,
                  );
                },
              },
              "Додати питання",
            ),
            h("button", { class: "btn plain", id: "tq-paste-cancel", onclick: () => m.remove() }, "Скасувати"),
          ),
        ),
      ),
    );
    document.body.append(m);
    ta.focus();
  }
  // Блок «Тест»: перемикач тесту, картки питань, кнопки додавання/вставки, умови зарахування (відсоток і спроби).
  function drawTest() {
    testBox.innerHTML = "";
    testBox.append(
      h(
        "label",
        { class: "switch" },
        h("input", {
          type: "checkbox",
          id: "test-toggle",
          checked: P.test_enabled,
          onchange: (e) => {
            P.test_enabled = e.target.checked;
            if (P.test_enabled && !P.test.questions.length) P.test.questions.push(blankQ());
            touch();
            drawTest();
            testChanged(300);
          },
        }),
        h("span", {}, "Додати тест наприкінці заняття"),
      ),
    );
    if (!P.test_enabled) {
      testBox.append(h("div", { class: "hint" }, "Без тесту заняття зараховується після перегляду всіх кроків."));
      return;
    }
    const ready = P.test.questions.filter(complete).length;
    testBox.append(
      h(
        "div",
        { class: "hint", id: "test-count" },
        ready ? `Питань у тесті: ${ready}` : "Заповніть хоча б одне питання — інакше тест не потрапить у пакет.",
      ),
    );
    P.test.questions.forEach((q, i) => testBox.append(qCard(q, i)));
    testBox.append(
      h(
        "div",
        { class: "row", style: "margin:10px 0" },
        h(
          "button",
          {
            class: "btn",
            id: "tq-add",
            onclick: () => {
              P.test.questions.push(blankQ());
              touch();
              drawTest();
              const l = testBox.querySelectorAll(".tq-text");
              if (l.length) l[l.length - 1].focus();
            },
          },
          icon("plus", 16),
          "Додати питання",
        ),
        h("button", { class: "btn plain", id: "tq-paste", onclick: pasteDialog }, "Вставити з Word"),
      ),
      h("div", { class: "qsep" }, "Умови зарахування"),
      field(
        "Правильних відповідей для зарахування",
        chipsRow(
          [50, 60, 70, 80, 90, 100].map((n) => [n, n + "%"]),
          P.test.pass_,
          (v) => {
            P.test.pass_ = v;
            touch();
            drawTest();
            testChanged();
          },
        ),
      ),
      field(
        "Кількість спроб",
        chipsRow(
          [
            [0, "Необмежено"],
            [1, "1"],
            [2, "2"],
            [3, "3"],
          ],
          P.test.attempts || 0,
          (v) => {
            P.test.attempts = v;
            touch();
            drawTest();
            testChanged();
          },
        ),
      ),
      h("div", { id: "test-problems" }),
    );
    hooks.problems();
  }

  /* ---- дизайн */
  // Блок «Дизайн»: тема, колір, логотип, шрифт, кнопки, навігація, макет, шапка/підвал, кнопки-посилання.
  function drawDesign() {
    const t = P.theme,
      sc = designBox.scrollTop;
    designBox.innerHTML = "";
    const lab = (k, ph) => {
      const i = h("input", { type: "text", value: (t.labels || {})[k] || "", placeholder: ph });
      i.addEventListener("input", () => {
        t.labels = t.labels || {};
        t.labels[k] = i.value;
        touch();
        live();
      });
      return i;
    };
    const txt = (key, ph) => {
      const i = h("input", { type: "text", value: t[key] || "", placeholder: ph });
      i.addEventListener("input", () => {
        t[key] = i.value;
        touch();
        live();
      });
      return i;
    };
    designBox.append(
      field(
        "Тема",
        h(
          "div",
          { class: "presets sm" },
          Object.entries(PRESETS).map(([k, v]) =>
            h(
              "button",
              {
                type: "button",
                class: "preset" + (t.preset === k ? " on" : ""),
                "aria-pressed": t.preset === k,
                onclick: () => design((x) => (t.preset = x))(k),
              },
              h(
                "div",
                { class: "sw" },
                v.c.map((c) => h("i", { style: `background:${c}` })),
              ),
              h("b", {}, v.name),
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "grid2" },
        field(
          "Акцентний колір",
          h(
            "div",
            { class: "row" },
            h("input", {
              type: "color",
              value: t.accent || PRESETS[t.preset].c[2],
              oninput: (e) => {
                t.accent = e.target.value;
                touch();
                live();
              },
            }),
            h("button", { class: "btn plain sm", onclick: () => design(() => (t.accent = ""))() }, "Скинути"),
          ),
        ),
        field(
          "Логотип",
          logoSelect(
            t.logo,
            design((v) => (t.logo = v)),
          ),
        ),
      ),
      field(
        "Шрифт",
        chipsRow(
          [
            ["system", "Звичайний"],
            ["serif", "З засічками"],
            ["rounded", "Округлий"],
          ],
          t.font || "system",
          design((v) => (t.font = v)),
        ),
      ),
      field(
        "Розмір тексту",
        chipsRow(
          [
            [0.9, "Менший"],
            [1, "Звичайний"],
            [1.15, "Більший"],
            [1.3, "Великий"],
          ],
          t.fscale || 1,
          design((v) => (t.fscale = v)),
        ),
      ),
      h("div", { class: "qsep" }, "Кнопки"),
      field(
        "Форма кнопок",
        chipsRow(
          [
            ["sharp", "Прямі"],
            ["round", "Закруглені"],
            ["pill", "Капсула"],
          ],
          t.radius || "round",
          design((v) => (t.radius = v)),
        ),
      ),
      field(
        "Стиль кнопок",
        chipsRow(
          [
            ["filled", "Залиті"],
            ["outline", "Контурні"],
          ],
          t.btn || "filled",
          design((v) => (t.btn = v)),
        ),
      ),
      h(
        "div",
        { class: "grid2" },
        field("Текст «Далі»", lab("next", "Далі →")),
        field("Текст «Назад»", lab("prev", "← Назад")),
        field("Текст «Опрацьовано»", lab("done", "Позначити як опрацьоване")),
        field("Текст «Завершити»", lab("finish", "Завершити заняття")),
      ),
      field(
        "Розташування кнопок навігації",
        chipsRow(
          [
            ["bottom", "Знизу"],
            ["top", "Згори"],
          ],
          t.nav || "bottom",
          design((v) => (t.nav = v)),
        ),
      ),
      h("div", { class: "qsep" }, "Макет"),
      field(
        "Меню кроків",
        chipsRow(
          [
            ["auto", "Автоматично"],
            ["sidebar", "Бічне меню"],
            ["compact", "Без меню (компактно)"],
          ],
          t.layout || "auto",
          design((v) => (t.layout = v)),
        ),
      ),
      sw("Показувати смугу прогресу", t.progress !== false, (v) => {
        t.progress = v;
        touch();
        live();
      }),
      h(
        "div",
        { class: "grid2" },
        field("Заголовок у шапці", txt("header", P.title)),
        field("Текст у підвалі", txt("footer", "Назва навчального закладу")),
      ),
      h("div", { class: "qsep" }, "Додаткові кнопки-посилання (до 3)"),
      ...(t.links || []).map((l, i) =>
        h(
          "div",
          { class: "opt" },
          (() => {
            const a = h("input", { type: "text", value: l.label, placeholder: "Назва кнопки" });
            a.addEventListener("input", () => {
              l.label = a.value;
              touch();
              live();
            });
            return a;
          })(),
          (() => {
            const a = h("input", { type: "text", value: l.url, placeholder: "https://…" });
            a.addEventListener("input", () => {
              l.url = a.value;
              touch();
              live();
            });
            return a;
          })(),
          h(
            "button",
            { class: "ib danger", "aria-label": "Видалити кнопку", onclick: () => design(() => t.links.splice(i, 1))() },
            icon("x", 16),
          ),
        ),
      ),
      (t.links || []).length < 3
        ? h(
            "button",
            {
              class: "btn plain sm",
              id: "add-link",
              onclick: () =>
                design(() => {
                  t.links = t.links || [];
                  t.links.push({ label: "Додаткові матеріали", url: "https://" });
                })(),
            },
            icon("plus", 16),
            "Додати кнопку-посилання",
          )
        : null,
    );
    designBox.scrollTop = sc;
  }

  /* ---- пакет */
  // Картка результату для кожної версії SCORM: стан, попередження, час, розмір, кнопка ZIP і деталі перевірки.
  function drawResults(out, r) {
    out.innerHTML = "";
    if (r.error) {
      out.append(
        h(
          "div",
          { class: "pbox" },
          h("b", {}, "Пакет не сформовано:"),
          h(
            "ul",
            {},
            r.problems.map((p) => h("li", {}, p.msg)),
          ),
        ),
      );
      return;
    }
    r.results.forEach((x) => {
      const groups = [1, 2, 3, 4].map((l) => [l, x.checks.filter((c) => c.level === l)]).filter(([, a]) => a.length);
      out.append(
        h(
          "section",
          { class: "res" },
          h(
            "header",
            {},
            h("b", {}, "SCORM " + x.profile),
            h("span", { class: "badge " + (x.passed ? "b-ok" : "b-bad") }, x.passed ? "пакет готовий" : "є помилки"),
            x.warnings ? h("span", { class: "badge b-warn" }, `попереджень: ${x.warnings}`) : null,
            h("div", { class: "grow" }),
            x.download ? h("a", { class: "btn", href: x.download }, icon("download"), "Завантажити ZIP") : null,
          ),
          h(
            "div",
            { class: "lv" },
            h(
              "div",
              { class: "kpi" },
              h("span", {}, "Час: ", h("b", {}, x.seconds.toFixed(1) + " с")),
              h("span", {}, "Розмір: ", h("b", {}, x.size_kb + " КБ")),
            ),
            h(
              "details",
              {},
              h("summary", { class: "hint" }, "Деталі перевірки"),
              groups.map(([l, arr]) => [
                h("h5", {}, LV[l]),
                h(
                  "ul",
                  {},
                  arr.map((c) =>
                    h(
                      "li",
                      { class: c.ok ? "ok" : c.severity === "critical" ? "bad" : c.severity === "warning" ? "warn" : "info" },
                      c.name,
                      c.message && !c.ok ? [" ", h("small", {}, "— " + c.message)] : null,
                    ),
                  ),
                ),
              ]),
            ),
          ),
        ),
      );
    });
  }
  // «Сформувати SCORM-пакет»: зберегти зміни, сформувати й перевірити пакети на сервері, показати результат.
  async function build() {
    await flush();
    resultBox.innerHTML = "";
    resultBox.append(h("div", { class: "row" }, h("span", { class: "spin" }), "Формуємо та перевіряємо пакет…"));
    try {
      const r = await api.post(`/api/lessons/${S.id}/build`, { functional: true });
      drawResults(resultBox, r);
      if (!r.error && r.results.some((x) => x.passed))
        resultBox.append(
          h(
            "div",
            { class: "hint", style: "margin-top:8px" },
            "Moodle: «Додати діяльність → SCORM-пакет» і завантажте ZIP. ILIAS: «Навчальний модуль SCORM».",
          ),
        );
    } catch (e) {
      resultBox.innerHTML = "";
      toast(e.message, true);
    }
  }
  // Перемикач версії SCORM (1.2 — Moodle та ILIAS; 2004 — ILIAS / NATO DEEP); хоча б одна має лишитися.
  const prof = (v, t) =>
    sw(t, P.profiles.includes(v), (c) => {
      P.profiles = c ? [...new Set([...P.profiles, v])] : P.profiles.filter((x) => x !== v);
      if (!P.profiles.length) P.profiles = ["1.2"];
      touch();
    });

  /* ---- каркас */
  status = h("span", { class: "save" });
  const titleIn = h("input", {
    type: "text",
    value: P.title,
    id: "quick-title",
    "aria-label": "Назва заняття",
    oninput: (e) => {
      P.title = e.target.value;
      touch();
    },
    onchange: () => rebuildSoon(),
  });
  stepsBox = h("div", {});
  testBox = h("div", { id: "testbox" });
  designBox = h("div", { class: "qdesign" });
  resultBox = h("div", { id: "quick-result" });
  frame = h("iframe", {
    title: "Перегляд заняття",
    class: "qframe",
    "data-busy": "0",
    onload: () => {
      live();
      busy(false);
    },
  });
  overlay = h("div", { class: "qoverlay" });
  const stage = h("div", { class: "qstage" }, h("div", { class: "qdev", id: "qdev" }, frame, overlay));
  // Перемикач ширини перегляду: «Комп'ютер» або «Телефон» (390 px).
  const dev = (d) => {
    device = d;
    stage.dataset.dev = d;
    devBtns.forEach((b) => b.classList.toggle("on", b.dataset.d === d));
  };
  const devBtns = [
    ["desktop", "Комп'ютер"],
    ["mobile", "Телефон"],
  ].map(([d, t]) => h("button", { class: "chip-btn" + (d === device ? " on" : ""), "data-d": d, onclick: () => dev(d) }, t));
  const modeBtns = [
    ["free", "Вільний перегляд"],
    ["learner", "Як у слухача"],
  ].map(([m, t]) =>
    h(
      "button",
      {
        class: "chip-btn" + (m === viewMode ? " on" : ""),
        "data-m": m,
        title: m === "free" ? "Усі кроки відкриті для вільного переходу" : "Кроки відкриваються по порядку, як у LMS",
        onclick: () => {
          viewMode = m;
          modeBtns.forEach((b) => b.classList.toggle("on", b.dataset.m === m));
          loadFrame();
        },
      },
      t,
    ),
  );
  root.innerHTML = "";
  root.append(
    h(
      "div",
      { class: "qpage full" },
      topbar(status),
      h(
        "div",
        { class: "qgrid" },
        h(
          "section",
          { class: "qpanel" },
          h(
            "div",
            { class: "card" },
            h("h3", {}, "1. Заняття"),
            field("Назва заняття", titleIn),
            h("b", {}, "Кроки (за порядком проходження)"),
            stepsBox,
            h(
              "div",
              { class: "row", style: "margin:8px 0" },
              h("button", { class: "btn plain sm", onclick: () => addIn.click() }, icon("upload", 16), "Додати файли"),
              addIn,
            ),
          ),
          h("div", { class: "card" }, h("h3", {}, "2. Тест (необов'язково)"), testBox),
          h("div", { class: "card" }, h("h3", {}, "3. Дизайн"), designBox),
          h(
            "div",
            { class: "card" },
            h("h3", {}, "4. SCORM-пакет"),
            prof("1.2", "SCORM 1.2 — Moodle та ILIAS (рекомендовано)"),
            prof("2004", "SCORM 2004 — ILIAS / NATO DEEP"),
            h(
              "button",
              { class: "btn", id: "quick-build", style: "margin:10px 0", onclick: build },
              icon("pkg"),
              "Сформувати SCORM-пакет",
            ),
            resultBox,
          ),
        ),
        h(
          "section",
          { class: "qpreview" },
          h(
            "div",
            { class: "row", style: "margin-bottom:8px" },
            h("b", {}, "Перегляд заняття"),
            h("div", { class: "grow" }),
            ...modeBtns,
            ...devBtns,
            h("button", { class: "btn plain sm", onclick: () => rebuild() }, "Оновити"),
          ),
          stage,
        ),
      ),
    ),
  );
  drawSteps();
  drawTest();
  drawDesign();
  hooks.status();
  dev("desktop");
  rebuild();
  if (rep && (rep.report || []).length) toast(rep.report.join(" · ").slice(0, 160), (rep.warnings || []).length > 0);
}
