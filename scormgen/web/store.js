/* Стан відкритого заняття та надійне автозбереження:
   зміни, внесені під час відправлення попереднього збереження, не губляться; запити йдуть по черзі. */
import { api, toast } from "./ui.js";

export const S = { id: null, lesson: null, files: [], problems: [], save: "saved" };
export const hooks = { status() {}, problems() {} };
let version = 0,
  savedVersion = 0,
  inflight = null,
  timer = null;

export function touch() {
  // викликається після кожної зміни заняття
  version++;
  S.save = "dirty";
  hooks.status();
  clearTimeout(timer);
  timer = setTimeout(() => flush().catch(() => {}), 500);
}

export async function flush() {
  // чекає, доки ВСІ зміни буде збережено на сервері
  clearTimeout(timer);
  while (savedVersion < version) {
    if (inflight) {
      try {
        await inflight;
      } catch (e) {
        return;
      }
      continue;
    }
    const sent = version;
    S.save = "saving";
    hooks.status();
    inflight = api
      .put(`/api/lessons/${S.id}`, S.lesson)
      .then((r) => {
        S.problems = r.problems;
        savedVersion = Math.max(savedVersion, sent);
      })
      .finally(() => {
        inflight = null;
      });
    try {
      await inflight;
    } catch (e) {
      S.save = "error";
      hooks.status();
      toast("Не вдалося зберегти: " + e.message, true);
      return;
    }
  }
  S.save = "saved";
  hooks.status();
  hooks.problems();
}

export async function loadLesson(id) {
  const r = await api.get(`/api/lessons/${id}`);
  version = savedVersion = 0;
  inflight = null;
  clearTimeout(timer);
  Object.assign(S, { id, lesson: r.lesson, files: r.files, problems: r.problems, save: "saved" });
}

export async function uploadLogo(files) {
  // повертає ім'я завантаженого файла
  const fd = new FormData();
  [...files].forEach((f) => fd.append("files", f));
  const r = await api.post(`/api/lessons/${S.id}/logo`, fd);
  S.files = r.files;
  return r.name;
}

/* Додає файли до заняття. Об'єкт S.lesson оновлюється НА МІСЦІ, щоб обробники редактора не втратили зв'язок зі станом. */
export async function addFiles(files, onProgress) {
  await flush();
  const fd = new FormData();
  [...files].forEach((f) => fd.append("files", f));
  const r = await api.upload(`/api/lessons/${S.id}/files`, fd, onProgress);
  const L = S.lesson;
  Object.keys(L).forEach((k) => delete L[k]);
  Object.assign(L, r.lesson);
  S.files = r.files;
  S.problems = r.problems;
  savedVersion = version;
  S.save = "saved";
  hooks.status();
  hooks.problems();
  return r;
}
