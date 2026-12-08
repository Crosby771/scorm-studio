// Наскрізна перевірка в браузері Chromium (лише для розробника; потрібні puppeteer-core і @sparticuz/chromium).
// Сервер має бути запущено: py run.py   Запуск: node tools/e2e.mjs [адреса]
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execSync } from "node:child_process";
const BASE = process.argv[2] || "http://127.0.0.1:8000",
  EX = path.resolve("examples"),
  OUT = "/tmp/e2e";
fs.mkdirSync(OUT, { recursive: true });
const C = chromium.default || chromium;
const b = await puppeteer.launch({
  executablePath: await C.executablePath(),
  args: [...C.args, "--no-sandbox"],
  headless: "shell",
});
const pg = await b.newPage();
await pg.setViewport({ width: 1440, height: 900 });
pg.on("dialog", (d) => d.accept());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  errors = [],
  fails = [];
pg.on("pageerror", (e) => errors.push(String(e)));
const ok = (c, m) => {
  if (!c) throw new Error(m);
};
const step = async (name, fn) => {
  try {
    await fn();
    console.log("OK  ", name);
  } catch (e) {
    fails.push(name);
    console.log("FAIL", name, "—", e.message);
  }
};
const ready = () =>
  pg.waitForFunction(
    () => {
      const f = document.querySelector(".qframe");
      return f && f.dataset.busy === "0" && f.contentWindow.__player && document.querySelector(".qoverlay").hidden;
    },
    { timeout: 60000 },
  );
const frame = () => pg.frames().find((f) => f.url().includes("/preview/"));
const attr = async (a) => {
  await ready();
  return frame().evaluate((x) => document.documentElement.dataset[x], a);
};
const chip = async (group, text) => {
  const el = (
    await pg.evaluateHandle(
      (g, t) => {
        for (const l of document.querySelectorAll("label.f"))
          if (l.querySelector("span")?.textContent.trim() === g)
            for (const c of l.querySelectorAll(".chip-btn,.preset")) if (c.textContent.trim().startsWith(t)) return c;
      },
      group,
      text,
    )
  ).asElement();
  ok(el, group + "/" + text);
  await el.click();
  await sleep(200);
};

await step("стартова сторінка й приклад", async () => {
  await pg.goto(BASE);
  await pg.waitForSelector("#quick-sample");
  await pg.click("#quick-sample");
  await pg.waitForSelector(".qgrid");
  await ready();
  ok((await pg.$$(".qstep")).length === 2, "у прикладі 2 кроки");
});
await step("завантаження PDF і відео", async () => {
  await pg.goto(BASE + "/#/");
  await sleep(300);
  await (await pg.$("#quick-file")).uploadFile(`${EX}/lesson.pdf`, `${EX}/video.mp4`);
  await pg.waitForSelector(".qgrid", { timeout: 60000 });
  await ready();
});
await step("тест: питання вручну", async () => {
  await pg.click("#test-toggle");
  await pg.waitForSelector(".tq");
  await (await pg.$(".tq-text")).type("Яка першочергова дія?");
  const o = await pg.$$(".tq .tq-opt");
  await o[0].type("Підійти");
  await o[1].type("Зупинити рух і доповісти");
  await o[2].type("Продовжити");
  await (await pg.$$(".tq .opt input[type=radio]"))[1].click();
  await sleep(400);
});
await step("тест: вставка з Word", async () => {
  await pg.click("#tq-paste");
  await pg.waitForSelector("#tq-paste-text");
  await pg.$eval("#tq-paste-text", (e) => {
    e.value = "2. Що правильне?\nа) Охорона *\nб) Огляд\nв) Відстань *";
  });
  await pg.click("#tq-paste-ok");
  await sleep(400);
  ok((await pg.$$(".tq")).length === 2, "має бути 2 питання");
  await chip("Правильних відповідей для зарахування", "70");
  await chip("Кількість спроб", "2");
});
await step("дизайн застосовується миттєво", async () => {
  await sleep(1500);
  await chip("Тема", "Оливкова");
  ok((await attr("theme")) === "olive", "тема");
  await chip("Форма кнопок", "Капсула");
  ok((await attr("radius")) === "pill", "форма");
  await chip("Меню кроків", "Бічне меню");
  ok((await attr("layout")) === "sidebar", "макет");
});
await step("режим «Як у слухача» блокує кроки", async () => {
  await (await pg.$$(".chip-btn[data-m]"))[1].click();
  await sleep(1500);
  ok((await frame().$$(".sg-nav-item.lock")).length >= 1, "немає блокування");
  await (await pg.$$(".chip-btn[data-m]"))[0].click();
});
let zipUrl = "";
await step("формування пакета", async () => {
  await pg.click("#quick-build");
  await pg.waitForSelector("#quick-result .res", { timeout: 120000 });
  ok(await pg.$("#quick-result .b-ok"), "пакет не готовий");
  zipUrl = BASE + (await pg.$eval("#quick-result a.btn", (e) => e.getAttribute("href")));
  await pg.screenshot({ path: OUT + "/editor.png" });
});
await step("слухач: невдача → повтор → зараховано", async () => {
  fs.writeFileSync(OUT + "/p.zip", Buffer.from(await (await fetch(zipUrl)).arrayBuffer()));
  execSync(`rm -rf ${OUT}/x && mkdir ${OUT}/x && cd ${OUT}/x && unzip -q ../p.zip`);
  const srv = http
    .createServer((q, r) => {
      const f = path.join(OUT, "x", decodeURIComponent(q.url.split("?")[0]));
      if (!fs.existsSync(f)) {
        r.writeHead(404);
        return r.end();
      }
      r.writeHead(200, {
        "Content-Type":
          { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".mp4": "video/mp4", ".jpg": "image/jpeg" }[
            path.extname(f)
          ] || "application/octet-stream",
      });
      fs.createReadStream(f).pipe(r);
    })
    .listen(8891);
  const lp = await b.newPage();
  await lp.evaluateOnNewDocument(() => {
    const d = {};
    window.__cmi = d;
    window.API = {
      LMSInitialize: () => "true",
      LMSFinish: () => "true",
      LMSCommit: () => "true",
      LMSGetLastError: () => "0",
      LMSGetErrorString: () => "",
      LMSGetDiagnostic: () => "",
      LMSGetValue: (k) => d[k] || "",
      LMSSetValue: (k, v) => {
        d[k] = String(v);
        return "true";
      },
    };
  });
  await lp.goto("http://127.0.0.1:8891/player/index.html");
  await lp.waitForSelector(".sg-header");
  for (let i = 0; i < 2; i++) {
    const t = await lp.$eval(".sg-chip", (e) => e.textContent);
    if (t === "Відео")
      await lp.evaluate(() => {
        const v = document.querySelector("video");
        let t = 0;
        Object.defineProperty(v, "duration", { value: 8 });
        Object.defineProperty(v, "currentTime", { get: () => t, set: (x) => (t = x) });
        for (let x = 0; x <= 8; x++) {
          t = x;
          v.dispatchEvent(new Event("timeupdate"));
        }
      });
    else await lp.click("#mark-done");
    await sleep(200);
    await lp.click("#next");
    await sleep(300);
  }
  const answer = (right) =>
    lp.evaluate((right) => {
      const q = __COURSE.steps.find((s) => s.type === "quiz").questions;
      document.querySelectorAll(".sg-q").forEach((c, i) => {
        const want = right ? q[i].correct : [q[i].options.findIndex((_, k) => !q[i].correct.includes(k))];
        want.forEach((o) => {
          c.querySelector(`label[data-o="${o}"] input`).checked = true;
        });
      });
      document.getElementById("submit").click();
    }, right);
  await answer(false);
  await sleep(200);
  ok(/не складено/.test(await lp.$eval(".sg-status", (e) => e.innerText)), "мало бути «не складено»");
  await lp.click("#retry");
  await answer(true);
  await sleep(200);
  ok(/Тест складено/.test(await lp.$eval(".sg-status", (e) => e.innerText)), "мало бути «складено»");
  await lp.click("#next");
  await sleep(300);
  const cmi = await lp.evaluate(() => window.__cmi);
  ok(
    cmi["cmi.core.lesson_status"] === "passed" && cmi["cmi.core.score.raw"] === "100",
    "LMS: " + cmi["cmi.core.lesson_status"] + "/" + cmi["cmi.core.score.raw"],
  );
  await lp.screenshot({ path: OUT + "/learner.png" });
  srv.close();
});
await step("без помилок сторінки", async () => ok(!errors.length, errors.join(" | ")));
console.log(fails.length ? `\nПРОВАЛИ: ${fails.length}` : "\nУСІ ПЕРЕВІРКИ ПРОЙДЕНО");
await b.close();
process.exit(fails.length ? 1 : 0);
