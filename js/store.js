// Kullanıcının kendi verileri (yalnızca bu cihazda): istatistikler, yanlışlar, işaretler, test geçmişi,
// işaretli özelgeler, tercihler, etkinleştirme bilgisi ve sahip panelinde verilen kodlar. Kitap içeriği burada SAKLANMAZ;
// sorular yalnızca kalıcı kimlikleriyle tutulur. Android'deki data/UserData.kt'nin karşılığı.

import { ALPHABET, CODE_VERSION } from "./activation-core.js";
import { checkSavedRun } from "./master-route.js";

const P = "vr.";

function load(name, fallback) {
  // Kaydedilemeyen (bekleyen) bir alan varsa oturumdaki en güncel değer odur; eski diskteki değil o okunur.
  if (pending.has(name)) return pending.get(name);
  try {
    const v = localStorage.getItem(P + name);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

// Kayıt durumu: depolama dolu ya da kapalıysa (ör. Safari gizli sekme) kullanıcı uyarılır; sessizce veri kaybedilmez.
// Kaydedilemeyen her alan (ve son değeri) ayrı tutulur: başka bir alanın başarıyla kaydedilmesi uyarıyı KAPATMAZ;
// uyarı ancak kaydedilemeyen alanların hepsi yeniden yazılınca kalkar.
let saveFailed = false;
const saveListeners = new Set();
const pending = new Map();

/** Kayıt durumu değişince çağrılır: fn(failed: boolean). */
export function onSaveStatus(fn) { saveListeners.add(fn); }
export function saveStatus() { return { failed: saveFailed, keys: [...pending.keys()] }; }

function setFailed(failed) {
  if (saveFailed === failed) return;
  saveFailed = failed;
  saveListeners.forEach((fn) => { try { fn(saveFailed); } catch {} });
}

function write(name, value) {
  try {
    localStorage.setItem(P + name, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function save(name, value) {
  const ok = write(name, value);
  if (ok) pending.delete(name);
  else pending.set(name, value); // Depolama dolu ya da kapalı: oturumda sürülür, son değer yeniden denenmek üzere tutulur.
  // Bekleyen başka alanlar varsa onlar da yeniden denenir (yer açılmış olabilir).
  if (ok && pending.size) for (const [k, v] of [...pending]) if (write(k, v)) pending.delete(k);
  setFailed(pending.size > 0);
  return ok;
}

/** Kaydedilemeyen alanları yeniden yazmayı dener; hepsi yazılırsa true. */
export function retrySave() {
  for (const [k, v] of [...pending]) if (write(k, v)) pending.delete(k);
  setFailed(pending.size > 0);
  return pending.size === 0;
}

// Bir alanı kalıcı olarak siler: hem diskten hem bekleyen yazma kuyruğundan. Bekleyen kuyruktan silinmezse,
// sonradan başka bir yazma başarılı olunca bu silinen değer yeniden diske yazılır (ör. temizlenen yarım test geri gelir).
function remove(name) {
  pending.delete(name);
  try { localStorage.removeItem(P + name); } catch {}
  setFailed(pending.size > 0);
}

// ---------------------------------------------------------------- IndexedDB (anahtar ve cihaz kodu)

let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open("vergirotasi", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      // 6.6: açılış hatası önbellekte kalmasın; sonraki çağrı yeniden denesin (sayfa yenilenmeden).
      req.onerror = () => { dbPromise = null; reject(req.error); };
      req.onblocked = () => { dbPromise = null; reject(new Error("Uygulama başka bir sekmede açık; o sekmeyi kapatıp yeniden deneyin.")); };
    });
  }
  return dbPromise;
}

async function idbGet(key) {
  try {
    const d = await db();
    return await new Promise((resolve, reject) => {
      const r = d.transaction("kv").objectStore("kv").get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } catch {
    return undefined;
  }
}

async function idbSet(key, value) {
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction("kv", "readwrite");
    if (value === undefined) tx.objectStore("kv").delete(key);
    else tx.objectStore("kv").put(value, key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------- cihaz kodu ve etkinleştirme

/**
 * Bu cihaza özel kalıcı cihaz kodu (ör. QGDV-TSMR). Web'de donanım kimliği olmadığından ilk açılışta
 * rastgele üretilir ve iki ayrı depoda (localStorage + IndexedDB) saklanır. Tarayıcı verileri silinirse
 * ya da uygulama ana ekrandan kaldırılıp yeniden eklenirse değişir (Android'deki fabrika ayarları gibi).
 */
export async function deviceCode() {
  let code = load("device", null);
  const fromIdb = await idbGet("device");
  if (!code && typeof fromIdb === "string") code = fromIdb;
  if (!code) {
    const r = crypto.getRandomValues(new Uint8Array(8));
    code = [...r].map((b) => ALPHABET[b & 31]).join("");
    code = code.slice(0, 4) + "-" + code.slice(4);
  }
  if (load("device", null) !== code) save("device", code);
  if (fromIdb !== code) idbSet("device", code).catch(() => {});
  return code;
}

/** { surname, phone, gen } ve çözme anahtarı (dışa aktarılamaz CryptoKey). Onay kodunun kendisi saklanmaz. */
export async function activation() {
  const info = load("activation", null);
  if (info && info.gen !== CODE_VERSION) {
    // Eski kod kuşağıyla (VR6 ve öncesi) etkinleştirilmiş kayıt: 6.x için imzalı (VR7) onay kodu gerekir. 6.3 bağımsız
    // bir uygulamadır (kendi adresi / kendi kurulumu), bu yüzden böyle bir kayıt olağan kullanımda bulunmaz; bulunursa
    // etkinleştirme ekranı açılır ve 6.x etkinleştirilince üzerine yazılır (saveActivation).
    return null;
  }
  const key = await idbGet("bookKey");
  if (!info || !key) return null;
  return { ...info, key };
}

/**
 * Eski kod kuşağıyla (5.x ya da 03.12.2026 ara sürümü) etkinleştirilmiş kayıt varsa { surname, phone, code }; değilse
 * null. Etkinleştirme ekranı bilgileri hazır getirir ve neden yeniden kod istendiğini açıklar.
 */
export function renewalInfo() {
  const info = load("activation", null);
  return info && info.gen !== CODE_VERSION
    ? { surname: String(info.surname || ""), phone: String(info.phone || ""), code: typeof info.code === "string" ? info.code : "" }
    : null;
}

/**
 * Etkinleştirmeyi kalıcı kılar. keyBytes: onay kodu doğrulanınca elde edilen 32 baytlık içerik anahtarı
 * (activation-core.js verifyCode); içe alındıktan sonra sıfırlanır. Onay kodu saklanmaz: anahtar zaten IndexedDB'dedir.
 */
export async function saveActivation(info, keyBytes) {
  if (!(keyBytes instanceof Uint8Array) || keyBytes.length !== 32) throw new Error("İçerik anahtarı 32 bayt olmalı");
  // Anahtar "dışa aktarılamaz" olarak içe alınır: kayıtlı hâlinden ham baytları JavaScript ile okunamaz.
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  keyBytes.fill(0);
  // Anahtar ve etkinleştirme bilgisi birlikte kalıcı olmalıdır: biri yazılamazsa (depolama dolu, gizli sekme) öteki de
  // geri alınır ve hata bildirilir; yoksa "Etkinleştirildi" denip sonraki açılışta yeniden kod istenirdi.
  const storageError = () => Object.assign(
    new Error("Etkinleştirme bu cihaza kaydedilemedi (cihaz depolaması dolu ya da gizli sekme)."), { code: "STORAGE" });
  try {
    await idbSet("bookKey", key);
  } catch {
    throw storageError();
  }
  if (!save("activation", { surname: info.surname, phone: info.phone, gen: CODE_VERSION })) {
    remove("activation"); // bekleyen kuyruktan da sil: sonradan kendiliğinden yazılıp anahtarsız etkinleştirme kalmasın
    await idbSet("bookKey", undefined).catch(() => {});
    throw storageError();
  }
  return key;
}

export async function clearActivation() {
  remove("activation"); // bekleyen yazma kuyruğundan da sil; yoksa sonraki kayıt eski etkinleştirmeyi geri yazabilir
  await idbSet("bookKey", undefined).catch(() => {});
}

/** Bu ekrandan gönderilen son etkinleştirme talebi { surname, phone, device } (kod reddedilince ipucu için). */
export function lastRequest() { return load("lastRequest", null); }
export function saveLastRequest(r) { save("lastRequest", r); }

export function draft() { return load("draft", { surname: "", phone: "" }); }
export function saveDraft(surname, phone) { save("draft", { surname, phone }); }

// ---------------------------------------------------------------- tercihler

export const TEXT_SCALES = [0.9, 1, 1.15, 1.3];
export const TEXT_SIZE_NAMES = ["Küçük", "Normal", "Büyük", "Çok büyük"];
export const TEXT_PCT_MIN = 85;
export const TEXT_PCT_MAX = 150;

export const prefs = {
  get textScaleIndex() { return Math.min(Math.max(load("textScale", 1), 0), 3); },
  set textScaleIndex(v) { save("textScale", v); },
  /** 6.1: uygulama içi yazı boyutu yüzdesi (85–150, 5'er adım). Yoksa eski dört kademeli seçimden türetilir. */
  get textPct() {
    const v = load("textPct", null);
    if (typeof v === "number") return Math.min(Math.max(Math.round(v / 5) * 5, TEXT_PCT_MIN), TEXT_PCT_MAX);
    return Math.round(TEXT_SCALES[this.textScaleIndex] * 100);
  },
  set textPct(v) { save("textPct", v); },
  get sectionName() { return load("section", null); },
  set sectionName(v) { save("section", v); },
  get examSeconds() { return load("examSeconds", 60); },
  set examSeconds(v) { save("examSeconds", v); },
  get installDismissed() { return load("installDismissed", false); },
  set installDismissed(v) { save("installDismissed", v); },
  /** Çalışılacak Konular: 24 ana başlıktan seçilen bölüm { index, title } ya da null (tüm konular). */
  get study() { return load("study", null); },
  set study(v) { save("study", v); },
  /** Tema: 0 = cihazın ayarı, 1 = açık, 2 = koyu. */
  get theme() { return Math.min(Math.max(load("theme", 0), 0), 2); },
  set theme(v) { save("theme", v); },
  /** İlk kurulum turu gösterildi mi? */
  get tourDone() { return load("tourDone", false); },
  set tourDone(v) { save("tourDone", v); },
  /** Bilgisayar düzeninde sol menü gizli mi? */
  get navHidden() { return load("navHidden", false); },
  set navHidden(v) { save("navHidden", v); },
};

export const THEME_NAMES = ["Cihazın ayarı", "Açık", "Koyu"];
export const THEME_DESCS = ["Telefon karanlık moddaysa koyu, değilse açık", "Her zaman açık renkli görünüm", "Her zaman koyu renkli görünüm"];

// ---------------------------------------------------------------- cevaplar, işaretler, testler

// qstats: { [qid]: [bölüm adı, doğru, yanlış, son cevap doğru mu (1/0), zaman] }
let qstats = load("qstats", {});
let bookmarks = new Set(load("bookmarks", []));
let tests = load("tests", []);

/**
 * İki istatistik kümesini birleştirir: sayaçların büyüğü alınır, son cevabın durumu daha yeni kayıttan gelir
 * (yedek yükleme ve aynı anda açık iki sekme için aynı kural).
 */
function mergeQstats(a, b) {
  if (!b || typeof b !== "object") return a;
  const out = { ...a };
  for (const id in b) {
    const y = b[id];
    if (!Array.isArray(y) || y.length < 5) continue;
    const x = out[id];
    if (!x) { out[id] = y.slice(); continue; }
    const newer = y[4] > x[4];
    out[id] = [newer ? y[0] : x[0], Math.max(x[1], y[1]), Math.max(x[2], y[2]), newer ? y[3] : x[3], Math.max(x[4], y[4])];
  }
  return out;
}

/** Yanlış cevaplanan soru "Yanlışlarım"a girer, daha sonra doğru cevaplanınca çıkar. */
export function recordAnswer(q, sectionName, correct) {
  // Aynı depoyu kullanan başka bir sekmenin/pencerenin eklediği cevaplar silinmesin.
  qstats = mergeQstats(qstats, load("qstats", null));
  const s = qstats[q.id] || [sectionName, 0, 0, 0, 0];
  s[0] = sectionName;
  if (correct) s[1]++; else s[2]++;
  s[3] = correct ? 1 : 0;
  s[4] = Date.now();
  qstats[q.id] = s;
  save("qstats", qstats);
}

/** Soru daha önce (herhangi bir modda) cevaplandı mı? Tek Soru önce hiç çözülmemiş soruları getirir. */
export function isAnswered(id) { return id in qstats; }

/** Tek Soru'da ekranda kalan (henüz cevaplanmamış) soru, konu adına göre: { [konu ya da "*"]: qid }. */
export function singleResume(key) { return load("singleResume", {})[key] ?? null; }
export function saveSingleResume(key, qid) {
  const m = load("singleResume", {});
  if (qid == null) delete m[key]; else m[key] = qid;
  save("singleResume", m);
}

export function wrongIds() {
  const set = new Set();
  for (const id in qstats) if (qstats[id][3] === 0) set.add(id);
  return set;
}

export function bookmarkIds() { return new Set(bookmarks); }
export function isBookmarked(id) { return bookmarks.has(id); }

export function toggleBookmark(id) {
  if (bookmarks.has(id)) bookmarks.delete(id); else bookmarks.add(id);
  save("bookmarks", [...bookmarks]);
  return bookmarks.has(id);
}

// 6.6: Test geçmişinde en çok HISTORY_MAX sonuç saklanır (Android UserData.HISTORY_MAX ile aynı); sınır aşılınca EN ESKİ
// sonuçlar düşer. Yedek dosyası daha uzun bir geçmiş taşıyabilir (BACKUP_TESTS_MAX); yüklenirken en yeni HISTORY_MAX alınır
// ve alınmayan sayısı kullanıcıya söylenir.
export const HISTORY_MAX = 5000;
const BACKUP_TESTS_MAX = 50000;

/** t: { ts, kind, section, total, correct, wrong, empty, durationMs, timed } */
export function recordTest(t) {
  // Başka sekmenin eklediği testler silinmesin.
  const stored = load("tests", null);
  if (Array.isArray(stored)) for (const x of stored) if (x && !tests.some((y) => y.ts === x.ts && y.kind === x.kind)) tests.push(x);
  tests.sort((a, b) => b.ts - a.ts);
  tests.unshift(t);
  if (tests.length > HISTORY_MAX) tests.length = HISTORY_MAX;
  save("tests", tests);
}

export function recentTests(limit) { return tests.slice(0, limit); }

/** Verilen bölüm adlarının (ör. deneme sınavı adları) her biri için en son test. */
export function latestTestBySection(names) {
  const map = new Map();
  for (const t of tests) if (names.includes(t.section) && !map.has(t.section)) map.set(t.section, t);
  return map;
}

export function overall() {
  let solved = 0, correct = 0, wrong = 0;
  for (const id in qstats) {
    solved++;
    correct += qstats[id][1];
    wrong += qstats[id][2];
  }
  const done = tests.filter((t) => t.total > 0);
  const avg = done.length ? Math.round(done.reduce((a, t) => a + (t.correct * 100) / t.total, 0) / done.length) : 0;
  return { solvedQuestions: solved, totalAnswers: correct + wrong, correctAnswers: correct, testCount: tests.length, testAvgPercent: avg };
}

/** Konu adına göre: çözülen farklı soru, toplam doğru ve yanlış cevap. */
export function sectionStats() {
  const map = new Map();
  for (const id in qstats) {
    const [name, c, w] = qstats[id];
    const s = map.get(name) || { solved: 0, correct: 0, wrong: 0 };
    s.solved++;
    s.correct += c;
    s.wrong += w;
    map.set(name, s);
  }
  return map;
}

// Sıfırlama sürümü: başka sekme eski sayaçları "storage" olayıyla birleştirip geri yazmasın diye.
// Sürüm artınca diğer sekme eski veriyi BİRLEŞTİRMEK yerine geçersiz kılar (bkz. applyExternal "statsGen").
let statsGen = Number(load("statsGen", 0)) || 0;

/** İstatistikleri, yanlışlar listesini, test geçmişini ve oyun rekorlarını (Soru Oyunu, Üstadın Vergi Rotası) siler; işaretler korunur. */
export function resetStats() {
  statsGen += 1;
  save("statsGen", statsGen); // önce yazılır: diğer sekme boş değerler gelmeden önce yerel veriyi temizler
  qstats = {};
  tests = [];
  save("qstats", qstats);
  save("tests", tests);
  masterRec = normMasterRec(null);
  save("masterRoute", masterRec);
  saveMasterRouteRun(null);
  GAME_MODES.forEach((m) => remove("gameBest-" + m));
}

// ---------------------------------------------------------------- okuma: Hızlı Tekrar ve özelgeler

// İşaretli özelgeler: { [id]: kanun anahtarı }. Özelge metni saklanmaz.
let ozelgeMarks = load("ozelgeMarks", {});

export function ozelgeMarkIds(law) {
  const set = new Set();
  for (const id in ozelgeMarks) if (ozelgeMarks[id] === law) set.add(id);
  return set;
}

export function ozelgeMarkCounts() {
  const map = new Map();
  for (const id in ozelgeMarks) map.set(ozelgeMarks[id], (map.get(ozelgeMarks[id]) || 0) + 1);
  return map;
}

export function isOzelgeMarked(id) { return id in ozelgeMarks; }

// Kaydettiklerim listesinde gösterilen başlık ve kayıt zamanı: { [id]: [başlık, zaman] }.
let ozelgeInfo = load("ozelgeInfo", {});

export function toggleOzelgeMark(id, law, title = "") {
  if (id in ozelgeMarks) {
    delete ozelgeMarks[id];
    delete ozelgeInfo[id];
  } else {
    ozelgeMarks[id] = law;
    ozelgeInfo[id] = [title, Date.now()];
  }
  save("ozelgeMarks", ozelgeMarks);
  save("ozelgeInfo", ozelgeInfo);
  return id in ozelgeMarks;
}

/** Kaydedilen özelge ve tebliğler, yeniden eskiye: [{ id, law, title, ts }] (tebliğ anahtarları "teblig-" ile başlar). */
export function savedOzelgeler() {
  return Object.keys(ozelgeMarks).map((id) => ({ id, law: ozelgeMarks[id], title: ozelgeInfo[id]?.[0] || "", ts: ozelgeInfo[id]?.[1] || 0 }))
    .sort((a, b) => b.ts - a.ts);
}

// ---------------------------------------------------------------- kaydedilen konular (Konu Anlatımı / Hızlı Tekrar)

// [{ kind, chapter, topic, ts }] (adlarıyla; kitap güncellense de bulunur)
let topicMarks = load("topicMarks", []);

/**
 * Konu / bölüm adları aynı mı? Kitap güncellemelerindeki küçük yazım farkları yok sayılır: büyük-küçük harf, boşluk
 * ve noktalama, kesme işaretinin türü (' ’), "CBK" ↔ "Cumhurbaşkanı Kararı". Android'deki ReadingRepository.sameTitle ile aynı.
 */
export function titleKey(s) {
  return String(s || "").toLocaleLowerCase("tr-TR")
    .replaceAll("cumhurbaşkanlığı kararnamesi", "cbk").replaceAll("cumhurbaşkanı kararı", "cbk")
    .replace(/[^\p{L}\p{N}]/gu, "");
}
export function sameTitle(a, b) { return a === b || titleKey(a) === titleKey(b); }

const sameTopic = (m, kind, chapter, topic) => m.kind === kind && sameTitle(m.chapter, chapter) && sameTitle(m.topic, topic);

/** Kayıtlı konuların adlarını kitaptaki güncel adlara taşır (yalnızca küçük yazım farkı olanlar). */
export function migrateTopicMarks(kind, book) {
  let changed = false;
  const next = topicMarks.map((m) => {
    if (m.kind !== kind) return m;
    const ch = book.chapters.find((c) => sameTitle(c.title, m.chapter));
    const t = ch?.topics.find((x) => sameTitle(x.title, m.topic));
    if (!t || (ch.title === m.chapter && t.title === m.topic)) return m;
    changed = true;
    return { ...m, chapter: ch.title, topic: t.title };
  });
  if (changed) {
    // Eski ve yeni ad birlikte kayıtlıysa tek kayıt kalır (en yenisi).
    const seen = new Set();
    topicMarks = next.sort((a, b) => b.ts - a.ts).filter((m) => {
      const k = m.kind + "\u0000" + m.chapter + "\u0000" + m.topic;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    save("topicMarks", topicMarks);
  }
}

export function isTopicMarked(kind, chapter, topic) { return topicMarks.some((m) => sameTopic(m, kind, chapter, topic)); }

export function toggleTopicMark(kind, chapter, topic) {
  const on = isTopicMarked(kind, chapter, topic);
  topicMarks = on ? topicMarks.filter((m) => !sameTopic(m, kind, chapter, topic)) : [{ kind, chapter, topic, ts: Date.now() }, ...topicMarks];
  save("topicMarks", topicMarks);
  return !on;
}

export function savedTopics() { return topicMarks.slice(); }

/** Kaydettiklerim'deki toplam kayıt (soru + konu + özelge/tebliğ). */
export function savedCount() { return bookmarks.size + topicMarks.length + Object.keys(ozelgeMarks).length; }

/** Kaydedilen sorular, yeniden eskiye. */
export function bookmarkIdsByDate() { return [...bookmarks].reverse(); }

// ---------------------------------------------------------------- son çalışmalar (ana ekrandaki kayan kart)

// [{ type, title, sub, ts, a, b, n }] en fazla 5. Konu: a = bölüm adı, b = konu adı; özelge: a = paket, n = kimlik.
export function recent() { return load("recent", []); }

export function addRecent(e) {
  const same = (x) => x.type === e.type && !["test", "exam", "game"].includes(e.type) && x.a === e.a && x.b === e.b && x.n === e.n;
  save("recent", [{ ...e, ts: Date.now() }, ...recent().filter((x) => !same(x))].slice(0, 5));
}

// ---------------------------------------------------------------- Tuzak Kartları

// { kartKimliği: { known, again, state, ts } } — state: 0 bakılmadı, 1 biliyordum, 2 tekrar sorulacak. Yedeğe "trapCards" olarak girer.
let trapCards = load("trapCards", {});

function mergeTraps(a, b) {
  if (!b || typeof b !== "object") return a;
  const out = { ...a };
  for (const id in b) {
    const y = b[id];
    if (!y || typeof y !== "object") continue;
    const x = out[id];
    if (!x) { out[id] = { known: Number(y.known) || 0, again: Number(y.again) || 0, state: Number(y.state) || 0, ts: Number(y.ts) || 0 }; continue; }
    const newer = (Number(y.ts) || 0) > x.ts;
    out[id] = { known: Math.max(x.known, Number(y.known) || 0), again: Math.max(x.again, Number(y.again) || 0),
      state: newer ? Number(y.state) || 0 : x.state, ts: Math.max(x.ts, Number(y.ts) || 0) };
  }
  return out;
}

export function trapCard(id) { return trapCards[id] || { known: 0, again: 0, state: 0, ts: 0 }; }

/** "Biliyordum" (known = true) ya da "Tekrar sor" (known = false). */
export function markTrapCard(id, known) {
  trapCards = mergeTraps(trapCards, load("trapCards", null));
  const c = { ...trapCard(id) };
  if (known) c.known++; else c.again++;
  c.state = known ? 1 : 2;
  c.ts = Date.now();
  trapCards = { ...trapCards, [id]: c };
  save("trapCards", trapCards);
}

/**
 * İşaretleri sıfırlar: kayıt silinmez, durum "bakılmadı" (0) ve zaman şimdi olur; sayaçlar kalır. Böylece başka sekme
 * ya da eski bir yedek birleştirilince ("yeni olan kazanır") sıfırlanan işaretler geri gelmez.
 */
export function resetTrapCards(ids) {
  trapCards = mergeTraps(trapCards, load("trapCards", null));
  const now = Date.now();
  trapCards = { ...trapCards };
  ids.forEach((id) => { if (trapCards[id]) trapCards[id] = { ...trapCards[id], state: 0, ts: now }; });
  save("trapCards", trapCards);
}

// ---------------------------------------------------------------- Soru Oyunu rekorları

/** Rekoru tutulan oyun türleri: Can Oyunu ve 60 Saniye (Android'de oyun_rekor_can / oyun_rekor_sure). Yedeğe "gameBest" olarak girer. */
const GAME_MODES = ["lives", "time"];
export function gameBest(mode) { return Number(load("gameBest-" + mode, 0)) || 0; }
export function saveGameBest(mode, v) { save("gameBest-" + mode, v); }

// ---------------------------------------------------------------- Üstadın Vergi Rotası

// Rekor: { highScore, maxStep, highestTitle }. Yarım kalan oyun: master-route.js biçiminde nesne (yoksa null).
let masterRec = normMasterRec(load("masterRoute", null));
let masterRun = load("masterRouteSavedRun", null);

function normMasterRec(o) {
  return { highScore: Number(o?.highScore) || 0, maxStep: Number(o?.maxStep) || 0, highestTitle: String(o?.highestTitle || "") };
}

export function masterRoute() { return { ...masterRec }; }

/** Oyun bittiğinde (çekilme, elenme, zirve): en yüksek puan, en yüksek basamak ve o basamağın unvanı saklanır. */
export function recordMasterRoute(score, step, title) {
  const rec = { ...masterRec, highScore: Math.max(masterRec.highScore, score) };
  if (step > masterRec.maxStep) { rec.maxStep = step; rec.highestTitle = title; }
  masterRec = rec;
  save("masterRoute", masterRec);
}

export function masterRouteSavedRun() { return masterRun; }
export function saveMasterRouteRun(run) {
  masterRun = run || null;
  if (run) save("masterRouteSavedRun", run);
  else remove("masterRouteSavedRun"); // bekleyen kuyruktan da sil (bitmiş tırmanış geri gelmesin)
}

/** Kitapta en son okunan konu { chapter, topic } (adlarıyla). Her kitap AYRI anahtar kullanır:
 *  Android'deki ReadingKind.prefKey ile birebir; biri okununca diğerinin "kaldığım yer"i değişmez.
 *  "review" ve "lesson" eski anahtarları korur (mevcut kayıtlar taşınmaz); yeni kitaplar kendi anahtarına geçer. */
const TOPIC_KEYS = {
  lesson: "lastTopicLesson", review: "lastTopic", params: "lastTopicParams",
  myths: "lastTopicMyths", examtraps: "lastTopicExamtraps",
  examguide: "lastTopicExamguide", infonote: "lastTopicInfonote",
};
const topicKey = (kind) => TOPIC_KEYS[kind] || ("lastTopic_" + String(kind));
export function lastTopic(kind) { return load(topicKey(kind), null); }
export function saveLastTopic(chapter, topic, kind) { save(topicKey(kind), { chapter, topic }); }

/** Sesli okuma hızı (1 = normal). */
export function speechRate() { return Number(load("speechRate", 1)) || 1; }
export function saveSpeechRate(r) { save("speechRate", r); }
/** Sesli okumada seçilen sesin adı; null = otomatik (kadın sesi). */
export function speechVoice() { return load("speechVoice", null); }
export function saveSpeechVoice(name) { save("speechVoice", name); }

// ---------------------------------------------------------------- yarım kalan test

// iPhone, arka plandaki web uygulamasını bellekten atabilir; devam eden test/deneme kaybolmasın diye saklanır.
// Her oturum KENDİ anahtarında durur ("session-<kimlik>") ve son yazılma zamanını (savedAt) taşır: iki sekmede iki test
// açıkken biri diğerinin kaydının üzerine yazmaz. Önceki sürümlerin tek kaydı ("session") da okunur.
const SESSION = "session";
const OLD_SESSION_ID = "eski";
/** En çok bu kadar yarım kalan çalışma saklanır; yenisi eklenince en eskisi düşer. */
const SESSIONS_MAX = 5;
const sessionName = (id) => (id == null || id === OLD_SESSION_ID ? SESSION : SESSION + "-" + id);

function sessionNames() {
  const names = new Set([...pending.keys()].filter((k) => k === SESSION || k.startsWith(SESSION + "-")));
  if (load(SESSION, null)) names.add(SESSION);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(P + SESSION + "-")) names.add(k.slice(P.length));
    }
  } catch {}
  return [...names];
}

/** Yarım kalan çalışmalar, en son yazılan önce. Kimliği olmayan eski kayda "eski" kimliği verilir. */
export function sessions() {
  const byId = new Map();
  for (const name of sessionNames()) {
    const s = load(name, null);
    if (!s || typeof s !== "object") continue;
    const id = s.id ?? OLD_SESSION_ID;
    const prev = byId.get(id);
    if (!prev || (s.savedAt || 0) > (prev.savedAt || 0)) byId.set(id, { ...s, id });
  }
  return [...byId.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

/** En son yarım kalan çalışma ya da null. */
export function session() { return sessions()[0] || null; }

/** Oturumu kendi kimliğiyle yazar; diske yazılabildiyse true. */
export function saveSession(s) {
  const others = sessions().filter((x) => x.id !== (s.id ?? OLD_SESSION_ID));
  others.slice(SESSIONS_MAX - 1).forEach((x) => clearSession(x.id));
  return save(sessionName(s.id), { ...s, savedAt: Date.now() });
}

/**
 * Yarım kalan kaydı siler (bekleyen kuyruktan da: bitmiş/silinmiş test yeniden "yarım kalan" olarak geri gelmesin).
 * id verilirse yalnızca o oturum silinir: iki sekmede iki test açıkken birinin bitmesi diğerinin kaydını silmesin (6.6).
 * id verilmezse bütün yarım kayıtlar silinir.
 */
export function clearSession(id) {
  if (id == null) return void sessionNames().forEach(remove);
  // Önceki sürüm aynı kimliği tek kayıt anahtarına yazmış olabilir.
  const old = load(SESSION, null);
  if (old && (old.id ?? OLD_SESSION_ID) === id) remove(SESSION);
  if (id !== OLD_SESSION_ID) remove(sessionName(id));
}

// ---------------------------------------------------------------- yedekleme

// Android'deki UserData.exportBackup / importBackup ile aynı biçim: bir cihazdan alınan yedek diğerine yüklenebilir.
// Kitap içeriği, etkinleştirme bilgisi ve şifre çözme anahtarı yedeğe GİRMEZ; sahip kayıtları yalnızca istenince girer.
// Yedek dosyasının biçim imi. 6.3 bağımsız bir uygulama olsa da im değişmedi: 5.x / 6.2 uygulamalarında alınan yedek
// VERGİ ROTASI 6'ya elle yüklenebilir (ilerleme kendiliğinden taşınmaz). Android UserData.BACKUP_APP ile aynı olmalı.
const BACKUP_APP = "VERGİ ROTASI 5";
const BACKUP_FORMAT = 1;

export function lastBackup() { return Number(load("lastBackup", 0)) || 0; }
/** Son yedeğin dosyaya yazıldığı doğrulandı mı? Tarayıcıda yalnızca indirme başlatılabilir, yazıldığı bilinemez (6.6). */
export function lastBackupVerified() { return load("lastBackupVerified", true) !== false; }
/** Elle alınan yedek kaydedildikten (masaüstü) ya da indirmesi başlatıldıktan (tarayıcı, verified=false) sonra çağrılır. */
export function markBackupSaved(verified = true) { save("lastBackup", Date.now()); save("lastBackupVerified", !!verified); }

/**
 * includeIssued: sahip panelinde verilen onay kodları (soyadı, telefon, cihaz) da eklensin mi? Bu kişisel veriler
 * yalnızca açıkça istenince (sahibin onayladığı elle yedek ya da Windows'un yerel otomatik yedeği) yedeğe girer.
 */
export function exportBackup({ includeIssued = false } = {}) {
  const o = {
    app: BACKUP_APP, format: BACKUP_FORMAT, created: Date.now(), platform: "web",
    qstats: Object.keys(qstats).map((id) => {
      const [section, correct, wrong, lastCorrect, ts] = qstats[id];
      return { id, section, correct, wrong, lastCorrect, ts };
    }),
    // Web'de soru kayıtlarının zamanı tutulmaz; sıra korunsun diye eskiden yeniye artan sıra numarası verilir.
    bookmarks: [...bookmarks].map((id, i) => ({ id, ts: i + 1 })),
    tests: tests.slice(),
    rmarks: Object.keys(ozelgeMarks).map((id) => ({ id, law: ozelgeMarks[id], title: ozelgeInfo[id]?.[0] || "", ts: ozelgeInfo[id]?.[1] || 0 })),
    tmarks: topicMarks.slice(),
    // Üstadın Vergi Rotası: rekor ve yarım kalan oyun (eski yedeklerde yoktur; yoksa 0 / null kabul edilir).
    masterRoute: { ...masterRec, savedRun: masterRun ? JSON.stringify(masterRun) : null },
    // Tuzak Kartları (eski yedeklerde yoktur).
    trapCards: { ...trapCards },
    // Soru Oyunu rekorları (eski yedeklerde yoktur).
    gameBest: Object.fromEntries(GAME_MODES.map((m) => [m, Math.min(gameBest(m), MAX_COUNT)])),
  };
  if (includeIssued && issued.length) o.issued = issued.slice();
  return o;
}

// Yedek dosyası yazma başlamadan bütünüyle denetlenir: bozuk ya da elle değiştirilmiş bir dosya (ör. 1 soruda
// 99 doğru, eksi sayılar) istatistikleri bozmasın.
const MAX_COUNT = 1e6;
function checkBackup(o) {
  const bad = (what) => { throw new Error(`Yedek dosyası bozuk ya da eksik (${what}).`); };
  const list = (x, max, what) => {
    if (x == null) return [];
    if (!Array.isArray(x) || x.length > max) bad(what);
    return x;
  };
  const count = (x, what) => {
    const v = x == null ? 0 : Number(x);
    if (!Number.isInteger(v) || v < 0 || v > MAX_COUNT) bad(what);
    return v;
  };
  const time = (x, what) => {
    const v = x == null ? 0 : Number(x);
    if (!Number.isFinite(v) || v < 0 || v > 1e14) bad(what);
  };
  const id = (x, what) => {
    if ((typeof x !== "string" && typeof x !== "number") || String(x) === "" || String(x).length > 64) bad(what);
  };
  // Soru ve özelge kimlikleri 64 bit işaretli tam sayıdır (Android UserData.kt longId / toLongOrNull ile aynı kural):
  // sayıya çevrilemeyen kimlik taşıyan yedek Android'de reddedilir, burada da reddedilir.
  const longId = (x, what) => {
    id(x, what);
    const s = String(x);
    if (!/^[+-]?\d{1,19}$/.test(s)) bad(what);
    const v = BigInt(s);
    if (v > 9223372036854775807n || v < -9223372036854775808n) bad(what);
  };
  // required: Android UserData.checkBackup ile aynı zorunlu alanlar (eksikse "undefined" metni yazılmasın; 6.6).
  const text = (x, max, what, required = false) => {
    if (x == null) { if (required) bad(what); return; }
    if (typeof x !== "string" || x.length > max) bad(what);
  };
  const obj = (x, what) => { if (!x || typeof x !== "object") bad(what); };
  for (const q of list(o.qstats, 200000, "soru istatistikleri")) {
    obj(q, "soru istatistikleri");
    longId(q.id, "soru kimliği"); text(q.section, 200, "bölüm adı");
    count(q.correct, "doğru sayısı"); count(q.wrong, "yanlış sayısı"); time(q.ts, "cevap zamanı");
  }
  for (const b of list(o.bookmarks, 200000, "kayıtlı sorular")) { obj(b, "kayıtlı sorular"); longId(b.id, "kayıtlı soru"); time(b.ts, "kayıt zamanı"); }
  for (const t of list(o.tests, BACKUP_TESTS_MAX, "test geçmişi")) {
    obj(t, "test geçmişi");
    time(t.ts, "test zamanı"); text(t.kind, 200, "test türü"); text(t.section, 200, "test bölümü"); time(t.durationMs, "test süresi");
    const total = count(t.total, "test soru sayısı");
    const answered = count(t.correct, "test doğru sayısı") + count(t.wrong, "test yanlış sayısı");
    // Bütün uygulamalar boş = toplam − doğru − yanlış yazar; "empty" alanı varsa toplam tam tutmalıdır (6.6).
    const sum = answered + count(t.empty, "test boş sayısı");
    if (answered > total || total > 10000 || (t.empty != null && sum !== total)) bad("test sonucu toplamı");
  }
  for (const m of list(o.rmarks, 100000, "işaretli özelgeler")) {
    obj(m, "işaretli özelgeler");
    longId(m.id, "özelge"); text(m.law, 200, "özelge kanunu", true); text(m.title, 2000, "özelge başlığı"); time(m.ts, "özelge zamanı");
  }
  for (const m of list(o.tmarks, 100000, "işaretli konular")) {
    obj(m, "işaretli konular");
    text(m.kind, 50, "konu türü", true); text(m.chapter, 500, "konu bölümü", true); text(m.topic, 2000, "konu adı", true); time(m.ts, "konu zamanı");
  }
  if (o.masterRoute != null) {
    const m = o.masterRoute;
    obj(m, "Üstadın Vergi Rotası");
    count(m.highScore, "rota rekoru");
    if (count(m.maxStep, "rota basamağı") > 15) bad("rota basamağı");
    text(m.highestTitle, 100, "rota unvanı"); text(m.savedRun, 200000, "yarım kalan rota");
  }
  if (o.trapCards != null) {
    obj(o.trapCards, "tuzak kartları");
    if (Array.isArray(o.trapCards) || Object.keys(o.trapCards).length > 20000) bad("tuzak kartları");
    for (const [k, c] of Object.entries(o.trapCards)) {
      if (!k || k.length > 64) bad("tuzak kartı");
      obj(c, "tuzak kartı");
      count(c.known, "tuzak kartı"); count(c.again, "tuzak kartı"); time(c.ts, "tuzak kartı");
      if (![0, 1, 2].includes(c.state == null ? 0 : c.state)) bad("tuzak kartı");
    }
  }
  if (o.gameBest != null) {
    obj(o.gameBest, "oyun rekorları");
    GAME_MODES.forEach((m) => count(o.gameBest[m], "oyun rekoru"));
  }
  for (const i of list(o.issued, 100000, "verilen kodlar")) {
    obj(i, "verilen kodlar");
    text(i.surname, 200, "soyadı", true); text(i.phone, 50, "telefon", true); text(i.device, 50, "cihaz", true);
    text(i.code, 200, "onay kodu", true); time(i.ts, "kod zamanı");
  }
}

// Geri yüklemede yazılan anahtarlar; biri yazılamazsa hepsi eski hâline döndürülür.
const RESTORE_KEYS = ["qstats", "bookmarks", "ozelgeMarks", "ozelgeInfo", "topicMarks", "tests", "issued", "masterRoute", "masterRouteSavedRun", "trapCards",
  ...GAME_MODES.map((m) => "gameBest-" + m)];

/**
 * Yedeği mevcut verilerle BİRLEŞTİRİR (hiçbir şey silinmez); { answers, saved, tests } döndürür.
 * Bir sorunun sayaçları hiç azalmaz: aynı yedeği iki kez yüklemek ya da daha az çözülmüş ama daha yeni tarihli
 * bir yedek yüklemek geçmişi silmez (her sayacın büyüğü alınır; son cevabın doğru/yanlış durumu yeni kayıttan gelir).
 */
export function importBackup(o) {
  if (!o || o.app !== BACKUP_APP) throw new Error("Bu dosya bir VERGİ ROTASI yedeği değil.");
  if ((o.format || 0) > BACKUP_FORMAT) throw new Error("Yedek daha yeni bir sürümle alınmış; önce uygulamayı güncelleyin.");
  checkBackup(o);
  const arr = (x) => (Array.isArray(x) ? x : []);
  const n = (x) => Number(x) || 0;
  let answers = 0, saved = 0, added = 0, dropped = 0, next;
  try {
    const nq = { ...qstats };
    for (const q of arr(o.qstats)) {
      const id = String(q.id), cur = nq[id], ts = n(q.ts);
      const newer = !cur || ts > cur[4];
      const row = cur
        ? [newer ? String(q.section || cur[0]) : cur[0], Math.max(cur[1], n(q.correct)), Math.max(cur[2], n(q.wrong)),
          newer ? (n(q.lastCorrect) ? 1 : 0) : cur[3], Math.max(cur[4], ts)]
        : [String(q.section || ""), n(q.correct), n(q.wrong), n(q.lastCorrect) ? 1 : 0, ts];
      if (cur && row.every((v, k) => v === cur[k])) continue;
      nq[id] = row;
      answers++;
    }
    const nb = new Set(bookmarks);
    for (const b of arr(o.bookmarks).slice().sort((a, b) => n(a.ts) - n(b.ts))) {
      const id = String(b.id);
      if (!nb.has(id)) { nb.add(id); saved++; }
    }
    const nm = { ...ozelgeMarks }, ni = { ...ozelgeInfo };
    for (const m of arr(o.rmarks)) {
      const id = String(m.id);
      if (id in nm) continue;
      nm[id] = String(m.law);
      ni[id] = [String(m.title || ""), n(m.ts)];
      saved++;
    }
    let nt = topicMarks.slice();
    for (const m of arr(o.tmarks)) {
      if (nt.some((x) => sameTopic(x, m.kind, m.chapter, m.topic))) continue;
      nt.push({ kind: String(m.kind), chapter: String(m.chapter), topic: String(m.topic), ts: n(m.ts) });
      saved++;
    }
    nt.sort((a, b) => b.ts - a.ts);
    const ntests = tests.slice();
    const seen = new Set(ntests.map((x) => x.ts + "\u0000" + x.kind));
    const fresh = new Set();
    for (const t of arr(o.tests)) {
      const rec = { ts: n(t.ts), kind: String(t.kind || ""), section: String(t.section || ""), total: n(t.total), correct: n(t.correct),
        wrong: n(t.wrong), empty: t.empty == null ? Math.max(0, n(t.total) - n(t.correct) - n(t.wrong)) : n(t.empty),
        durationMs: n(t.durationMs), timed: !!t.timed };
      const key = rec.ts + "\u0000" + rec.kind;
      if (seen.has(key)) continue;
      seen.add(key);
      ntests.push(rec);
      fresh.add(rec);
    }
    ntests.sort((a, b) => b.ts - a.ts);
    // Geçmiş sınırı: en yeni HISTORY_MAX sonuç kalır. Kaç yeni sonucun gerçekten saklandığı ve kaç sonucun (yedekten ya da
    // cihazdan) sınır yüzünden düştüğü dürüstçe bildirilir.
    const kept = ntests.slice(0, HISTORY_MAX);
    added = kept.reduce((a, x) => a + (fresh.has(x) ? 1 : 0), 0);
    dropped = ntests.length - kept.length;
    ntests.length = kept.length;
    const nis = issued.slice();
    for (const i of arr(o.issued)) {
      if (nis.some((x) => x.surname === i.surname && x.phone === i.phone && x.device === i.device)) continue;
      nis.push({ ts: n(i.ts), surname: String(i.surname), phone: String(i.phone), device: String(i.device), code: String(i.code) });
    }
    nis.sort((a, b) => b.ts - a.ts);
    // Rota rekoru: büyük puan ve büyük basamak (unvanıyla) alınır; yarım kalan oyun yalnızca bu cihazda yoksa gelir.
    const mr = normMasterRec(o.masterRoute);
    const nmr = { highScore: Math.max(masterRec.highScore, mr.highScore), maxStep: masterRec.maxStep, highestTitle: masterRec.highestTitle };
    if (mr.maxStep > masterRec.maxStep) { nmr.maxStep = mr.maxStep; nmr.highestTitle = mr.highestTitle; }
    let nrun = masterRun;
    if (!nrun && o.masterRoute?.savedRun) {
      try { nrun = checkSavedRun(JSON.parse(o.masterRoute.savedRun)); } catch { nrun = null; }
    }
    next = { qstats: nq, bookmarks: [...nb], ozelgeMarks: nm, ozelgeInfo: ni, topicMarks: nt, tests: ntests, issued: nis,
      masterRoute: nmr, masterRouteSavedRun: nrun, trapCards: mergeTraps(trapCards, o.trapCards) };
    // Soru Oyunu rekorları: büyük olan kalır.
    for (const m of GAME_MODES) next["gameBest-" + m] = Math.max(gameBest(m), n(o.gameBest?.[m]));
  } catch {
    throw new Error("Yedek dosyası bozuk ya da eksik.");
  }
  // Önce cihaz depolamasına yazılır; biri bile yazılamazsa önceki değerler geri konur ve bellekteki veriler hiç
  // değişmez. Böylece yarım kalmış (ör. istatistikleri yeni, kayıtları eski) bir geri yükleme olmaz.
  // Geri yüklemeden ÖNCE bekleyen (henüz diske yazılamamış) kayıtlar da saklanır: depolama zaten doluyken yapılan
  // başarısız bir geri yükleme, kullanıcının o oturumda verdiği ama diske yazılamamış cevapları silmemelidir.
  const before = {};
  const wasPending = new Map();
  for (const k of RESTORE_KEYS) {
    if (pending.has(k)) wasPending.set(k, pending.get(k));
    try { before[k] = localStorage.getItem(P + k); } catch { before[k] = null; }
  }
  if (!RESTORE_KEYS.every((k) => save(k, next[k]))) {
    for (const k of RESTORE_KEYS) {
      pending.delete(k); // başarısız geri yüklemenin bekleyen yazmalarını iptal et: "Tekrar dene" sonrası diske sızmasın
      try { if (before[k] == null) localStorage.removeItem(P + k); else localStorage.setItem(P + k, before[k]); } catch {}
      // Geri yüklemeden önce bekleyen kayıt yerine konur: "Tekrar dene" onu (yedeği değil) diske yazar.
      if (wasPending.has(k)) pending.set(k, wasPending.get(k));
    }
    setFailed(pending.size > 0);
    throw new Error("Yedek okundu ancak cihaz depolamasına yazılamadı (depolama dolu ya da gizli sekme). Mevcut verileriniz değiştirilmedi.");
  }
  qstats = next.qstats; bookmarks = new Set(next.bookmarks); ozelgeMarks = next.ozelgeMarks; ozelgeInfo = next.ozelgeInfo;
  topicMarks = next.topicMarks; tests = next.tests; issued = next.issued;
  masterRec = next.masterRoute; masterRun = next.masterRouteSavedRun; trapCards = next.trapCards;
  return { answers, saved, tests: added, droppedTests: dropped };
}

// ---------------------------------------------------------------- sahip: verilen onay kodları

let issued = load("issued", []);

export function recordIssued(surname, phone, device, code) {
  // Başka sekmenin / pencerenin az önce eklediği kayıt silinmesin: önce depodaki güncel liste alınır (6.6).
  const stored = load("issued", null);
  if (Array.isArray(stored)) {
    const key = (i) => `${i.surname}\u0000${i.phone}\u0000${i.device}`;
    const have = new Set(issued.map(key));
    for (const i of stored) if (i && !have.has(key(i))) { issued.push(i); have.add(key(i)); }
    issued.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  issued = issued.filter((i) => !(i.surname === surname && i.phone === phone && i.device === device));
  issued.unshift({ ts: Date.now(), surname, phone, device, code });
  save("issued", issued);
}

export function issuedFor(surname, phone) { return issued.filter((i) => i.surname === surname && i.phone === phone); }
export function issuedRecent(limit) { return issued.slice(0, limit); }
export function issuedCount() { return issued.length; }

// ---------------------------------------------------------------- başka sekmeyle eşitleme

// Aynı tarayıcıda iki sekme / pencere açıksa birinin kaydı diğerine "storage" olayıyla bildirilir. İstatistikler ve kart
// durumları birleştirilir (sayaçların büyüğü); kayıt listeleri son yazılan hâliyle alınır. Böylece bir sekmenin sonraki
// kaydı, diğerinin eklediklerini silmez.
const syncListeners = new Set();
/** Başka sekmeden veri gelince çağrılır: fn(alanAdı). */
export function onExternalChange(fn) { syncListeners.add(fn); }

function applyExternal(name, raw) {
  let v;
  try { v = raw == null ? null : JSON.parse(raw); } catch { return; }
  switch (name) {
    case "qstats": qstats = mergeQstats(qstats, v); break;
    case "bookmarks": bookmarks = new Set(Array.isArray(v) ? v : []); break;
    case "tests":
      if (Array.isArray(v)) {
        const merged = tests.slice();
        for (const t of v) if (t && !merged.some((x) => x.ts === t.ts && x.kind === t.kind)) merged.push(t);
        tests = merged.sort((a, b) => b.ts - a.ts).slice(0, HISTORY_MAX);
      }
      break;
    case "topicMarks": topicMarks = Array.isArray(v) ? v : []; break;
    case "ozelgeMarks": ozelgeMarks = v && typeof v === "object" ? v : {}; break;
    case "ozelgeInfo": ozelgeInfo = v && typeof v === "object" ? v : {}; break;
    case "trapCards": trapCards = mergeTraps(trapCards, v); break;
    case "issued": issued = Array.isArray(v) ? v : []; break;
    case "masterRoute": masterRec = normMasterRec(v); break;
    case "masterRouteSavedRun": masterRun = v; break;
    case "statsGen": {
      // Başka sekme istatistikleri sıfırladı: eski sayaçları birleştirmek yerine burada da sil.
      const g = Number(v) || 0;
      if (g > statsGen) {
        statsGen = g;
        qstats = {}; tests = []; masterRec = normMasterRec(null); masterRun = null;
        GAME_MODES.forEach((m) => pending.delete("gameBest-" + m));
        ["qstats", "tests", "masterRoute", "masterRouteSavedRun"].forEach((nm) =>
          syncListeners.forEach((fn) => { try { fn(nm); } catch {} }));
      }
      return;
    }
    default:
      // Yarım kalan çalışmalar bellekte tutulmaz (her okuma depodan); yalnızca açık ana sayfa yenilensin.
      if (name !== SESSION && !name.startsWith(SESSION + "-")) return;
  }
  syncListeners.forEach((fn) => { try { fn(name); } catch {} });
}

if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("storage", (e) => {
    if (!e.key || !e.key.startsWith(P) || e.storageArea !== localStorage) return;
    applyExternal(e.key.slice(P.length), e.newValue);
  });
}

/** Testler için: başka sekmenin yazdığı değeri bu sekmeye uygular. */
export function _applyExternalForTest(name, raw) { applyExternal(name, raw); }
