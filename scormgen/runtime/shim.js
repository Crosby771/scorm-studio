/* Спільний модуль виконання (runtime shim): взаємодія навчального об'єкта з LMS.
   Підтримує SCORM 1.2 (window.API) та SCORM 2004 (window.API_1484_11). */
(function (w) {
  "use strict";
  var S = {
    api: null,
    ver: null,
    ready: false,
    finished: false,
    standalone: false,
    started: Date.now(),
    calls: [],
    status: "",
    best: "",
  };

  function log() {
    try {
      console.log.apply(console, ["[SCORM-shim]"].concat([].slice.call(arguments)));
    } catch (e) {}
  }

  // Шукає об'єкт API LMS у вікні та його батьківських вікнах (пакет зазвичай відкривається у фреймі Moodle).
  function scan(win) {
    var n = 0;
    while (win && n < 20) {
      try {
        if (win.API_1484_11) return { api: win.API_1484_11, ver: "2004" };
        if (win.API) return { api: win.API, ver: "1.2" };
      } catch (e) {}
      if (win.parent && win.parent !== win) {
        win = win.parent;
        n++;
      } else break;
    }
    return null;
  }
  // Перевіряє поточне вікно, батьківські та вікно, що відкрило пакет (режим «нове вікно» в Moodle).
  function find() {
    var r = scan(w);
    if (!r) {
      try {
        if (w.opener) r = scan(w.opener);
      } catch (e) {}
    }
    return r;
  }

  // Викликає функцію API з потрібною назвою: LMSSetValue для SCORM 1.2 або SetValue для 2004.
  function call(name12, name04, a, b) {
    var fn = S.ver === "2004" ? name04 : name12;
    var r;
    try {
      r = b === undefined ? S.api[fn](a) : S.api[fn](a, b);
    } catch (e) {
      log("помилка виклику", fn, e);
      r = "false";
    }
    S.calls.push(fn);
    return r;
  }
  function pad(n) {
    return (n < 10 ? "0" : "") + n;
  }
  // Тривалість сеансу у форматі, якого вимагає стандарт: ГГ:ХХ:СС (1.2) або PT…H…M…S (2004).
  function sessionTime() {
    var s = Math.round((Date.now() - S.started) / 1000),
      h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      x = s % 60;
    return S.ver === "2004" ? "PT" + h + "H" + m + "M" + x + "S" : pad(h) + ":" + pad(m) + ":" + pad(x);
  }

  S.init = function () {
    if (S.ready) return true;
    var f = find();
    if (!f) {
      S.standalone = true;
      S.ready = true;
      log("LMS API не знайдено: автономний режим (дані не зберігаються).");
      return false;
    }
    S.api = f.api;
    S.ver = f.ver;
    var ok = String(call("LMSInitialize", "Initialize", "")) === "true";
    S.ready = ok;
    if (!ok) {
      log("Initialize не вдалося");
      return false;
    }
    var st = S.get(S.ver === "2004" ? "cmi.completion_status" : "cmi.core.lesson_status");
    S.status = st || "";
    if (S.ver === "1.2" && (st === "passed" || st === "completed")) S.best = st;
    if (S.ver === "2004") {
      if (S.get("cmi.success_status") === "passed") S.best = "passed";
      else if (st === "completed") S.best = "completed";
    }
    if (S.ver === "1.2" && (st === "not attempted" || st === "")) S.set("cmi.core.lesson_status", "incomplete");
    if (S.ver === "2004" && (st === "not attempted" || st === "unknown" || st === ""))
      S.set("cmi.completion_status", "incomplete");
    S.commit();
    return true;
  };

  S.get = function (k) {
    if (S.standalone || !S.api) return "";
    var r = call("LMSGetValue", "GetValue", k);
    return r == null ? "" : String(r);
  };
  S.set = function (k, v) {
    if (S.standalone || !S.api) return false;
    return String(call("LMSSetValue", "SetValue", k, String(v))) === "true";
  };
  S.commit = function () {
    if (S.standalone || !S.api) return false;
    return String(call("LMSCommit", "Commit", "")) === "true";
  };

  S.getLocation = function () {
    return S.get(S.ver === "2004" ? "cmi.location" : "cmi.core.lesson_location");
  };
  S.setLocation = function (v) {
    S.set(S.ver === "2004" ? "cmi.location" : "cmi.core.lesson_location", v);
  };
  S.getSuspend = function () {
    return S.get("cmi.suspend_data");
  };
  S.setSuspend = function (v) {
    S.set("cmi.suspend_data", v);
  };

  /* Навчальний об'єкт переглянуто / опрацьовано. Статус "passed" не знижується. */
  S.complete = function () {
    if (S.best === "passed") return;
    if (S.ver === "2004") S.set("cmi.completion_status", "completed");
    else if (S.ver === "1.2") S.set("cmi.core.lesson_status", "completed");
    S.best = S.best || "completed";
    S.commit();
  };

  /* Результат тесту у відсотках (0..100) та прохідний бал. */
  S.score = function (percent, passMark) {
    percent = Math.max(0, Math.min(100, Math.round(percent * 100) / 100));
    var passed = percent >= passMark;
    if (S.ver === "2004") {
      S.set("cmi.score.min", 0);
      S.set("cmi.score.max", 100);
      S.set("cmi.score.raw", percent);
      S.set("cmi.score.scaled", (percent / 100).toFixed(4));
      S.set("cmi.completion_status", "completed");
      if (passed || S.best !== "passed") S.set("cmi.success_status", passed ? "passed" : "failed");
    } else if (S.ver === "1.2") {
      S.set("cmi.core.score.min", 0);
      S.set("cmi.core.score.max", 100);
      S.set("cmi.core.score.raw", percent);
      if (passed || S.best !== "passed") S.set("cmi.core.lesson_status", passed ? "passed" : "failed");
    }
    if (passed) S.best = "passed";
    else if (!S.best) S.best = "failed";
    S.commit();
    return passed;
  };

  S.finish = function () {
    if (S.finished || S.standalone || !S.api || !S.ready) return;
    S.finished = true;
    var done = S.best === "passed" || S.best === "completed";
    if (S.ver === "2004") {
      S.set("cmi.session_time", sessionTime());
      S.set("cmi.exit", done ? "normal" : "suspend");
    } else {
      S.set("cmi.core.session_time", sessionTime());
      S.set("cmi.core.exit", done ? "" : "suspend");
    }
    S.commit();
    call("LMSFinish", "Terminate", "");
  };

  w.addEventListener("pagehide", S.finish);
  w.addEventListener("beforeunload", S.finish);
  w.addEventListener("unload", S.finish);
  w.Scorm = S;
})(window);
