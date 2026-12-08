/* Рівень 3 перевірки: імітація LMS. Відкриває заняття в jsdom (модель браузера), підставляє API LMS, що перевіряє
   кожне записане значення, автоматично проходить заняття як слухач, а потім заходить повторно.
   Запуск: node lms_check.js <розпакований_пакет> <1.2|2004>  → JSON в останньому рядку. */
const { JSDOM, VirtualConsole } = require("jsdom");
const path = require("path");
const dir = path.resolve(process.argv[2]),
  v2004 = process.argv[3] === "2004";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KEYS = v2004
  ? [
      "cmi.completion_status",
      "cmi.success_status",
      "cmi.location",
      "cmi.score.raw",
      "cmi.score.min",
      "cmi.score.max",
      "cmi.score.scaled",
      "cmi.session_time",
      "cmi.exit",
      "cmi.suspend_data",
    ]
  : [
      "cmi.core.lesson_status",
      "cmi.core.lesson_location",
      "cmi.core.score.raw",
      "cmi.core.score.min",
      "cmi.core.score.max",
      "cmi.core.session_time",
      "cmi.core.exit",
      "cmi.suspend_data",
    ];
const F = v2004
  ? ["Initialize", "Terminate", "GetValue", "SetValue", "Commit"]
  : ["LMSInitialize", "LMSFinish", "LMSGetValue", "LMSSetValue", "LMSCommit"];

// Перевірка одного значення моделі даних SCORM: допустимий ключ, словник статусів, числа, формати часу, ліміти.
function invalid(k, v) {
  // повертає опис помилки або null
  if (!KEYS.includes(k)) return `${k} не входить до моделі даних SCORM ${v2004 ? "2004" : "1.2"}`;
  const bad = (list) => !list.includes(v) && `недопустиме значення ${k}=${v}`;
  if (k === "cmi.core.lesson_status") return bad(["passed", "completed", "failed", "incomplete", "browsed", "not attempted"]);
  if (k === "cmi.completion_status") return bad(["completed", "incomplete", "not attempted", "unknown"]);
  if (k === "cmi.success_status") return bad(["passed", "failed", "unknown"]);
  if (/score\.(raw|min|max)$/.test(k) && (v === "" || isNaN(+v))) return `${k} має бути числом`;
  if (k === "cmi.score.scaled" && !(+v >= -1 && +v <= 1)) return `${k} має бути в межах −1…1`;
  if (k === "cmi.core.session_time" && !/^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/.test(v)) return `${k}: потрібен формат ГГ:ХХ:СС`;
  if (k === "cmi.session_time" && !/^P(T(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/.test(v)) return `${k}: потрібен формат ISO 8601`;
  if (k === "cmi.core.exit") return bad(["", "time-out", "suspend", "logout"]);
  if (k === "cmi.exit") return bad(["", "time-out", "suspend", "logout", "normal"]);
  if (k === "cmi.suspend_data" && v.length > (v2004 ? 64000 : 4096)) return "suspend_data перевищує допустиму довжину";
  return null;
}

// Імітований API LMS: записує всі виклики й одразу перевіряє кожне значення, яке записує пакет.
function fakeLMS(data, problems) {
  // імітований API LMS; data — «база даних» LMS
  const calls = [],
    st = { started: false, finished: false };
  const status = v2004 ? "cmi.completion_status" : "cmi.core.lesson_status";
  if (data[status] === undefined) data[status] = "not attempted";
  const api = {};
  api[F[0]] = () => {
    calls.push(F[0]);
    st.started = true;
    return "true";
  };
  api[F[1]] = () => {
    calls.push(F[1]);
    if (!st.started) problems.push("завершення до ініціалізації");
    st.finished = true;
    return "true";
  };
  api[F[2]] = (k) => (data[k] === undefined ? "" : String(data[k]));
  api[F[3]] = (k, v) => {
    calls.push(F[3]);
    if (!st.started || st.finished) problems.push("запис поза сеансом");
    const e = invalid(k, String(v));
    if (e) {
      problems.push(e);
      return "false";
    }
    data[k] = String(v);
    return "true";
  };
  api[F[4]] = () => {
    calls.push(F[4]);
    return "true";
  };
  for (const n of ["GetLastError", "GetErrorString", "GetDiagnostic"])
    api[(v2004 ? "" : "LMS") + n] = () => (n === "GetLastError" ? "0" : "");
  return { api, calls, st };
}

// Відкриває сторінку заняття в jsdom (модель браузера) з підставленим API LMS.
async function open(data, problems) {
  const lms = fakeLMS(data, problems);
  const dom = await JSDOM.fromFile(path.join(dir, "player", "index.html"), {
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(w) {
      w[v2004 ? "API_1484_11" : "API"] = lms.api;
    },
  });
  for (let i = 0; i < 60 && dom.window.document.readyState !== "complete"; i++) await sleep(50);
  await sleep(150);
  return { w: dom.window, lms };
}
const leave = async (h) => {
  h.w.dispatchEvent(new h.w.Event("pagehide"));
  await sleep(50);
};

(async () => {
  const problems = [],
    data = {};
  let h = await open(data, problems);
  const P = h.w.__player;
  if (!P) return finish(["заняття не запустилося (немає плеєра)"], "збій");
  if (P.items().length > 1 && P.go(1)) problems.push("наступний крок не заблоковано до виконання першого");
  try {
    await P.selfTest();
  } catch (e) {
    problems.push("під час проходження: " + e.message);
  }
  if (!P.compute().complete) problems.push("після проходження всіх кроків заняття не завершено");
  await leave(h);
  if (!h.lms.st.started) problems.push("немає ініціалізації сеансу");
  if (!h.lms.st.finished) problems.push("сеанс не завершено (Terminate/LMSFinish)");
  if (!h.lms.calls.includes(F[4])) problems.push("немає викликів Commit — дані можуть не зберегтися");
  const graded = P.compute().graded;
  const done = v2004
    ? data["cmi.completion_status"] === "completed"
    : ["completed", "passed"].includes(data["cmi.core.lesson_status"]);
  const passed = v2004 ? data["cmi.success_status"] === "passed" : data["cmi.core.lesson_status"] === "passed";
  if (!done) problems.push("LMS не отримала статус «завершено»");
  if (graded && !passed) problems.push("LMS не отримала статус «тест складено»");
  const statusText = v2004
    ? `completion=${data["cmi.completion_status"]}, success=${data["cmi.success_status"]}`
    : `lesson_status=${data["cmi.core.lesson_status"]}`;
  h = await open(data, problems); // повторний вхід
  if (!h.w.__player || !h.w.__player.compute().complete) problems.push("після повторного входу прогрес не відновлено");
  await leave(h);
  finish(problems, `${P.items().length} кроків, ${statusText}`);
})().catch((e) => finish([String(e)], "збій"));

function finish(problems, summary) {
  console.log(JSON.stringify({ problems, summary }));
  process.exit(0);
}
