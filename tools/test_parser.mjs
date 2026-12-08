// Тести розбору питань, вставлених із Word. Запуск: node tools/test_parser.mjs
import { parseQuestions } from "../scormgen/web/parser.js";
let fails = 0;
const check = (name, text, want) => {
  const got = parseQuestions(text).questions.map((q) => [q.text, q.options, q.correct, q.type]);
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(ok ? "OK  " : "FAIL", name, ok ? "" : "\n     отримано: " + JSON.stringify(got));
};
check(
  "номер «1.», варіанти «а)», зірочка",
  "1. Яка дія?\nа) Підійти\nб) Зупинити *\n\n2. Що правильне?\nа) Охорона *\nб) Огляд\nв) Відстань *",
  [
    ["Яка дія?", ["Підійти", "Зупинити"], [1], "single"],
    ["Що правильне?", ["Охорона", "Огляд", "Відстань"], [0, 2], "multiple"],
  ],
);
check("номер «1)»", "1) Питання?\nа) так *\nб) ні", [["Питання?", ["так", "ні"], [0], "single"]]);
check("без порожніх рядків", "1. Q1?\nа) x\nб) y *\n2. Q2?\nа) p *\nб) q", [
  ["Q1?", ["x", "y"], [1], "single"],
  ["Q2?", ["p", "q"], [0], "single"],
]);
check("рядок «Відповідь: б»", "1. Питання?\nа) один\nб) два\nВідповідь: б", [["Питання?", ["один", "два"], [1], "single"]]);
check("тире й «+»", "Питання?\n- перший\n+ другий", [["Питання?", ["перший", "другий"], [1], "single"]]);
check("переноси рядків Windows", "1. Q?\r\nа) x *\r\nб) y", [["Q?", ["x", "y"], [0], "single"]]);
check("питання без варіантів пропускається", "1. Без варіантів\n\n2. Нормальне?\nа) a *\nб) b", [
  ["Нормальне?", ["a", "b"], [0], "single"],
]);
console.log(fails ? `\nНЕВДАЧ: ${fails}` : "\nУсі тести розбору пройдено");
process.exit(fails ? 1 : 0);
