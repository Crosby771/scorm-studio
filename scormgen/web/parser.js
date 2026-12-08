/* Розбір питань, вставлених із Word або звичайного тексту.
   Питання — з номером («1.» чи «1)»), варіанти — «а)», «б)» або «-»; правильний — зірочка «*» в кінці, «+» на початку або рядок «Відповідь: б». */
const LETTERS = ["а", "б", "в", "г", "ґ", "д", "е", "є", "ж", "з"],
  LATIN = ["a", "b", "c", "d", "e", "f", "g", "h"];
const OPT = /^\s*(\+?)\s*(?:([A-Za-zА-Яа-яІіЇїЄєҐґ])[).]|(\d{1,2})\)|[-–—•●▪])\s*(.*)$/;
const ANS = /^\s*(?:правильн\p{L}*\s+відповідь|відповідь|answer)\s*[:\-–—]\s*(.+)$/iu;
const stripNum = (t) => t.replace(/^\s*\d{1,3}\s*[.)]\s*/, "").trim();
function takeMarks(t, plus) {
  let ok = !!plus;
  t = t.trim();
  if (/^\+\s*/.test(t)) {
    ok = true;
    t = t.replace(/^\+\s*/, "");
  }
  if (/[*✓✔]\s*$/.test(t)) {
    ok = true;
    t = t.replace(/\s*[*✓✔]\s*$/, "");
  }
  return [t.trim(), ok];
}
function makeQ(text) {
  return {
    type: "single",
    text: text.trim(),
    options: [],
    correct: [],
    markers: [],
    points: 1,
    explanation: "",
    image: "",
    image_alt: "",
  };
}
function addOpt(q, line) {
  const m = OPT.exec(line);
  let text = m ? m[4] : line,
    marker = m ? (m[2] || m[3] || "").toLowerCase() : "",
    plus = m ? m[1] === "+" : false;
  [text, plus] = takeMarks(text, plus);
  if (!text) return;
  q.options.push(text);
  q.markers.push(marker);
  if (plus) q.correct.push(q.options.length - 1);
}
function applyAnswer(q, ans) {
  ans
    .toLowerCase()
    .split(/[\s,;и]+|(?<=\p{L})(?=\p{L})/u)
    .filter(Boolean)
    .forEach((tok) => {
      let idx = q.markers.indexOf(tok);
      if (idx < 0)
        idx = LETTERS.includes(tok)
          ? LETTERS.indexOf(tok)
          : LATIN.includes(tok)
            ? LATIN.indexOf(tok)
            : /^\d{1,2}$/.test(tok)
              ? +tok - 1
              : -1;
      if (idx >= 0 && idx < q.options.length && !q.correct.includes(idx)) q.correct.push(idx);
    });
}
// Повертає { questions, skipped, noCorrect }: розпізнані питання, кількість пропущених (менше 2 варіантів)
// і кількість питань без позначеної правильної відповіді.
// Два режими: якщо питання розділено порожніми рядками — кожен блок = питання; інакше — розбір рядок за рядком.
export function parseQuestions(text) {
  const raw = text.replace(/\r/g, "").replace(/\u00a0/g, " ");
  const lines = raw.split("\n");
  let blocks = raw
    .split(/\n\s*\n/)
    .map((b) =>
      b
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    )
    .filter((b) => b.length);
  const qs = [];
  let skipped = 0;
  const finish = (q) => {
    if (!q) return;
    if (q.options.length >= 2) {
      q.correct = [...new Set(q.correct)].sort((x, y) => x - y);
      q.type = q.correct.length > 1 ? "multiple" : "single";
      delete q.markers;
      qs.push(q);
    } else skipped++;
  };
  // блоки: склеюємо «питання» і «варіанти», розділені порожнім рядком
  const merged = [];
  for (const b of blocks) {
    const prev = merged[merged.length - 1];
    if (prev && prev.length === 1 && !OPT.test(prev[0]) && OPT.test(b[0])) prev.push(...b);
    else merged.push(b.slice());
  }
  if (merged.length >= 2 && merged.some((b) => b.length >= 2)) {
    for (const b of merged) {
      const q = makeQ(stripNum(b[0]));
      const ansLines = [];
      for (const l of b.slice(1)) {
        const a = ANS.exec(l);
        if (a) ansLines.push(a[1]);
        else addOpt(q, l);
      }
      ansLines.forEach((a) => applyAnswer(q, a));
      finish(q);
    }
  } else {
    // один суцільний блок: розпізнаємо за маркерами
    let cur = null;
    for (const l0 of lines) {
      const l = l0.trim();
      if (!l) continue;
      const a = ANS.exec(l);
      if (a && cur) {
        applyAnswer(cur, a[1]);
        continue;
      }
      const numbered = /^\s*\d{1,3}\.\s+\S/.test(l);
      if (!numbered && OPT.test(l) && cur) addOpt(cur, l);
      else if (numbered || (/\?\s*$/.test(l) && (!cur || cur.options.length))) {
        finish(cur);
        cur = makeQ(stripNum(l));
      } else if (cur && !cur.options.length) cur.text += " " + l;
      else if (cur) addOpt(cur, l);
      else cur = makeQ(l);
    }
    finish(cur);
  }
  return { questions: qs, skipped, noCorrect: qs.filter((q) => !q.correct.length).length };
}
