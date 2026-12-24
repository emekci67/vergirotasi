// VERGİ ROTASI – web (PWA) sürümü. Android uygulamasıyla aynı özellikler ve aynı şifreli paketler.
//
// Ekranlar: kurulum rehberi (iPhone Safari) → etkinleştirme → ana menü → soru / sonuç / istatistik /
// arama / Konu Anlatımı / Hızlı Tekrar / Özelgeler / sahip paneli. Kitap paketi yalnızca bellekte çözülür; çözme anahtarı imzalı onay kodunun
// içinden gelir: kod bu cihazda, config.js'teki açık anahtarla doğrulanır (activation-core.js verifyCode; sunucu ve
// internet gerekmez) ve anahtar dışa aktarılamaz biçimde saklanır. Dağıtılan dosyalarda hiçbir gizli anahtar yoktur.

import * as A from "./activation-core.js";
import * as S from "./store.js";
import * as P from "./platform.js";
import * as M from "./master-route.js";
import { decodeBook, decodeExams, decodeReading, ozelgeBlocks, BLOCK, BOLD, PackageError, NewerFormatError } from "./pkg.js";
import { bodyIndexOf, searchEntries } from "./ozelge-arama.js";

// Uygulama başka bir sitenin çerçevesinde (iframe) açılmaz: GitHub Pages bunu engelleyen başlığı (frame-ancestors)
// gönderemediği için denetim burada yapılır; yoksa dokunuşlar gizlice yönlendirilebilir (clickjacking).
if (!P.isDesktop && window.top !== window.self) {
  const link = Object.assign(document.createElement("a"), { href: location.href, target: "_blank", rel: "noopener", textContent: "VERGİ ROTASI'nı kendi sayfasında aç" });
  link.style.cssText = "display:block;padding:32px;text-align:center;font-size:18px";
  document.body.replaceChildren(link);
  throw new Error("VERGİ ROTASI çerçeve içinde açılmaz.");
}

const CONFIG = Object.assign({ whatsapp: "", version: "dev" }, window.VR_CONFIG || {});
const LETTERS = "ABCDE";
/** Şık düğmelerinin klavye kısayolları: A–E ya da 1–5. */
const optionKeys = (i) => `${LETTERS[i].toLowerCase()} ${i + 1}`;
const root = document.getElementById("app");

// ================================================================ küçük yardımcılar

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style") el.style.cssText = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

function toast(message) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = h("div", { class: "toast", role: "status", text: message });
  document.body.append(t);
  setTimeout(() => t.remove(), 2400);
}

function animate(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

const pad2 = (n) => String(n).padStart(2, "0");
function formatDate(ms) {
  const d = new Date(ms);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function formatDuration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`;
}
function formatMinutes(m) {
  if (m < 60) return `${m} dk`;
  return m % 60 === 0 ? `${m / 60} sa` : `${Math.floor(m / 60)} sa ${m % 60} dk`;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function titleCaseTr(s) {
  const l = s.toLocaleLowerCase("tr-TR");
  return l.charAt(0).toLocaleUpperCase("tr-TR") + l.slice(1);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
    return ok;
  }
}

function onLongPress(el, fn) {
  let timer = null;
  const cancel = () => clearTimeout(timer);
  el.addEventListener("pointerdown", () => { cancel(); timer = setTimeout(fn, 900); });
  ["pointerup", "pointerleave", "pointercancel", "pointermove"].forEach((e) => el.addEventListener(e, (ev) => {
    if (e !== "pointermove" || Math.abs(ev.movementX) + Math.abs(ev.movementY) > 6) cancel();
  }));
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

function logoImg(cls = "logo") {
  return h("img", { class: cls, src: "icons/icon-192.png", alt: "Logo", draggable: "false" });
}

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => P.isDesktop || window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

/**
 * Gizli (Incognito / Özel) sekme tahmini: tarayıcılar gizli sekmede depolama kotasını çok küçük tutar
 * (normalde diskin önemli bir kısmı, gizlide ~100 MB). Kesin değildir; yalnızca uyarı göstermek için kullanılır.
 */
async function looksPrivate() {
  try {
    const { quota } = await navigator.storage.estimate();
    return typeof quota === "number" && quota > 0 && quota < 150 * 1024 * 1024;
  } catch {
    return false;
  }
}

function applyTextScale() {
  document.documentElement.style.setProperty("--ts", String(S.prefs.textPct / 100));
}

/** Ayarlardaki tema (cihazın ayarı / açık / koyu); CSS :root[data-theme] ile uygulanır. */
function applyTheme() {
  const t = S.prefs.theme;
  if (t === 0) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t === 2 ? "dark" : "light";
  const dark = t === 2 || (t === 0 && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0E1322" : "#F1F3FA");
}

// ================================================================ iletişim kutuları

/**
 * Basit iletişim kutusu. buttons: [{ label, value, cls }]. Dışına dokunmak `dismiss` değerini döndürür.
 * body: metin ya da DOM düğümü. Döndürdüğü Promise seçilen düğmenin değeriyle çözülür.
 */
let dialogSeq = 0;
// Açık pencereler (alttan üste). Ekran değişirken ya da geri tuşunda pencere DOM'dan öylece silinmez, kendi
// close() işleviyle kapatılır: yoksa arka plan "inert" kalır ve uygulama dokunuşlara yanıt vermez.
const openDialogs = [];
/** Pencere açılınca ve kapanınca çağrılır (süreli oyunlar pencere açıkken süreyi durdurur). */
const dialogListeners = new Set();
const dialogsChanged = () => dialogListeners.forEach((fn) => { try { fn(); } catch {} });
function closeTopDialog() {
  const d = openDialogs[openDialogs.length - 1];
  if (d) d.close(d.dismiss);
  return !!d;
}
function closeAllDialogs() {
  while (closeTopDialog());
}
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function dialog({ title, body, buttons = [{ label: "Tamam", value: true }], dismiss = null, onOpen }) {
  return new Promise((resolve) => {
    // Klavye ve ekran okuyucu için: açılınca odak kutuya geçer, Tab kutunun içinde döner, arka plan
    // etkisizleşir (inert) ve kapanınca odak kutuyu açan öğeye geri verilir.
    const opener = document.activeElement;
    const background = [...document.body.children].map((el) => [el, el.inert]);
    let closed = false;
    const close = (v) => {
      if (closed) return;
      closed = true;
      const at = openDialogs.indexOf(entry);
      if (at >= 0) openDialogs.splice(at, 1);
      overlay.remove();
      document.removeEventListener("keydown", onKey);
      background.forEach(([el, was]) => { el.inert = was; });
      if (opener?.isConnected) opener.focus?.({ preventScroll: true });
      dialogsChanged();
      resolve(v);
    };
    const onKey = (e) => {
      if (overlay !== [...document.querySelectorAll(".overlay")].pop()) return;
      if (e.key === "Escape") return close(dismiss);
      if (e.key !== "Tab") return;
      const f = [...box.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!f.length) { e.preventDefault(); box.focus(); return; }
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    };
    const content = typeof body === "string" ? h("p", { text: body }) : body;
    const titleId = title ? `dlg-title-${++dialogSeq}` : null;
    const box = h("div", { class: "dialog", role: "dialog", "aria-modal": "true", tabindex: "-1", "aria-labelledby": titleId },
      title ? h("h2", { id: titleId, text: title }) : null,
      h("div", { class: "body" }, content),
      buttons.length ? h("div", { class: "buttons" }, buttons.map((b) =>
        h("button", { class: "btn " + (b.cls || ""), onclick: () => close(b.value) }, b.label))) : null);
    const overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === overlay) close(dismiss); } }, box);
    const entry = { close, dismiss };
    openDialogs.push(entry);
    background.forEach(([el]) => { el.inert = true; });
    document.body.append(overlay);
    document.addEventListener("keydown", onKey);
    onOpen?.(close, box);
    if (!box.contains(document.activeElement)) (box.querySelector("input, textarea, select") || box).focus({ preventScroll: true });
    dialogsChanged();
  });
}

function confirmDialog(title, message, okLabel, cancelLabel = "Vazgeç") {
  return dialog({
    title, body: message, dismiss: false,
    buttons: [{ label: cancelLabel, value: false, cls: "secondary" }, { label: okLabel, value: true }],
  });
}

/** Seçim penceresi satırlarındaki renkli küre simgeler (sırayla). */
const SPHERES = ["single", "test", "exam", "custom", "stats", "wrongs", "marks", "brand"];

/**
 * Siyah-beyaz liste yerine renkli, 3D kartlı seçim penceresi (Konu seçimi, Ayarlar, Tema, Yazı boyutu).
 * items: [{ title, sub, icon, color, checked }] → seçilen indeks ya da null.
 */
function sheetDialog({ title, icon, subtitle, items }) {
  return dialog({
    dismiss: null,
    buttons: [{ label: "Vazgeç", value: null, cls: "secondary" }],
    body: h("div", null,
      h("div", { class: "sheet-head" }, h("div", { class: "sphere glass", text: icon }),
        h("div", null, h("b", { text: title }), subtitle ? h("span", { text: subtitle }) : null)),
      h("div", { class: "sheet-items" })),
    onOpen: (close, box) => {
      box.classList.add("sheet");
      const list = box.querySelector(".sheet-items");
      items.forEach((it, i) => list.append(h("button", { class: "sheet-item" + (it.checked ? " on" : ""), "aria-current": it.checked ? "true" : null, onclick: () => close(i) },
        h("div", { class: "sphere " + (it.color || SPHERES[i % SPHERES.length]), text: it.icon ?? "" }),
        h("div", { class: "grow" }, h("b", { text: it.title }), it.sub ? h("span", { text: it.sub }) : null),
        it.checked ? h("div", { class: "check", text: "✓" }) : null)));
      list.querySelector(".on")?.scrollIntoView({ block: "center" });
    },
  });
}

/** Form içi seçim grubu: değişince onChange(indeks). */
/** "Deneme Sınavı 12" -> "Deneme Sınavı-12" (yalnızca gösterim; kayıtlar başlıkla tutulur). */
function examLabel(title) {
  return String(title).replace(/^Deneme Sınavı\s+(\d+)$/, "Deneme Sınavı-$1");
}

function choiceGroup(items, selected, onChange, wrapClass) {
  const wrap = h("div", wrapClass ? { class: wrapClass } : null);
  const paint = () => [...wrap.children].forEach((c, i) => { c.classList.toggle("on", i === selected); c.setAttribute("aria-pressed", String(i === selected)); });
  items.forEach((it, i) => wrap.append(h("button", {
    class: "choice" + (it.cls ? " " + it.cls : ""), type: "button", disabled: it.disabled,
    onclick: () => { selected = i; paint(); onChange?.(i); },
  }, h("span", null, it.label, it.sub ? h("span", { class: "sub", text: it.sub }) : null))));
  paint();
  return { el: wrap, get value() { return selected; } };
}

// ================================================================ gezinme
// Her ekran bir "giriş" fonksiyonudur ve { el, guard?, cleanup? } döndürür. Geri hareketi (iPhone'da
// kaydırma, Android'de geri tuşu) tarayıcı geçmişiyle yakalanır; guard() true dönerse çıkış engellenir.

const stack = [];
let current = null;
let skipGuard = false;
/** Her ekran değişiminde artar; bkz. stillHere(). */
let mountSeq = 0;

/**
 * İçerik yüklenirken kullanıcı başka bir ekrana geçebilir (ör. özelge açılırken teste başlayabilir) ya da bir pencere
 * açabilir. Beklemeden ÖNCE alınır: const here = stillHere(); bekleme bitince here() false ise yeni ekran açılmaz; yoksa
 * geç gelen ekran süren testin üzerine açılır ve test sorulmadan kapanırdı.
 */
function stillHere() {
  const seq = mountSeq;
  return () => seq === mountSeq && !document.querySelector(".overlay");
}

/** Süreli oyunlarda süre beklesin mi? Ekran görünmüyorken (sekme / uygulama arkada, ekran kapalı) ya da bir pencere açıkken. */
const clockBlocked = () => document.visibilityState === "hidden" || openDialogs.length > 0;

function mount(entry) {
  mountSeq++;
  closeAllDialogs();
  current?.cleanup?.();
  document.querySelectorAll(".overlay").forEach((o) => o.remove());
  current = entry();
  root.replaceChildren(current.el);
  window.scrollTo(0, 0);
  paintSideNav();
  paintTabBar();
}
function go(entry) {
  stack.push(entry);
  history.pushState({ n: stack.length }, "");
  mount(entry);
}
function replaceTop(entry) {
  stack[stack.length - 1] = entry;
  mount(entry);
}
// Tarayıcı geçmişi ekran yığınıyla aynı derinlikte tutulur. Yığın kısaltılırken (ana sayfaya dönüş, menüden bölüm
// açma) fazla geçmiş kayıtları geri sarılır; yoksa her sekme değişimi geçmişe bir kayıt ekler ve geri tuşu
// ana sayfada defalarca "boşa" basılırdı. Geri sarma eşzamansızdır: varınca çalışacak iş historyJump'ta bekler.
let historyJump = null;
let historyJumpTimer = null;
function rewindHistory(n, then) {
  historyJump = then;
  clearTimeout(historyJumpTimer);
  // popstate gelmezse (geçmişte o kadar kayıt yoksa) bekleyen iş yine de yapılır.
  historyJumpTimer = setTimeout(() => { if (historyJump === then) { historyJump = null; then(); } }, 1000);
  history.go(-n);
}
function resetTo(entry) {
  const depth = stack.length;
  stack.length = 0;
  stack.push(entry);
  if (depth > 1) rewindHistory(depth - 1, () => history.replaceState({ n: 1 }, ""));
  else history.replaceState({ n: 1 }, "");
  mount(entry);
}
function back() {
  if (stack.length > 1) history.back();
}
function forceBack() {
  skipGuard = true;
  back();
}
window.addEventListener("popstate", () => {
  if (historyJump) {
    const f = historyJump;
    historyJump = null;
    clearTimeout(historyJumpTimer);
    f();
    return;
  }
  // Pencere açıkken geri: yalnızca pencere kapanır, ekran yerinde kalır.
  if (closeTopDialog()) {
    history.pushState({ n: stack.length }, "");
    return;
  }
  if (stack.length <= 1) return;
  if (!skipGuard && current?.guard?.()) {
    history.pushState({ n: stack.length }, "");
    return;
  }
  skipGuard = false;
  stack.pop();
  mount(stack[stack.length - 1]);
});

// ================================================================ veri: kitap ve denemeler

let bookKey = null;
let bank = null;
let exams = null;
const decks = new Map();

async function fetchBytes(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) {
    throw Object.assign(new Error(res.status === 404 ? "Paket bulunamadı" : "Paket indirilemedi (" + res.status + ")"), { status: res.status });
  }
  return new Uint8Array(await res.arrayBuffer());
}

function normalizeSearch(s) {
  const map = { "ç": "c", "ğ": "g", "ı": "i", "ö": "o", "ş": "s", "ü": "u", "â": "a", "î": "i", "û": "u", "’": "'", "‘": "'" };
  return s.toLocaleLowerCase("tr-TR").replace(/[çğıöşüâîû’‘]/g, (c) => map[c]).replace(/\s+/g, " ");
}

async function loadBank() {
  if (bank) return bank;
  const b = await decodeBook(await fetchBytes("data/sbkitap.sbp"), bookKey);
  b.countBySection = new Array(b.sections.length).fill(0);
  b.questions.forEach((q) => b.countBySection[q.section]++);
  b.indexById = new Map();
  b.questions.forEach((q, i) => { if (!b.indexById.has(q.id)) b.indexById.set(q.id, i); });
  let searchIndex = null;
  Object.defineProperty(b, "searchIndex", {
    get: () => searchIndex || (searchIndex = b.questions.map((q) =>
      normalizeSearch([q.text, ...q.options, q.explanation].join(" ")))),
  });
  bank = b;
  decks.clear();
  return b;
}

async function loadExams() {
  if (exams) return exams;
  let bytes;
  try {
    bytes = await fetchBytes("data/denemeler.sdp");
  } catch (e) {
    // Yalnızca "bu derlemede deneme paketi yok" (404) kalıcı bir sonuçtur. Geçici bir ağ hatası boş liste olarak
    // saklanırsa bağlantı düzelse bile denemeler oturum boyunca "yok" görünürdü: saklanmaz, sonraki çağrı yeniden dener.
    if (e && e.status === 404) return (exams = []);
    throw new Error("Deneme sınavları indirilemedi. İnternet bağlantınızı denetleyip yeniden deneyin.");
  }
  return (exams = await decodeExams(bytes, bookKey));
}

// ---------------------------------------------------------------- okuma: Hızlı Tekrar, özelgeler ve tebliğler
// Paket adresleri build.py tarafından config.js'e yazılır (içerik özetli adlar: değişmeyen paket güncellemede
// yeniden indirilmez). Özelge ve tebliğlerde her kanun ayrı pakettir; bellekte en fazla 2 kanun tutulur.

/** Bölüm/konu düzenindeki kitaplar: Hızlı Tekrar ve Konu Anlatımı aynı paket biçimini kullanır. */
const BOOKS = {
  review: {
    file: "hizlitekrar.sbr", title: "Hızlı Tekrar", search: "Hızlı Tekrar'da ara: konu, madde no…",
    info: "Bir konuya dokunarak oku; 🔊 ile sesli dinle, ☆ ile kaydet, önceki / sonraki ile sırayla ilerle.",
  },
  lesson: {
    file: "konuanlatimi.sbr", title: "Konu Anlatımı", search: "Konu Anlatımı'nda ara: konu, madde no…",
    info: "Bir konuya dokunarak oku; 🔊 ile sesli dinle, ☆ ile kaydet, önceki / sonraki ile sırayla ilerle.",
  },
  params: {
    file: "parametre.sbr", title: "Güncel Parametre Tablosu", search: "Parametrelerde ara: oran, had, süre…", noFocus: true,
    info: "2026 ve 2027 vergi, SGK ve ticaret parametreleri; bir başlığa dokun, tabloyu yana kaydırarak oku.",
  },
  myths: {
    file: "dogrubilinen.sbr", title: "Doğru Bilinen Yanlışlar", search: "Doğru Bilinen Yanlışlar'da ara…",
    info: "Kanun kanun sık yapılan yanlışlar ve doğruları; 🔊 ile dinle, ☆ ile kaydet.",
  },
  examtraps: {
    file: "sinavtuzaklari.sbr", title: "Sınav Tuzakları", search: "Sınav Tuzakları'nda ara…",
    info: "24 bölümde sınavda çeldirici olarak sorulan ayrıntılar; 🔊 ile dinle, ☆ ile kaydet.",
  },
  examguide: {
    file: "sinavrehberi.sbr", title: "Sınav Odaklı Rehber", search: "Sınav Odaklı Rehber'de ara: konu, madde no…",
    info: "24 bölüm; her konuda temel kural, süreler, sınav tuzakları, özelge ve çözümlü vakalar, formüller. 🔊 ile dinle, ☆ ile kaydet.",
  },
  infonote: {
    file: "bilginotu.sbr", title: "Bilgi Notu", search: "Bilgi Notu'nda ara…", noFocus: true,
    info: "Güncel vergi, kamu maliyesi, ihale ve idari mevzuat değişiklikleri; bir başlığa dokun.",
  },
};
const books = new Map();
const catalogs = new Map();
const laws = new Map();

/** Özelge ve tebliğ ekranlarında türe göre değişen metinler. */
const READING_TEXTS = {
  ozelge: {
    catalog: "ozelgeler.sbr", title: "Özelgeler", noun: "özelge", Noun: "Özelge", mark: "Özelgeyi kaydet",
    info: "Kanuna dokun; özelgeleri yıla göre süz, ara ve ☆ ile kaydet.",
    date: "Tarih", number: "Sayı", office: "İdare", source: "GİB'de özelge metnini aç ↗",
    disclaimer: "Özet, özelgenin verildiği tarihteki idari görüşü yansıtır. Parasal hadler, oranlar ve süreler kendi tarihsel bağlamıyla okunmalıdır.",
  },
  teblig: {
    catalog: "tebligler.sbr", title: "Tebliğler", noun: "tebliğ", Noun: "Tebliğ", mark: "Tebliği kaydet",
    info: "Kanuna dokun; güncel tebliğleri yıla göre süz, ara ve ☆ ile kaydet.",
    date: "Resmî Gazete", number: "RG sayısı", office: "Tebliğ grubu", source: "GİB'de tebliğ metnini aç ↗",
    disclaimer: "Özet, tebliğin yayımlandığı tarihteki düzenlemeyi yansıtır. Sonraki değişiklikler ve güncel hadler için GİB'deki metne bakınız.",
  },
  rehber: {
    catalog: "rehberler.sbr", title: "Rehber ve Broşürler", noun: "yayın", Noun: "Yayın", mark: "Yayını kaydet",
    info: "Kanuna dokun; GİB rehber ve broşürlerinin kapsamlı özetini oku, yıla göre süz, ara ve ☆ ile kaydet; tam metin için PDF düğmesi.",
    date: "Yayın tarihi", number: "Yayın no", office: "Tür", source: "GİB'de yayının PDF'ini aç ↗",
    disclaimer: "Özet, GİB yayınının yayım tarihindeki hâline dayanır. Tam metin için PDF düğmesini, sonraki değişiklikler için güncel mevzuatı kullanınız.",
  },
};

function readingUrl(name) {
  return (CONFIG.reading && CONFIG.reading[name]) || "data/okuma/" + name;
}

async function loadBook(kind) {
  if (books.has(kind)) return books.get(kind);
  const b = await decodeReading(await fetchBytes(readingUrl(BOOKS[kind].file)), bookKey);
  b.order = [];
  b.chapters.forEach((ch, c) => ch.topics.forEach((t, i) => {
    b.order.push([c, i]);
    let st = null;
    Object.defineProperty(t, "search", {
      get: () => st || (st = normalizeSearch(stripBold([t.title, ...t.blocks.map(blockText)].join(" ")))),
    });
    // Liste satırında gösterilen alt başlık özeti: "Kapsam · Süreler · Cezalar +3".
    const heads = t.blocks.filter((x) => x.type === BLOCK.HEADING).map((x) => stripBold(x.text).trim()).filter(Boolean);
    t.outline = heads.length ? heads.slice(0, 3).join(" · ") + (heads.length > 3 ? `  +${heads.length - 3}` : "") : "";
  }));
  try { S.migrateTopicMarks(kind, b); } catch {}
  books.set(kind, b);
  return b;
}

async function loadCatalog(kind) {
  if (catalogs.has(kind)) return catalogs.get(kind);
  const cat = await decodeReading(await fetchBytes(readingUrl(READING_TEXTS[kind].catalog)), bookKey);
  catalogs.set(kind, cat);
  return cat;
}

async function loadLaw(file) {
  if (laws.has(file)) return laws.get(file);
  const law = await decodeReading(await fetchBytes(readingUrl(file)), bookKey);
  law.years = [...new Set(law.entries.map((e) => e.year))].sort((a, b) => (a === 0) - (b === 0) || b - a);
  for (const e of law.entries) {
    let ms = null;
    Object.defineProperty(e, "meta", {
      get: () => ms || (ms = normalizeSearch(`${e.title} ${e.number} ${e.legislation} ${e.office} ${e.date} ${e.label}`)),
    });
  }
  laws.delete(file);
  while (laws.size >= 2) laws.delete(laws.keys().next().value);
  laws.set(file, law);
  return law;
}

const stripBold = (s) => s.split(BOLD).join("");
const blockText = (b) => (b.type === BLOCK.TABLE ? b.rows.map((r) => r.join(" ")).join(" ") : b.text);

/** Kanunun özet metni arama dizini (kayıt başına bir kez sadeleştirilir; kanun bellekten çıkınca dizin de bırakılır). */
const lawBodyIndex = (law) => bodyIndexOf(law, (e) => normalizeSearch(stripBold(ozelgeBlocks(e).map(blockText).join(" "))));

const ALL = -1;
function pool(section, idSet) {
  const out = [];
  bank.questions.forEach((q, i) => {
    if ((section === ALL || q.section === section) && (!idSet || idSet.has(q.id))) out.push(i);
  });
  return out;
}

/** Rastgele, birbirinden farklı en fazla [count] soru; konu bazında "deste" (bitmeden aynı soru gelmez). */
function draw(section, count, idSet) {
  if (idSet) return shuffle(pool(section, idSet)).slice(0, count);
  const p = pool(section);
  if (!p.length) return [];
  const picked = new Set();
  while (picked.size < Math.min(count, p.length)) {
    let deck = decks.get(section);
    if (!deck || !deck.length) decks.set(section, (deck = shuffle(p.slice())));
    picked.add(deck.shift());
  }
  return [...picked];
}

/** Tek Soru: önce hiç çözülmemiş sorulardan rastgele biri; hepsi çözülmüşse konu destesinden. */
function drawSingle(section) {
  const fresh = pool(section).filter((i) => !S.isAnswered(bank.questions[i].id));
  return fresh.length ? [fresh[Math.floor(Math.random() * fresh.length)]] : draw(section, 1);
}
const singleKey = (section) => (section === ALL ? "*" : bank.sections[section]);

function selectedSection() {
  const i = bank.sections.indexOf(S.prefs.sectionName);
  return i >= 0 ? i : ALL;
}
const sectionLabel = (s) => (s === ALL ? "Tüm Konular" : bank.sections[s]);

// ================================================================ servis çalışanı (çevrimdışı) ve güncelleme

// Başka bir sekme / pencere veriyi değiştirince (store.js "storage" olayı) açık ana ekran yenilenir.
let homeRefresh = null;
S.onExternalChange(() => { try { homeRefresh?.(); } catch {} });

let waitingWorker = null;
// Yeni sürüm indiriliyor (servis çalışanı "installing"): paketler inene kadar "güncel" denmez.
let installingWorker = null;
const updateListeners = new Set();

// Cihaz depolamasına yazılamazsa (dolu / gizli sekme) ilerleme kaybolmasın diye kullanıcı açıkça uyarılır.
S.onSaveStatus((failed) => {
  if (failed) toast("Uyarı: ilerlemen bu cihaza kaydedilemiyor (depolama dolu ya da gizli sekme).");
  updateListeners.forEach((f) => { try { f(); } catch {} });
});

// Çevrimdışı kurulumun durumu (Ayarlar → Çevrimdışı kullanım). Dosyaları servis çalışanı indirir ve ilerlemeyi
// bildirir (sw.js → VR_SW_PROGRESS / VR_SW_FAILED); kurulum yarıda kalırsa sonraki deneme kaldığı yerden sürer.
//   phase: "none" | "installing" (ilk kurulum ya da yeni sürüm) | "repairing" (eksik dosyalar) | "failed"
//   info:  etkin servis çalışanının yanıtı { version, total, cached }; yanıt yoksa null
const offline = { supported: false, phase: "none", done: 0, total: 0, active: false, info: null, retries: 0 };
const OFFLINE_RETRIES = 4;
const notifyUpdateListeners = () => updateListeners.forEach((f) => { try { f(); } catch {} });
let retryOfflineInstall = () => {};

/** Etkin servis çalışanına önbellekteki dosya sayısını sorar ("VR_SW_REPAIR": önce eksikleri indirtir). */
async function queryOffline(type = "VR_SW_STATUS") {
  if (!offline.supported) return null;
  let worker = null;
  try { worker = (await navigator.serviceWorker.getRegistration())?.active || null; } catch {}
  offline.active = !!worker;
  if (!worker) return (offline.info = null);
  const answer = await new Promise((resolve) => {
    const channel = new MessageChannel();
    // Eski sürümün servis çalışanı bu soruyu tanımaz: yanıt gelmezse "bilinmiyor" sayılır.
    const timer = setTimeout(() => resolve(null), type === "VR_SW_REPAIR" ? 15 * 60 * 1000 : 4000);
    channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
    try { worker.postMessage({ type }, [channel.port2]); } catch { clearTimeout(timer); resolve(null); }
  });
  offline.info = answer && answer.total > 0 ? answer : null;
  return offline.info;
}

function registerServiceWorker() {
  // Windows uygulamasında dosyalar zaten bilgisayardadır; yeni sürüm kurulum dosyasıyla gelir.
  if (P.isDesktop || !("serviceWorker" in navigator)) return;
  offline.supported = true;
  const watched = new WeakSet();
  let retryTimer = null;

  const failed = () => {
    offline.phase = "failed";
    // Kurulum yarıda kaldı (zayıf bağlantı): inen dosyalar önbellekte durur, yeniden deneme kaldığı yerden sürer.
    if (offline.retries < OFFLINE_RETRIES && navigator.onLine !== false && !retryTimer) {
      retryTimer = setTimeout(() => { retryTimer = null; offline.retries++; register(true); }, 20000 * (offline.retries + 1));
    }
  };

  const found = (w) => {
    if (!w || watched.has(w)) return;
    watched.add(w);
    let wasInstalling = w.state === "installing";
    const check = () => {
      if (w.state === "installing") offline.phase = "installing";
      else if (wasInstalling) {
        if (w.state === "redundant") failed();
        else { offline.phase = "none"; offline.retries = 0; }
      }
      wasInstalling = w.state === "installing";
      // Güncelleme bildirimi: ilk kurulumda (henüz denetleyici yokken) güncelleme sayılmaz.
      if (navigator.serviceWorker.controller) {
        if (w.state === "installing") installingWorker = w;
        else if (installingWorker === w) installingWorker = null; // kuruldu ya da başarısız oldu (redundant)
        if (w.state === "installed") waitingWorker = w;
      }
      notifyUpdateListeners();
      if (w.state === "activated") queryOffline().then(notifyUpdateListeners);
    };
    w.addEventListener("statechange", check);
    check();
  };

  const register = (again = false) => navigator.serviceWorker.register("sw.js").then((reg) => {
    // Sayfa açıldığında kurulum sürüyor olabilir ("updatefound" çoktan geçmiştir): o da izlenir.
    found(reg.installing);
    found(reg.waiting);
    if (!watched.has(reg)) {
      watched.add(reg);
      reg.addEventListener("updatefound", () => found(reg.installing));
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    }
    // Yeniden denemede: yarıda kalan bir güncelleme varsa yeniden başlatılır (ilk kurulumu register kendisi başlatır).
    if (again) reg.update().catch(() => {});
  }).catch(() => {
    offline.phase = "failed";
    notifyUpdateListeners();
  });
  retryOfflineInstall = () => { clearTimeout(retryTimer); retryTimer = null; offline.retries = 0; return register(true); };

  navigator.serviceWorker.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (d.type === "VR_SW_PROGRESS") {
      offline.done = d.done;
      offline.total = d.total;
      if (d.done < d.total) offline.phase = d.reason === "repair" ? "repairing" : "installing";
      else if (offline.phase === "repairing") offline.phase = "none";
    } else if (d.type === "VR_SW_FAILED") {
      offline.done = d.done;
      offline.total = d.total;
      if (d.reason === "repair") offline.phase = "none";
      else failed();
    } else return;
    notifyUpdateListeners();
  });
  // Bağlantı geri gelince yarıda kalan kurulum beklemeden sürdürülür.
  window.addEventListener("online", () => { if (offline.phase === "failed") retryOfflineInstall(); });
  register();
  queryOffline().then(notifyUpdateListeners);
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading || !waitingWorker) return;
    reloading = true;
    location.reload();
  });
}

function applyUpdate() {
  if (waitingWorker) waitingWorker.postMessage("SKIP_WAITING");
  else location.reload();
}

/** Ayarlar → Çevrimdışı kullanım satırının alt yazısı. */
function offlineSub() {
  if (!offline.supported) return "Bu tarayıcıda desteklenmiyor";
  const n = offline.info;
  const busy = offline.phase === "installing" || offline.phase === "repairing";
  const progress = offline.total ? ` ${offline.done}/${offline.total} dosya` : "";
  if (n && n.cached >= n.total) return offline.phase === "installing" ? `Hazır • yeni sürüm indiriliyor${progress}` : `Hazır • ${n.total} dosya bu cihazda`;
  if (busy) return `İndiriliyor…${progress}`;
  if (n) return `Eksik: ${n.total - n.cached} dosya • dokun, tamamla`;
  if (offline.phase === "failed") return "İndirme yarıda kaldı • dokun, sürdür";
  return offline.active ? "Hazır" : "Hazırlanıyor…";
}

/** Ayarlar → Çevrimdışı kullanım: durumu açıklar; eksik dosya ya da yarıda kalmış kurulum varsa indirmeyi sürdürür. */
async function offlineMenu() {
  const title = "Çevrimdışı kullanım";
  if (!offline.supported) {
    return void dialog({ title, body: "Bu tarayıcı uygulama dosyalarını cihazda saklamayı desteklemiyor; uygulama yalnızca internet varken açılır. Safari ya da Chrome'un güncel bir sürümünü kullan (gizli sekmede de saklanamaz)." });
  }
  await queryOffline();
  notifyUpdateListeners();
  const n = offline.info;
  if (n ? n.cached >= n.total : offline.active) {
    return void dialog({ title, body: h("p", { style: "white-space:pre-wrap", text:
      "Uygulama bu cihazda internetsiz çalışmaya hazır" + (n ? `: ${n.total} dosyanın tamamı cihazda (sürüm ${n.version}).` : ".") +
      (offline.phase === "installing" ? "\n\nYeni sürüm arka planda indiriliyor; bitince ana sayfada Güncelle düğmesi çıkar." : "") +
      "\n\nTarayıcının site verilerini silersen dosyalar yeniden indirilir; ilerlemeni korumak için Ayarlar → İlerlemeyi yedekle'yi kullan." }) });
  }
  if (navigator.onLine === false) return void toast("İnternet bağlantısı yok");
  if (n) {
    // Etkin sürümün dosyalarından bir kısmını tarayıcı silmiş (depolama baskısı): eksikler yeniden indirilir.
    toast("Eksik dosyalar indiriliyor…");
    const after = await queryOffline("VR_SW_REPAIR");
    notifyUpdateListeners();
    return void dialog({ title, body: after && after.cached >= after.total
      ? `Eksik dosyalar indirildi; uygulama internetsiz çalışmaya hazır (${after.total} dosya).`
      : "Dosyaların bir kısmı indirilemedi. İnternet bağlantını denetleyip yeniden dene; inen dosyalar saklanır, indirme kaldığı yerden sürer." });
  }
  // Henüz etkin sürüm yok: ilk kurulum sürüyor ya da yarıda kalmış.
  if (offline.phase !== "installing") retryOfflineInstall();
  dialog({ title, body: h("p", { style: "white-space:pre-wrap", text:
    "Uygulama dosyaları bu cihaza indiriliyor" + (offline.total ? ` (${offline.done}/${offline.total} dosya)` : "") + ". İndirme bitince uygulama internetsiz de açılır; " +
    "bu sırada kullanmaya devam edebilirsin.\n\nBağlantı kesilirse indirme yarıda kalır ve bağlantı gelince kaldığı yerden sürer." }) });
}

// Android'de "ana ekrana ekle" istemi
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
});

function showInstallHelp() {
  if (installPrompt) {
    installPrompt.prompt();
    installPrompt = null;
    return;
  }
  dialog({ title: "Ana ekrana ekleme", body: installSteps() });
}

function installSteps() {
  const share = h("span", { class: "share-ic" });
  share.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
    '<path d="M12 3v12M7 8l5-5 5 5"/><rect x="4" y="11" width="16" height="10" rx="2"/></svg>';
  const step = (n, ...kids) => h("div", { class: "install-step" }, h("div", { class: "n", text: String(n) }), h("div", null, ...kids));
  if (isIOS()) {
    return h("div", null,
      step(1, "Bu sayfayı ", h("b", { text: "Safari" }), " ile açın."),
      step(2, "Alttaki ", h("b", null, "Paylaş ", share), " düğmesine dokunun. Görünmüyorsa önce sağ alttaki ", h("b", { text: "•••" }), " düğmesine, sonra Paylaş'a dokunun."),
      step(3, "Listeyi kaydırıp ", h("b", { text: "Ana Ekrana Ekle" }), "'yi seçin, sonra ", h("b", { text: "Ekle" }), "'ye dokunun."),
      step(4, "Ana ekranda beliren ", h("b", { text: "VERGİ ROTASI 6" }), " simgesiyle açın ve etkinleştirmeyi orada yapın."));
  }
  return h("div", null,
    step(1, "Tarayıcı menüsünü (⋮) açın."),
    step(2, h("b", { text: "Ana ekrana ekle" }), " ya da ", h("b", { text: "Uygulamayı yükle" }), "'yi seçin."),
    step(3, "Ana ekrandaki simgeyle açın."));
}

// ================================================================ geniş ekran: sol menü ve klavye kısayolları
// Bilgisayarda (Windows uygulaması ya da fareli, en az 900 px genişlikte tarayıcı penceresi) bölümler soldaki menüde durur; telefonda
// ve tablette görünmez. Kısayollar: Ctrl+1…9 (tarayıcıda Alt+1…9; Ctrl+rakam sekme değiştirir) ve Ctrl/Alt+Y·P·R bölümler, Ctrl+F arama, Esc geri, F1 kısayol listesi; ekrandaki
// düğmelerin kısayolları data-key niteliğindedir (ör. şıklar "a 1", Cevapla "enter").

const wideQuery = window.matchMedia("(min-width: 900px)");
const finePointer = window.matchMedia("(pointer: fine)");
function applyWide() {
  document.documentElement.classList.toggle("wide", wideQuery.matches && (P.isDesktop || finePointer.matches));
}
wideQuery.addEventListener?.("change", applyWide);
applyWide();

let sideNav = null;
let navActive = "home";

/** Ekran açılınca sol menüde kendi bölümünü işaretler (menüden ya da ana sayfa kartından açılmış olsun). */
function navMark(id) {
  navActive = id;
}

/** Ana sayfanın üstüne açılan bölüm: geri ana sayfaya döner. */
function openNav(entry) {
  const depth = stack.length;
  stack.length = 0;
  stack.push(homeScreen, entry);
  // Geçmiş de iki kayıt derinliğinde kalır (ana sayfa + bölüm): geri tuşu bir kez ana sayfaya döner.
  if (depth <= 1) history.pushState({ n: 2 }, "");
  else if (depth === 2) history.replaceState({ n: 2 }, "");
  else rewindHistory(depth - 2, () => history.replaceState({ n: 2 }, ""));
  mount(entry);
}
function toHome() {
  navActive = "home";
  if (stack.length !== 1 || stack[0] !== homeScreen) resetTo(homeScreen);
  else paintSideNav();
}

const NAV = [
  // 6.0: "VERGİ ROTASI" başlığından sonra dört ana sütun önce gelir: Soru Bankası, Konu Anlatımı, Hızlı Tekrar, Sınav Odaklı Rehber.
  { id: "bank", ic: "📚", title: "Soru Bankası", run: () => { toHome(); questionBankMenu(); } },
  { id: "lesson", key: "5", ic: "🎓", title: "Konu Anlatımı", run: () => { const st = { kind: "lesson" }; openNav(() => reviewScreen(st)); } },
  { id: "review", key: "6", ic: "⚡", title: "Hızlı Tekrar", run: () => { const st = { kind: "review" }; openNav(() => reviewScreen(st)); } },
  { id: "examguide", key: "G", ic: "📘", title: "Sınav Odaklı Rehber", run: () => { const st = { kind: "examguide" }; openNav(() => reviewScreen(st)); } },
  null,
  { id: "home", key: "1", ic: "🏠", title: "Ana Sayfa", run: toHome },
  { id: "single", key: "2", ic: "🎯", title: "Tek Soru", run: () => openNav(() => quizScreen({ mode: "single", section: selectedSection() })) },
  { id: "test", key: "3", ic: "📝", title: "10 Soruluk Test", run: () => startQuiz({ mode: "test", section: selectedSection(), source: "all", count: 10, seconds: 0 }, openNav) },
  { id: "exam", key: "4", ic: "🏆", title: "Deneme Sınavı", run: () => { toHome(); showExamSetup(); } },
  { id: "ozelge", key: "7", ic: "⚖️", title: "Özelgeler", run: () => openNav(() => ozelgeLawsScreen("ozelge")) },
  { id: "teblig", key: "8", ic: "📜", title: "Tebliğler", run: () => openNav(() => ozelgeLawsScreen("teblig")) },
  { id: "game", key: "9", ic: "🎮", title: "Soru Oyunu", run: () => openNav(gameScreen) },
  { id: "traps", key: "0", ic: "🃏", title: "Tuzak Kartları", run: () => openNav(() => trapHubScreen()) },
  { id: "myths", key: "Y", ic: "💡", title: "Doğru Bilinen Yanlışlar", run: () => { const st = { kind: "myths" }; openNav(() => reviewScreen(st)); } },
  { id: "examtraps", key: "T", ic: "⚠️", title: "Sınav Tuzakları", run: () => { const st = { kind: "examtraps" }; openNav(() => reviewScreen(st)); } },
  { id: "infonote", key: "N", ic: "🗒️", title: "Bilgi Notu", run: () => { const st = { kind: "infonote" }; openNav(() => reviewScreen(st)); } },
  { id: "params", key: "P", ic: "📊", title: "Güncel Parametre Tablosu", run: () => { const st = { kind: "params" }; openNav(() => reviewScreen(st)); } },
  { id: "rehber", key: "R", ic: "🧭", title: "Rehber ve Broşürler", run: () => openNav(() => ozelgeLawsScreen("rehber")) },
  null,
  { id: "search", key: "F", ic: "🔍", title: "Soru Ara", run: () => openNav(searchScreen) },
  { id: "custom", ic: "⏱️", title: "Özel Test", run: () => { toHome(); showTestSetup(selectedSection(), "all"); } },
  { id: "wrong", ic: "❌", title: "Yanlışlarım", run: () => { toHome(); showTestSetup(selectedSection(), "wrong"); } },
  { id: "saved", ic: "🔖", title: "Kaydettiklerim", run: () => openNav(savedScreen) },
  { id: "stats", ic: "📊", title: "İstatistikler", run: () => openNav(statsScreen) },
  null,
  { id: "settings", ic: "⚙️", title: "Ayarlar", run: () => openNav(settingsScreen) },
  { id: "keys", ic: "⌨️", title: "Klavye kısayolları", hint: "F1", run: showShortcuts },
  { id: "fullscreen", ic: "⛶", title: "Tam ekran", hint: "F11", run: () => toggleFullscreen() },
  { id: "hidenav", ic: "◀", title: "Menüyü gizle", hint: "Ctrl B", run: () => setNavHidden(true) },
  { id: "tour", ic: "🧭", title: "Uygulama turu", run: () => { toHome(); setTimeout(() => startTour(), 400); } },
  { id: "about", ic: "ℹ️", title: "Hakkında", run: showAbout },
];

/** Sol menüyü gizler / gösterir (tercih saklanır; Ctrl+B ya da sol alttaki ☰). */
function setNavHidden(on) {
  S.prefs.navHidden = on;
  document.documentElement.classList.toggle("nav-hidden", on);
  if (on) toast("Menü gizlendi. Geri açmak için sol alttaki ☰ düğmesi ya da Ctrl+B.");
}
async function toggleFullscreen() {
  try {
    const on = await P.toggleFullscreen();
    if (on) toast("Tam ekran. Çıkmak için F11.");
  } catch (e) {
    toast(e.message || "Tam ekran açılamadı.");
  }
}

/** Menüden bölüm açar: süren test / oyun varsa önce çıkış onayı alınır; sorular yüklenmemişse beklenir. */
async function runNav(item) {
  if (document.querySelector(".overlay")) return;
  const start = async () => {
    const here = stillHere();
    try {
      await loadBank();
    } catch (e) {
      return void toast("Sorular yüklenemedi. " + (e.message || ""));
    }
    if (here()) item.run();
  };
  if (!current?.leave?.(start)) start();
}

/** Bölüm kısayolunun değiştirici tuşu: tarayıcı Ctrl+1…9'u sekmeler için ayırır, orada Alt kullanılır. */
const NAV_MOD = P.isDesktop ? "Ctrl" : "Alt";
/** Harfli bölüm kısayolları (Doğru Bilinen Yanlışlar, Parametre Tablosu, Rehber ve Broşürler). */
const LETTER_NAV = ["y", "p", "r", "t", "n", "g"];

function paintSideNav() {
  document.documentElement.classList.toggle("nav-on", !!bookKey);
  if (!bookKey) return;
  if (stack.length === 1 && stack[0] === homeScreen) navActive = "home";
  if (!sideNav) {
    sideNav = h("nav", { class: "sidenav", "aria-label": "Bölümler" },
      h("div", { class: "nav-brand" }, logoImg("nav-logo"), h("div", null, h("b", { text: "VERGİ ROTASI" }), h("span", { text: "Sınava giden yolda rehberin" })),
        h("button", { class: "nav-hide", title: "Menüyü gizle (Ctrl+B)", "aria-label": "Menüyü gizle", onclick: () => setNavHidden(true) }, "«")),
      NAV.map((item) => item ? h("button", { class: "nav-item", "data-nav": item.id, onclick: () => runNav(item) },
        h("span", { class: "ic", text: item.ic }), h("span", { class: "grow", text: item.title }),
        item.key || item.hint ? h("kbd", { text: item.hint || (item.key === "F" ? "Ctrl F" : `${NAV_MOD} ${item.key}`) }) : null) : h("hr")));
    document.body.prepend(sideNav);
    document.body.append(h("button", { class: "nav-show", title: "Menüyü göster (Ctrl+B)", "aria-label": "Menüyü göster", onclick: () => setNavHidden(false) }, "☰"));
    document.documentElement.classList.toggle("nav-hidden", S.prefs.navHidden);
  }
  sideNav.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("on", b.dataset.nav === navActive));
}

function showAbout() {
  dialog({
    title: "Hakkında",
    body: h("div", { class: "about" }, logoImg(), h("h3", { text: "VERGİ ROTASI" }),
      h("div", { class: "ver", text: `Sürüm: ${CONFIG.appVersion || CONFIG.version}` }),
      h("p", { text: "Gelir İdaresi Başkanlığı meslekte yükselme sınavlarına hazırlık amacıyla, Vergi Rotası-Soru Bankası, Konu Anlatımı, Hızlı Tekrar, Sınav Tuzakları, Doğru Bilinen Yanlışlar, Sınav Odaklı Rehber kitapları, Tuzak Kartları, Bilgi Notu, Güncel Parametre Tablosu, GİB rehber ve broşürleri ile Genel Uygulama Tebliği, Tebliğ ve Özelge özetlerinden oluşmaktadır." }),
      h("p", { text: "Tüm hakları saklıdır." }), h("p", { class: "muted small", text: "Kart resimleri: Microsoft Fluent Emoji (MIT lisansı)." })),
  });
}

/** Soru Bankası kısayolu (alttaki hızlı menü): soru çözme bölümleri. */
async function questionBankMenu() {
  const sec = selectedSection();
  const items = [
    [{ title: "Tek Soru", sub: "Çözmediğin sorular, kaldığın yerden", icon: "🎯", color: "single" }, () => go(() => quizScreen({ mode: "single", section: sec }))],
    [{ title: "10 Soruluk Test", sub: "Cevaplar test sonunda", icon: "📝", color: "test" }, () => startQuiz({ mode: "test", section: sec, source: "all", count: 10, seconds: 0 })],
    [{ title: "Deneme Sınavı", sub: "100 soruluk denemeler", icon: "🏆", color: "exam" }, () => showExamSetup()],
    [{ title: "Özel Test", sub: "Soru sayısı ve süre seç", icon: "⏱️", color: "custom" }, () => showTestSetup(sec, "all")],
    [{ title: "Yanlışlarım", sub: "Yanlış cevapladığın sorular", icon: "❌", color: "wrongs" }, () => showTestSetup(sec, "wrong")],
    [{ title: "Soru Ara", sub: "Kelime, madde no…", icon: "🔍", color: "stats" }, () => go(searchScreen)],
    [{ title: "Soru Oyunu", sub: "Can Oyunu, 60 Saniye", icon: "🎮", color: "marks" }, () => go(gameScreen)],
    [{ title: "Üstadın Vergi Rotası", sub: S.masterRouteSavedRun() ? `Kaldığın yerden: ${S.masterRouteSavedRun().step + 1}. basamak` : "15 basamaklı kariyer oyunu", icon: "🏆", color: "exam" },
      () => go(() => masterRouteScreen({ resume: !!S.masterRouteSavedRun() }))],
  ];
  const i = await sheetDialog({ title: "Soru Bankası", icon: "📚", subtitle: sectionLabel(sec), items: items.map((x) => x[0]) });
  if (i != null) items[i][1]();
}

// ================================================================ ilk kurulum turu
// Chrome / Office'teki gibi: ilk açılışta ana ekranın bölümleri sırayla aydınlatılır ve kısaca anlatılır.
// Bir kez gösterilir; Ayarlar → Uygulama turu (bilgisayarda soldaki menü) ile yeniden açılır.

function tourSteps() {
  const wide = document.documentElement.classList.contains("wide") && !S.prefs.navHidden;
  return [
    { ic: "👋", title: "VERGİ ROTASI'na hoş geldin!", text: "Kısa bir turla uygulamayı tanıyalım. İstediğin an “Atla” diyebilirsin; tura daha sonra Ayarlar → Uygulama turu ile yeniden ulaşırsın." },
    { sel: ".home .sq-card", ic: "📚", title: "Çalışılacak Sorular", text: "Soruları tüm konulardan ya da seçtiğin bir kanundan çözersin. “Değiştir”e dokunup konuyu seç; Tek Soru, Test ve Yanlışlarım bu seçime göre gelir." },
    { sel: '.home [data-tile="single"]', ic: "🎯", title: "Tek Soru", text: "Henüz çözmediğin sorular gelir; cevabın doğru mu hemen görür, açıklamayı okursun. Çıkıp geri döndüğünde kaldığın sorudan devam edersin." },
    { sel: '.home [data-tile="exam"]', ic: "🏆", title: "Deneme Sınavı", text: "100 soruluk deneme sınavları. Süreyi seç, sorular arasında ileri geri git; sınav bitince bütün cevapları açıklamalarıyla incele." },
    { sel: ".home .study-card", ic: "🧭", title: "Çalışılacak Konular", text: "24 ana başlıktan birini seçince Konu Anlatımı, Hızlı Tekrar, Özelgeler ve Tebliğler doğrudan o konuyla açılır." },
    { sel: '.home [data-tile="lesson"]', ic: "🎓", title: "Konu Anlatımı ve Hızlı Tekrar", text: "Kitapları oku, içinde ara, ☆ ile kaydet. Okuma ekranındaki 🔊 düğmesiyle konuyu sesli dinle." },
    { sel: '.home [data-tile="wrong"]', ic: "📊", title: "Yanlışlarım ve İstatistikler", text: "Yanlış cevapladığın sorular kendiliğinden Yanlışlarım'a eklenir, doğru cevaplayınca çıkar. İlerlemeni İstatistikler'de izle." },
    { sel: ".home .hero .icon-btn", ic: "⚙️", title: "Ayarlar", text: "Tema, yazı boyutu, okuma sesi, ilerleme yedeği ve Hakkında burada. Cihaz değiştirmeden önce ilerlemeni yedeklemeyi unutma." },
    wide
      ? { sel: ".sidenav", ic: "🖥️", title: "Soldaki menü", text: "Bütün bölümlere buradan geçersin. « ile menüyü gizle (Ctrl+B), F11 ile tam ekran; F1 klavye kısayollarını gösterir." }
      : { sel: ".tabbar", ic: "👇", title: "Alt menü", text: "Ana Sayfa, Kitaplar (24 bölüm), Soru Çöz, Mevzuat ve Ayarlar her an altta. Aşağı kaydırınca gizlenir, yukarı kaydırınca geri gelir. İyi çalışmalar!" },
  ];
}

let tourEl = null;
function startTour() {
  if (tourEl || !document.querySelector(".home .home-content:not(.hidden)")) return;
  const steps = tourSteps();
  let i = 0;
  const hole = h("div", { class: "tour-hole" });
  const ic = h("div", { class: "t-ic" }), title = h("h3"), text = h("p");
  const dots = h("div", { class: "dots" }, steps.map(() => h("i")));
  const skip = h("button", { class: "btn secondary" }, "Atla");
  const nextBtn = h("button", { class: "btn" }, "İleri");
  const card = h("div", { class: "tour-card", role: "dialog", "aria-modal": "true" }, ic, title, text, h("div", { class: "tour-foot" }, dots, skip, nextBtn));
  tourEl = h("div", { class: "tour" }, hole, card);
  const target = () => (steps[i].sel ? document.querySelector(steps[i].sel) : null);
  function place() {
    const t = target();
    const vh = window.innerHeight;
    if (!t) {
      Object.assign(hole.style, { left: "50%", top: "40%", width: "0px", height: "0px", outlineWidth: "0px" });
      card.style.top = `${Math.max(16, vh / 2 - card.offsetHeight / 2)}px`;
      return;
    }
    const r = t.getBoundingClientRect();
    const pad = 6;
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${Math.min(r.height, vh) + pad * 2}px`, outlineWidth: "" });
    const below = r.bottom + pad + 14, ch = card.offsetHeight;
    card.style.top = `${below + ch < vh - 8 ? below : Math.max(8, r.top - pad - 14 - ch)}px`;
  }
  function show() {
    const st = steps[i];
    ic.textContent = st.ic;
    title.textContent = st.title;
    text.textContent = st.text;
    [...dots.children].forEach((d, k) => d.classList.toggle("on", k === i));
    nextBtn.textContent = i === steps.length - 1 ? "Başlayalım" : "İleri";
    skip.classList.toggle("hidden", i === steps.length - 1);
    const t = target();
    if (t && !t.classList.contains("sidenav")) t.scrollIntoView({ block: "center" });
    place();
    nextBtn.focus({ preventScroll: true });
  }
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); }
    else if (e.key === "Enter" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); nextBtn.click(); }
    else if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); e.stopPropagation(); i--; show(); }
  };
  function end() {
    S.prefs.tourDone = true;
    tourEl?.remove();
    tourEl = null;
    window.removeEventListener("resize", place);
    document.removeEventListener("keydown", onKey, true);
  }
  skip.onclick = end;
  nextBtn.onclick = () => { if (++i >= steps.length) { end(); window.scrollTo({ top: 0, behavior: "smooth" }); } else show(); };
  window.addEventListener("resize", place);
  document.addEventListener("keydown", onKey, true);
  document.body.append(tourEl);
  show();
}

function showShortcuts() {
  const rows = [
    [`${NAV_MOD} + 1 … 9, 0`, "Soldaki menüdeki bölümler (Ana Sayfa, Tek Soru, Test, Deneme, Konu Anlatımı… 0: Tuzak Kartları)"],
    [`${NAV_MOD} + Y · P · R`, "Doğru Bilinen Yanlışlar · Güncel Parametre Tablosu · Rehber ve Broşürler"],
    ["Ctrl + F", "Soru ara (okuma listelerinde: liste içinde ara)"],
    ["Esc", "Geri / pencereyi kapat"],
    ["A – E  ya da  1 – 5", "Şık seç"],
    ["Enter", "Cevapla / Sonraki soru"],
    ["← / →", "Önceki / sonraki (soru, konu, özelge)"],
    ["K", "Soruyu / konuyu kaydet"],
    ["S", "Sesli okumayı aç / kapat"],
    ["R / J", "Üstadın Vergi Rotası: Uzlaşma Komisyonu rozeti"],
    ["Esc / Q", "Üstadın Vergi Rotası: puanı al ve çekil"],
    ["Enter / Boşluk", "Üstadın Vergi Rotası: sonraki basamak"],
    ["P", "Sesli okumayı duraklat / sürdür"],
    ["Enter / Boşluk", "Tuzak Kartları: kartı çevir, sonra Biliyordum"],
    ["1 / B  ·  2 / T", "Tuzak Kartları: Biliyordum · Tekrar sor"],
    ["G", "Tuzak Kartları: konuya git (Konu Anlatımı)"],
    ["F11", "Tam ekran aç / kapat"],
    ["Ctrl + B", "Soldaki menüyü gizle / göster"],
    ["F1", "Bu liste"],
  ];
  dialog({
    title: "Klavye kısayolları",
    body: h("table", { class: "keys" }, rows.map(([k, d]) => h("tr", null, h("td", null, h("kbd", { text: k })), h("td", { text: d })))),
  });
}

// Odak fareyle / dokunarak mı kondu? Fareyle bir şıkka tıklayınca tarayıcı odağı orada bırakır; o durumda Enter eskisi
// gibi "Sonraki"dir. Tab ile gelinen düğmede ise Enter ve Boşluk o düğmeye basar (bkz. aşağıdaki keydown).
let pointerFocus = false;
document.addEventListener("pointerdown", () => { pointerFocus = true; }, true);

document.addEventListener("keydown", (e) => {
  if (e.key === "Tab") pointerFocus = false;
  if (!bookKey || document.querySelector(".overlay")) return;
  const k = e.key === " " ? "space" : e.key.toLowerCase();
  if (e.key === "F1") {
    e.preventDefault();
    return void showShortcuts();
  }
  if (e.key === "F11" && document.documentElement.classList.contains("wide")) {
    e.preventDefault();
    return void toggleFullscreen();
  }
  if (e.ctrlKey && !e.altKey && !e.shiftKey && k === "b" && document.documentElement.classList.contains("wide")) {
    e.preventDefault();
    return void setNavHidden(!S.prefs.navHidden);
  }
  // Bölümler: Ctrl ya da Alt + 1…9 (ikisi de her yerde çalışır).
  if ((e.ctrlKey !== e.altKey) && !e.shiftKey && /^[0-9]$/.test(k)) {
    e.preventDefault();
    return void runNav(NAV.find((x) => x?.key === k));
  }
  // Yeni bölümler: Alt + Y / P / R (Windows uygulamasında Ctrl de; tarayıcıda Ctrl+P yazdır, Ctrl+R yenile olduğundan yalnız Alt).
  if (!e.shiftKey && !e.metaKey && (e.altKey !== e.ctrlKey) && (e.altKey || P.isDesktop) && LETTER_NAV.includes(k)
      && !(e.ctrlKey && e.target.closest?.("input, textarea, select"))) {
    e.preventDefault();
    return void runNav(NAV.find((x) => x?.key === k.toUpperCase()));
  }
  if (e.ctrlKey && !e.altKey && !e.shiftKey) {
    if (k === "f") {
      e.preventDefault();
      const input = root.querySelector('input[type="search"]');
      if (input?.offsetParent) input.focus();
      else runNav(NAV.find((x) => x?.id === "search"));
    }
    return;
  }
  if (e.ctrlKey || e.metaKey || (e.altKey && k !== "arrowleft")) return;
  if (e.target.closest?.("input, textarea, select")) {
    if (k === "escape") e.target.blur();
    return;
  }
  if (k === "escape" || k === "backspace" || (e.altKey && k === "arrowleft")) {
    if (stack.length > 1) {
      e.preventDefault();
      back();
    }
    return;
  }
  if (k === "enter" || k === "space") {
    // Basılı tutulan tuş soruları peş peşe boş geçmesin.
    if (e.repeat) return void e.preventDefault();
    // Klavyeyle odaklanılan düğmeye tarayıcı kendisi basar; kısayol (ör. "Sonraki") çalışırsa soru boş geçilirdi.
    // Zaten seçili şıkta Enter seçimi kaldırmaz, sonraki adıma geçer.
    const focused = e.target.closest?.("button, a[href], summary, [role=button]");
    if (focused && !pointerFocus && !(k === "enter" && focused.matches(".option[aria-pressed=true]"))) return;
  }
  const target = [...root.querySelectorAll("[data-key]")].find((el) =>
    el.dataset.key.split(" ").includes(k) && !el.disabled && el.offsetParent !== null);
  if (target) {
    e.preventDefault();
    target.click();
  }
});

let desktopBackupStarted = false;
function startDesktopBackup() {
  if (desktopBackupStarted || !P.isDesktop) return;
  desktopBackupStarted = true;
  P.startAutoBackup(() => S.exportBackup({ includeIssued: true }));
}

// ================================================================ açılış

async function boot() {
  applyTextScale();
  applyTheme();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);
  registerServiceWorker();
  let act = null;
  try {
    act = await S.activation();
  } catch {}
  // Tarayıcıdan verileri (cihaz kodu, etkinleştirme, istatistikler) kendiliğinden silmemesi istenir.
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  if (act) {
    bookKey = act.key;
    startDesktopBackup();
    resetTo(homeScreen);
  } else if (isIOS() && !isStandalone()) {
    // iPhone'da etkinleştirme yalnızca ana ekrandaki uygulamada yapılır: Safari sekmesinin (özellikle
    // Özel/gizli sekmenin) verileri silinebilir ve ana ekran uygulamasından ayrı tutulur; cihaz kodu değişir.
    resetTo(installScreen);
  } else {
    resetTo(activationScreen);
  }
}

// ================================================================ kurulum rehberi (iPhone, Safari içinde)

function installScreen() {
  const logo = logoImg("logo big");
  onLongPress(logo, openOwner);
  const el = h("div", { class: "screen" },
    h("div", { class: "act-head" }, logo, h("h1", { text: "VERGİ ROTASI" }),
      h("div", { class: "muted", text: "Sınava giden yolda rehberin" })),
    h("div", { class: "card step" },
      h("div", { class: "step-title" }, h("i", { text: "!" }), "Önce ana ekrana ekleyin"),
      h("p", { class: "muted small", text: "Uygulama App Store'dan değil, bu sayfadan kurulur. Ücretsizdir, internet olmadan da çalışır." }),
      installSteps()),
    h("div", { class: "card step" },
      h("div", { class: "step-title" }, h("i", { text: "i" }), "Neden?"),
      h("p", { class: "muted small", text: "Etkinleştirme yalnızca ana ekrandaki uygulamada yapılabilir. Safari sekmesinde, özellikle Özel (gizli) sekmede, kayıtlar silinebilir: cihaz kodu değişir, onay kodu geçersiz kalır, istatistikleriniz kaybolur. Ana ekrandaki uygulamada bunlar kalıcıdır." }),
      h("p", { class: "muted small", text: "Adres çubuğunda \"Özel\" yazıyorsa: sağ alttaki sekmeler düğmesine dokunun, \"Özel\" yerine normal sekme grubunu seçin ve bu adresi orada açın." })));
  return { el };
}

// ================================================================ etkinleştirme

function activationScreen() {
  const d = S.draft();
  const surname = h("input", { autocomplete: "family-name", autocapitalize: "characters", placeholder: "Soyadınız" });
  const phone = h("input", { type: "tel", inputmode: "numeric", autocomplete: "tel-national", placeholder: "5XX XXX XX XX" });
  // Onay kodu 128 karakterdir (8'erli 16 grup); elle yazılmaz, gelen mesajın tamamı yapıştırılır.
  const code = h("textarea", { class: "code-input", rows: "5", autocapitalize: "off", autocomplete: "off", autocorrect: "off", spellcheck: "false",
    placeholder: "Gelen mesajı buraya yapıştırın", "aria-label": "Onay kodu", enterkeyhint: "done" });
  surname.value = d.surname;
  phone.value = d.phone;
  const error = h("div", { class: "error hidden", role: "alert" });
  // Eski onay kodları (VR6 ve öncesi) geçersizdir. Bu cihazda eski kuşaktan bir kayıt varsa (6.3 bağımsız uygulamadır:
  // yeni adreste / yeni kurulumda olmaz; yalnızca aynı depolamayı paylaşan eski bir kurulumdan kalmış olabilir)
  // bilgiler hazır gelir ve neden yeniden kod istendiği açıklanır.
  const renewal = S.renewalInfo();
  if (renewal) {
    if (!surname.value) surname.value = renewal.surname;
    if (!phone.value) phone.value = renewal.phone;
    error.textContent = "VERGİ ROTASI 6 için yeni onay kodu gerekiyor; önceki (kısa) onay kodları bu sürümde geçerli değil. Bilgilerinizi denetleyip talebi gönderin. İlerlemeniz ve kayıtlarınız duruyor.";
    error.classList.remove("hidden");
  }
  const deviceBox = h("button", { class: "device-code", type: "button" }, h("span", { class: "muted small", text: "Bu cihazın cihaz kodu (dokunarak kopyalayın)" }), h("b", { text: "…" }));
  const activateBtn = h("button", { class: "btn" }, "Etkinleştir");
  let device = "";

  S.deviceCode().then((c) => {
    device = c;
    deviceBox.querySelector("b").textContent = c;
  });
  deviceBox.onclick = async () => { if (device && (await copyText(device))) toast("Cihaz kodu kopyalandı"); };

  // Mesajın tamamı yapıştırılınca içindeki kod bulunur ve kutuda yalnızca kod (8'erli gruplarla) kalır; böylece
  // kullanıcı kodun tanındığını görür. Tam kod bulunamadıysa yazılana dokunulmaz.
  const tidyCode = () => {
    const found = A.extractCode(code.value);
    if (found.length !== A.CODE_CHARS) return;
    const pretty = A.formatCode(found, A.CODE_GROUP);
    if (code.value !== pretty) code.value = pretty;
  };
  code.addEventListener("input", tidyCode);
  const pasteCode = async () => {
    try {
      code.value = await navigator.clipboard.readText();
      tidyCode();
      if (A.extractCode(code.value).length !== A.CODE_CHARS) toast("Panoda onay kodu bulunamadı. Gelen mesajı kopyalayıp tekrar deneyin.");
    } catch {
      toast("Pano okunamadı; kutuya basılı tutup Yapıştır'ı seçin.");
      code.focus();
    }
  };

  const showError = (msg, field) => {
    error.textContent = msg;
    error.classList.remove("hidden");
    if (field) { animate(field, "shake"); field.focus(); }
  };
  const valid = () => {
    const s = A.normalizeSurname(surname.value);
    if (s.length < 2) return showError("Lütfen soyadınızı yazın.", surname), null;
    const p = A.normalizePhone(phone.value);
    if (!p) return showError("Telefon numarasını başında 0 olmadan 10 hane olarak yazın (5XX XXX XX XX).", phone), null;
    error.classList.add("hidden");
    S.saveDraft(surname.value, phone.value);
    return { s, p };
  };

  const send = async () => {
    const v = valid();
    if (!v || !device) return;
    S.saveLastRequest({ surname: v.s, phone: v.p, device });
    const message = `VERGİ ROTASI ${A.REQUEST_MARKER} etkinleştirme talebi\nSoyad: ${v.s}\nTelefon: ${v.p}\nCihaz kodu: ${device}` +
      (P.isDesktop ? "\nCihaz türü: Windows bilgisayar" : "");
    const wa = String(CONFIG.whatsapp || "").replace(/\D/g, "");
    if (wa) {
      P.openExternal(`https://wa.me/${wa}?text=${encodeURIComponent(message)}`);
    } else if (navigator.share) {
      navigator.share({ text: message }).catch(() => {});
    } else if (await copyText(message)) {
      toast("Talep metni kopyalandı");
    }
  };

  // Etkinleştirme bu cihazda yapılır: imzalı onay kodu config.js'teki açık anahtarla doğrulanır ve içerik anahtarı
  // kodun içinden çıkar. Sunucuya istek gitmez; internet gerekmez (Windows uygulamasında da böyledir).
  const activate = async () => {
    const v = valid();
    if (!v || !device) return;
    const configError = () => showError("Uygulama eksik kurulmuş: onay kodunu doğrulayan anahtar bulunamadı. " +
      "Uygulamayı güncelleyin; sorun sürerse bize bildirin.", null);
    const pub = typeof CONFIG.signPub === "string" ? CONFIG.signPub.trim() : "";
    if (!pub) return configError();
    const raw = A.extractCode(code.value);
    if (!raw) return showError("Lütfen onay kodunu girin: gelen mesajı kopyalayıp buraya yapıştırın.", code);
    if (raw.length !== A.CODE_CHARS) {
      return showError("Onay kodu eksik ya da fazla görünüyor. Kod uzundur; elle yazmayın, gelen mesajın tamamını kopyalayıp buraya yapıştırın.", code);
    }
    activateBtn.disabled = true;
    activateBtn.textContent = "Kontrol ediliyor…";
    try {
      let keyBytes;
      try {
        keyBytes = await A.verifyCode(pub, v.s, v.p, device, raw);
      } catch (e) {
        console.warn("Onay kodu doğrulanamadı:", e);
        return configError();
      }
      if (!keyBytes) return explainBadCode(v);
      // Kayıt hatası ayrı ele alınır: kod doğru ama cihaza yazılamıyorsa "Etkinleştirildi" denmez (yoksa sonraki
      // açılışta yeniden kod istenirdi).
      let key;
      try {
        key = await S.saveActivation({ surname: v.s, phone: v.p }, keyBytes);
      } catch (e) {
        console.warn("Etkinleştirme kaydedilemedi:", e);
        return showError("Onay kodu doğru, ancak etkinleştirme bu cihaza kaydedilemedi: cihaz depolaması dolu ya da gizli (özel) sekme açık. " +
          "Cihazda yer açın, sayfayı normal sekmede / ana ekrandaki uygulamada açın ve aynı kodla yeniden deneyin.", null);
      }
      bookKey = key;
      startDesktopBackup();
      bank = null;
      exams = null;
      if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
      toast("Etkinleştirildi! İyi çalışmalar 🎉");
      resetTo(homeScreen);
    } finally {
      activateBtn.disabled = false;
      activateBtn.textContent = "Etkinleştir";
    }
  };
  activateBtn.onclick = activate;
  // Klavyeyle: onay kodu kutusunda Enter "Etkinleştir" demektir (kodda satır sonu olmaz).
  code.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !activateBtn.disabled) { e.preventDefault(); activate(); } });

  // Kod reddedildi (imza bu soyad + telefon + cihaz kodu için tutmuyor). En sık sebep, talebin başka bir yerden
  // (ör. Safari'den, uygulama ana ekrana eklenmeden önce) gönderilmiş olması: iPhone ana ekran uygulamasının verilerini
  // Safari'den ayrı tuttuğu için oradaki cihaz kodu farklıdır. Kodun kimin için üretildiği koddan okunamaz; bu
  // ekrandan gönderilen son talep (S.lastRequest) ile karşılaştırıp sebebi açıkça söyleriz.
  const BAD_CODE = "Onay kodu bu soyad, telefon ve cihaz için geçerli değil. Mesajın tamamını kopyalayıp yapıştırdığınızdan emin olun.";
  const explainBadCode = (v) => {
    const sent = S.lastRequest();
    let title, text, canResend = true;
    if (sent && sent.device !== device) {
      title = "Talep başka bir cihaz koduyla gönderilmiş";
      text = `Son talebi ${sent.device} cihaz koduyla göndermiştiniz; bu ekranın cihaz kodu ise ${device}. Onay kodu yalnızca talepteki cihaz kodunda çalışır.` +
        (isIOS() ? "\n\nTalebi büyük olasılıkla Safari'den ya da uygulamayı ana ekrana eklemeden önce gönderdiniz. iPhone, ana ekrandaki uygulamanın verilerini Safari'den ayrı tutar." : "") +
        "\n\nLütfen aşağıdaki düğmeyle talebi BURADAN yeniden gönderin ve size gelecek yeni mesajı yine bu ekrana yapıştırın.";
    } else if (sent && (sent.surname !== v.s || sent.phone !== v.p)) {
      title = "Bilgiler talepteki bilgilerle aynı değil";
      canResend = false;
      text = `Talebi şu bilgilerle göndermiştiniz:\nSoyad: ${sent.surname}\nTelefon: ${sent.phone}\n\nŞu an yazılı olan:\nSoyad: ${v.s}\nTelefon: ${v.p}\n\nOnay kodu, talepteki soyad ve telefonla çalışır. Bilgileri düzeltip tekrar deneyin.`;
    } else {
      title = "Onay kodu kabul edilmedi";
      text = `${BAD_CODE}\n\nKod; talepteki soyad, telefon ve cihaz kodu (${device}) için üretilir. Talebi başka bir yerden (ör. Safari'den ya da başka bir cihazdan) gönderdiyseniz, talebi BURADAN yeniden gönderin ve gelecek yeni mesajı bu ekrana yapıştırın.`;
    }
    showError(BAD_CODE, code);
    dialog({
      title, body: text, dismiss: false,
      buttons: [{ label: "Kapat", value: false, cls: "secondary" }, ...(canResend ? [{ label: "Talebi Yeniden Gönder", value: true, cls: "green" }] : [])],
    }).then((again) => { if (again) send(); });
  };

  const logo = logoImg("logo big");
  onLongPress(logo, openOwner);

  const privateWarning = h("div", { class: "card step hidden", style: "border-color:var(--wrong)" },
    h("div", { class: "step-title" }, h("i", { text: "!", style: "background:var(--wrong)" }), "Gizli sekmede açtınız"),
    h("p", { class: "muted small", text: "Gizli (Incognito) sekmede kayıtlar sekme kapanınca silinir: cihaz kodu değişir, onay kodu geçersiz kalır, istatistikleriniz kaybolur. Lütfen bu adresi normal bir sekmede açın ve ana ekrana ekleyin." }));
  if (!P.isDesktop) looksPrivate().then((p) => privateWarning.classList.toggle("hidden", !p));

  const step = (n, title, ...kids) => h("div", { class: "card step" }, h("div", { class: "step-title" }, h("i", { text: String(n) }), title), ...kids);
  const el = h("div", { class: "screen" },
    h("div", { class: "act-head" }, logo, h("h1", { text: "VERGİ ROTASI" }), h("div", { class: "muted", text: "Sınava giden yolda rehberin" })),
    privateWarning,
    step(1, "Bilgilerinizi girin",
      h("label", { class: "field" }, h("span", { text: "Soyadınız" }), surname),
      h("label", { class: "field" }, h("span", { text: "Telefon numaranız (başında 0 olmadan)" }), phone)),
    step(2, "Etkinleştirme talebi gönderin", deviceBox, h("button", { class: "btn green", onclick: send }, "Talebi Gönder")),
    step(3, "Onay kodunu girin",
      h("p", { class: "muted small", text: "Kod uzundur; elle yazmayın, gelen mesajı kopyalayıp buraya yapıştırın." }),
      h("label", { class: "field" }, code),
      h("button", { class: "btn secondary", type: "button", onclick: pasteCode }, "Mesajı Yapıştır"),
      error, activateBtn,
      h("p", { class: "muted small center", text: "Onay kodu yalnızca bu cihazda ve bu soyad + telefon ile çalışır. Etkinleştirme için internet gerekmez." })),
    !isStandalone() ? h("p", { class: "center" }, h("button", { class: "link", onclick: showInstallHelp }, "Ana ekrana nasıl eklenir?")) : null);
  return { el };
}

// ================================================================ ana menü

// ================================================================ 6.1 tasarım: gradyan karolar, alt menü, sekme ekranları

/** Canlı gradyan paleti (koyu lacivert zemin üzerinde); Android res/values/tasarim.xml ile aynı. */
const GR = {
  mercan: ["#FF9A76", "#E5533D"], mavi: ["#6E9BFF", "#2F5BD8"], mor: ["#B47CFF", "#6A3ED2"], turkuaz: ["#45D3BA", "#0F8E7D"],
  pembe: ["#FF8FB8", "#D5437A"], amber: ["#FFCB62", "#E2861A"], yesil: ["#86DC5E", "#2C9A48"], camgobegi: ["#5AD1F0", "#1F7FC2"],
  hero: ["#3A79AE", "#1E9BA6"], kirmizi: ["#FF7A6B", "#D83A3A"],
};
const GR_SIRA = [GR.mavi, GR.turkuaz, GR.mor, GR.mercan, GR.yesil, GR.pembe, GR.amber, GR.camgobegi];

/** 3B simge (img/simge/<ad>.png — Microsoft Fluent Emoji, MIT lisansı). */
const simge = (ad, cls = "simge") => h("img", { class: cls, src: `img/simge/${ad}.png`, alt: "", draggable: "false" });

/** Bölüm adına göre simge (24 ana başlık). */
const BOLUM_SIMGE = [
  [/amme|tahsil/, "locked_with_key"], [/usul/, "balance_scale"], [/gelir vergisi/, "briefcase"], [/kurumlar/, "bank"], [/katma de/, "abacus"], [/ozel tuketim/, "chart_increasing"],
  [/damga/, "memo"], [/harc/, "bookmark"], [/emlak/, "umbrella"], [/veraset/, "seedling"],
  [/ticaret|ttk/, "briefcase"], [/sosyal|sgk|is kanunu/, "umbrella"], [/muhasebe/, "bar_chart"], [/belediye|gelirleri/, "newspaper"],
];
function bolumSimge(title) {
  const t = normalizeSearch(title);
  return (BOLUM_SIMGE.find(([re]) => re.test(t)) || [null, "books"])[1];
}

/**
 * Yazı karoya sığana kadar küçülür: kelime bölünmez (uzun kelime yatay taşma sayılır), satır kesilmez, üç nokta yok.
 * En küçük orandan da sığmazsa blok bütün olarak ölçeklenir.
 */
function fitTile(el) {
  const box = el.querySelector(".gt-txt"), inn = box?.firstChild;
  if (!inn || !el.isConnected) return;
  let f = 1;
  box.style.setProperty("--f", "1");
  inn.style.transform = "";
  const b = inn.firstChild;
  const over = () => inn.offsetHeight > box.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1 || inn.scrollWidth > inn.clientWidth + 1;
  box.classList.remove("tight");
  let tight = false;
  while (over() && f > 0.52) {
    // Yer daralınca önce alt yazı tek satıra iner, sonra başlık küçülmeye devam eder.
    if (!tight && f <= 0.8 && inn.children[1]) { tight = true; box.classList.add("tight"); if (!over()) break; }
    f -= 0.04;
    box.style.setProperty("--f", f.toFixed(2));
  }
  if (over()) {
    const k = Math.min(box.clientHeight / inn.offsetHeight, b.clientWidth / b.scrollWidth, 1);
    inn.style.transform = `scale(${k.toFixed(3)})`;
  }
}
/** Başlıktaki en uzun kelime satıra sığana kadar yazı küçülür (kelime bölünmez). */
function fitWords(el) {
  requestAnimationFrame(() => {
    let f = 1;
    el.style.setProperty("--f", "1");
    while (el.scrollWidth > el.clientWidth + 1 && f > 0.5) { f -= 0.04; el.style.setProperty("--f", f.toFixed(2)); }
  });
}
const tileRO = typeof ResizeObserver === "function" ? new ResizeObserver((es) => es.forEach((e) => fitTile(e.target))) : null;
const refitTiles = () => document.querySelectorAll(".gt").forEach(fitTile);
document.fonts?.ready?.then(refitTiles);

/** Gradyanlı karo: sağ üstte karo boyuna orantılı 3B simge, sol altta kalın başlık ve alt yazı. */
function gtile(ic, title, sub, gr, onclick, { tile, badge, cls = "" } = {}) {
  const el = h("button", { class: "gt " + cls, style: `--g1:${gr[0]};--g2:${gr[1]}`, onclick, "data-tile": tile || ic },
    simge(ic, "gt-ic"),
    badge ? h("span", { class: "gt-badge" }, badge) : null,
    h("span", { class: "gt-txt" + (title.length > 24 ? " long" : "") }, h("span", { class: "gt-in" }, h("b", { text: title }),
      sub == null ? null : typeof sub === "string" ? h("span", { text: sub }) : h("span", null, sub))));
  if (tileRO) tileRO.observe(el);
  else requestAnimationFrame(() => fitTile(el));
  return el;
}
/** Özelgeler karosunun alt yazısı: sayı elle yazılmaz, özelge kataloğundan (paketten) okunur. */
function ozelgeCountSub() {
  const el = h("span", { text: "Özelge özetleri" });
  loadCatalog("ozelge").then((cat) => {
    const n = cat.laws.reduce((a, l) => a + (l.count || 0), 0);
    if (!n) return;
    el.textContent = `${n.toLocaleString("tr-TR")} özelge özeti`;
    const tile = el.closest(".gt");
    if (tile) fitTile(tile);
  }).catch(() => {});
  return el;
}
const gtGrid = (...items) => h("div", { class: "gt-grid" }, ...items);
/** Bölüm etiketi: "KİTAPLAR" gibi aralıklı büyük harf. */
const etiket = (text, right) => h("div", { class: "etiket" }, h("span", { text: text.toLocaleUpperCase("tr-TR") }), right || null);

/** Sekme ekranlarının ortak üst başlığı (büyük, kalın). */
const tabHead = (title, sub) => h("div", { class: "tab-head" }, h("h1", { text: title }), sub ? h("p", { class: "muted", text: sub }) : null);

// ---------------------------------------------------------------- alt menü (dar ekran)

const TABS = [
  { id: "home", ic: "home", title: "Ana Sayfa", gr: GR.mavi, run: () => toHome() },
  { id: "books", ic: "books", title: "Kitaplar", gr: GR.turkuaz, run: () => openNav(booksScreen) },
  { id: "solve", ic: "solve", title: "Soru Çöz", gr: GR.amber, run: () => openNav(solveScreen) },
  { id: "laws", ic: "laws", title: "Mevzuat", gr: GR.mercan, run: () => openNav(lawsScreen) },
  { id: "settings", ic: "settings", title: "Ayarlar", gr: GR.mor, run: () => openNav(settingsScreen) },
];
/** Çizgi simgeler (yazı tipi gerektirmez). */
const TAB_SVG = {
  home: "M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-5.5h3V20h5V9.5",
  books: "M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5C4.7 20 4 19.3 4 18.5zM13 4h5.5c.8 0 1.5.7 1.5 1.5v13c0 .8-.7 1.5-1.5 1.5H13z",
  solve: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  laws: "M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0zM19 8l-2.5 6a3 3 0 0 0 5 0z",
  settings: "M4 7h10M18 7h2M4 17h4M12 17h8M14 4.5v5M8 14.5v5",
};
const tabIcon = (id) => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", TAB_SVG[id]);
  svg.append(p);
  return svg;
};
let tabBar = null;
let tabActive = null;
let lastScrollY = 0;
function paintTabBar() {
  if (!bookKey) return;
  if (!tabBar) {
    tabBar = h("nav", { class: "tabbar", "aria-label": "Ana menü" },
      TABS.map((t) => h("button", { "data-tab": t.id, style: `--g1:${t.gr[0]};--g2:${t.gr[1]}`, onclick: () => runNav(t) },
        h("span", { class: "tab-ic" }, tabIcon(t.ic)), h("span", { text: t.title }))));
    document.body.append(tabBar);
    window.addEventListener("scroll", () => {
      const y = window.scrollY;
      if (Math.abs(y - lastScrollY) < 6) return;
      tabBar.classList.toggle("tuck", y > lastScrollY && y > 60);
      lastScrollY = y;
    }, { passive: true });
  }
  tabActive = current?.tab || null;
  document.documentElement.classList.toggle("tabbar-on", !!tabActive);
  tabBar.classList.remove("tuck");
  lastScrollY = 0;
  tabBar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tabActive));
}

// ---------------------------------------------------------------- sekme ekranları

function booksScreen() {
  navMark("books");
  const chapters = h("div", null, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  const book = (kind, ic, title, sub, gr) => gtile(ic, title, sub, gr, () => { const st = { kind }; go(() => reviewScreen(st)); }, { tile: kind });
  const el = h("div", { class: "screen tab-screen" },
    tabHead("Kitaplar", "Konu anlatımı, tekrar ve rehber kitapları"),
    etiket("Kitaplar"),
    gtGrid(
      book("lesson", "graduation_cap", "Konu Anlatımı", "Ayrıntılı anlatım", GR.turkuaz),
      book("review", "high_voltage", "Hızlı Tekrar", "Sınav öncesi tekrar", GR.amber),
      book("examguide", "open_book", "Sınav Odaklı Rehber", "Sınav odaklı anlatım", GR.mor),
      book("infonote", "newspaper", "Bilgi Notu", "Güncel değişiklikler", GR.camgobegi),
      book("examtraps", "joker", "Sınav Tuzakları", "Çeldirici ayrıntılar", GR.mercan),
      book("myths", "light_bulb", "Doğru Bilinen Yanlışlar", "Yanlış bilinenin doğrusu", GR.pembe)),
    etiket("Bölümler"), chapters);
  loadBook("lesson").then((b) => {
    if (!document.body.contains(el)) return;
    chapters.replaceChildren(gtGrid(...b.chapters.map((ch, c) =>
      gtile(bolumSimge(ch.title), shortLaw(ch.title), `${c + 1}. bölüm • ${ch.topics.length} konu`, GR_SIRA[c % GR_SIRA.length],
        () => { const st = { c }; go(() => chapterScreen(st)); }, { tile: `ch${c}`, cls: "chapter" }))));
  }).catch((e) => chapters.replaceChildren(h("p", { class: "muted", text: "İçerik yüklenemedi. " + (e.message || "") })));
  return { el, tab: "books" };
}

function solveScreen() {
  navMark("solve");
  const section = selectedSection();
  const el = h("div", { class: "screen tab-screen" },
    tabHead("Soru Çöz", `${sectionLabel(section)} • ${(section === ALL ? bank.questions.length : bank.countBySection[section])} soru`),
    etiket("Soru Çöz"),
    gtGrid(
      gtile("bullseye", "Tek Soru", "Sınırsız soru çöz", GR.mercan, () => go(() => quizScreen({ mode: "single", section })), { tile: "single" }),
      gtile("memo", "10 Soruluk Test", "Sonuçta açıklama", GR.mavi, () => startQuiz({ mode: "test", section, source: "all", count: 10, seconds: 0 }), { tile: "test" }),
      gtile("stopwatch", "Deneme Sınavı", "Süreli sınav provası", GR.mor, () => showExamSetup(), { tile: "exam" }),
      gtile("puzzle_piece", "Özel Test", "Kaynak, sayı, süre", GR.turkuaz, () => showTestSetup(section, "all"), { tile: "custom" })),
    etiket("Oyna"),
    gtGrid(
      gtile("trophy", "Soru Oyunu", "Can, 60 sn, Üstadın Rotası", GR.amber, () => go(gameScreen), { tile: "game" }),
      gtile("card_index_dividers", "Tuzak Kartları", "Kartı çevir, öğren", GR.pembe, () => go(() => trapHubScreen()), { tile: "traps" })),
    etiket("Takip"),
    gtGrid(
      gtile("magnifying_glass_tilted_left", "Yanlışlarım", `${pool(section, S.wrongIds()).length} soru`, GR.kirmizi, () => showTestSetup(section, "wrong"), { tile: "wrong" }),
      gtile("bookmark", "Kaydettiklerim", `${S.savedCount()} kayıt`, GR.amber, () => go(savedScreen), { tile: "bookmark" }),
      gtile("bar_chart", "İstatistikler", "Başarı ve ilerleme", GR.yesil, () => go(statsScreen), { tile: "stats" }),
      gtile("magnifying_glass_tilted_left", "Soru Ara", "Kelime, madde no", GR.camgobegi, () => go(searchScreen), { tile: "search" })));
  return { el, tab: "solve" };
}

function lawsScreen() {
  navMark("laws");
  const el = h("div", { class: "screen tab-screen" },
    tabHead("Mevzuat", "Tebliğ, özelge, rehber ve parametreler"),
    etiket("Mevzuat"),
    gtGrid(
      gtile("briefcase", "Tebliğler", "Tebliğ ve GUT özetleri", GR.mor, () => go(() => ozelgeLawsScreen("teblig")), { tile: "teblig" }),
      gtile("balance_scale", "Özelgeler", ozelgeCountSub(), GR.turkuaz, () => go(() => ozelgeLawsScreen("ozelge")), { tile: "ozelge" }),
      gtile("bank", "Rehber ve Broşürler", "GİB yayınlarının özeti", GR.yesil, () => go(() => ozelgeLawsScreen("rehber")), { tile: "rehber" }),
      gtile("abacus", "Güncel Parametre Tablosu", "2026–2027 oran, had ve süreler", GR.camgobegi, () => { const st = { kind: "params" }; go(() => reviewScreen(st)); }, { tile: "params" }),
      gtile("newspaper", "Bilgi Notu", "Güncel değişiklikler", GR.mavi, () => { const st = { kind: "infonote" }; go(() => reviewScreen(st)); }, { tile: "infonote" })));
  return { el, tab: "laws" };
}

/** Ayarlar listesinin tema ve yazı boyutu dışındaki satırları: [öğe, işlev]. */
function settingsItems() {
  return [
    [{ title: "Okuma sesi", sub: S.speechVoice() ? "Seçtiğiniz ses" : "Kadın sesi (otomatik)", icon: "🔊", color: "custom" }, chooseVoice],
    [{ title: "Kitap bilgisi", sub: bank ? `${bank.questions.length} soru` : null, icon: "📖", color: "test" }, showBookInfo],
    [{ title: "Kaydettiklerim", sub: `${S.savedCount()} kayıt`, icon: "🔖", color: "marks" }, () => go(savedScreen)],
    ...(!isStandalone() ? [[{ title: "Ana ekrana ekleme", icon: "📲", color: "custom" }, showInstallHelp]] : []),
    [{ title: "İlerlemeyi yedekle", sub: S.lastBackup() ? (S.lastBackupVerified() ? `Son yedek: ${formatDate(S.lastBackup())}` : `Son yedek indirmesi: ${formatDate(S.lastBackup())}`) : "Henüz yedek alınmadı", icon: "💾", color: "marks" }, saveBackup],
    [{ title: "Yedeği geri yükle", sub: "Başka cihazdan ya da Android uygulamasından", icon: "📥", color: "single" }, restoreBackup],
    ...(P.isDesktop ? [[{ title: "Otomatik yedekler", sub: autoBackupSub(), icon: "🗂️", color: "stats" }, autoBackupMenu]] : []),
    [{ title: P.isDesktop ? "Sürüm bilgisi" : "Güncellemeleri denetle", sub: `Sürüm ${CONFIG.version}`, icon: "🔄", color: "exam" }, checkUpdate],
    // Windows uygulamasında dosyalar kurulumla gelir; satır yalnızca web / PWA'da gösterilir.
    ...(!P.isDesktop ? [[{ id: "offline", title: "Çevrimdışı kullanım", sub: offlineSub(), icon: "📶", color: "stats" }, offlineMenu]] : []),
    [{ title: "Uygulama turu", sub: "Uygulamanın nasıl kullanılacağını adım adım göster", icon: "🧭", color: "test" }, () => { toHome(); setTimeout(() => startTour(), 400); }],
    [{ title: "Hakkında", sub: `VERGİ ROTASI ${CONFIG.appVersion || ""}`.trim(), icon: "ℹ️", color: "brand" }, showAbout],
  ];
}

function settingsScreen() {
  navMark("settings");
  // Tema: Açık / Koyu / Sistem (S.prefs.theme: 1 açık, 2 koyu, 0 cihazın ayarı).
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Tema" });
  const paintSeg = () => seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.v) === S.prefs.theme)));
  seg.append(...[[1, "Açık"], [2, "Koyu"], [0, "Sistem"]].map(([v, t]) =>
    h("button", { role: "radio", "data-v": String(v), onclick: () => { S.prefs.theme = v; applyTheme(); paintSeg(); } }, t)));
  paintSeg();
  const pct = h("b", { class: "pct" });
  const range = h("input", { type: "range", min: String(S.TEXT_PCT_MIN), max: String(S.TEXT_PCT_MAX), step: "5", "aria-label": "Yazı boyutu" });
  range.value = String(S.prefs.textPct);
  const paintPct = () => { pct.textContent = `%${range.value}`; range.style.setProperty("--p", `${((range.value - S.TEXT_PCT_MIN) * 100) / (S.TEXT_PCT_MAX - S.TEXT_PCT_MIN)}%`); };
  range.addEventListener("input", () => { S.prefs.textPct = Number(range.value); applyTextScale(); paintPct(); });
  paintPct();
  // Çevrimdışı kullanım satırının alt yazısı canlıdır: indirme ilerledikçe güncellenir.
  let offlineSmall = null;
  const list = h("div", { class: "set-list" }, ...settingsItems().map(([it, run]) => {
    const small = it.sub ? h("small", { text: it.sub }) : null;
    if (it.id === "offline") offlineSmall = small;
    return h("button", { class: "set-row", onclick: run }, h("span", { class: "set-ic", text: it.icon }),
      h("span", { class: "grow" }, h("b", { text: it.title }), small), h("span", { class: "go", text: "›" }));
  }));
  const paintOffline = () => { if (offlineSmall) offlineSmall.textContent = offlineSub(); };
  if (offlineSmall) {
    updateListeners.add(paintOffline);
    queryOffline().then(paintOffline);
  }
  const el = h("div", { class: "screen tab-screen" },
    tabHead("Ayarlar"),
    etiket("Görünüm"),
    h("div", { class: "set-card" },
      h("div", { class: "set-label" }, "Tema"), seg,
      h("div", { class: "set-label" }, "Yazı boyutu", pct), range,
      h("div", { class: "set-scale" }, h("span", { text: `%${S.TEXT_PCT_MIN}` }), h("span", { text: "%100" }), h("span", { text: `%${S.TEXT_PCT_MAX}` }))),
    etiket("Önizleme"),
    gtGrid(gtile("open_book", "Sınav Odaklı Rehber", "576 konu", GR.mor, null, { tile: "preview1" }),
      gtile("light_bulb", "Doğru Bilinen Yanlışlar", "136 konu", GR.pembe, null, { tile: "preview2" })),
    etiket("Diğer"), list);
  return { el, tab: "settings", cleanup: () => updateListeners.delete(paintOffline) };
}

// ---------------------------------------------------------------- bölüm sayfası (Konu / Hızlı Tekrar / Sorular / Tuzaklar)

/** Başka bir kitapta aynı bölüm: önce ada göre, sonra kanun adına göre, en son sırayla. */
function sameChapter(titles, title, c) {
  let i = titles.findIndex((t) => S.sameTitle(t, title));
  if (i < 0) i = titles.findIndex((t) => matchesLaw(t, shortLaw(title)) || matchesLaw(title, shortLaw(t)));
  return i >= 0 ? i : c < titles.length ? c : -1;
}

function chapterScreen(st) {
  navMark("books");
  st.tab = st.tab || "lesson";
  const TABS_CH = [["lesson", "Konu"], ["review", "Hızlı Tekrar"], ["questions", "Sorular"], ["traps", "Tuzaklar"]];
  const gr = GR_SIRA[st.c % GR_SIRA.length];
  const label = h("small"), title = h("h1"), sub = h("p"), icon = h("div", { class: "ch-ic" });
  const tabs = h("div", { class: "ch-tabs", role: "tablist" });
  const body = h("div", { class: "ch-body" }, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  const hero = h("div", { class: "ch-hero" },
    h("button", { class: "icon-btn glass", "aria-label": "Geri", onclick: back }, "‹"), icon,
    h("div", { class: "ch-title" }, label, title, sub));
  const el = h("div", { class: "screen chapter-screen", style: `--g1:${gr[0]};--g2:${gr[1]}` }, hero, tabs, body);

  const topicList = (kind, b, c) => {
    if (!b || c < 0) return h("p", { class: "muted", text: "Bu bölüm bu kitapta yok." });
    const ch = b.chapters[c];
    const last = S.lastTopic(kind);
    return h("div", { class: "ch-list" }, ...ch.topics.map((tp, t) =>
      h("button", { class: "ch-row", onclick: () => { const ts = { kind, c, t, query: "" }; go(() => topicScreen(ts)); } },
        h("span", { class: "ch-n", text: String(t + 1) }),
        h("span", { class: "grow" }, h("b", { text: tp.title }), tp.outline ? h("small", { text: tp.outline }) : null),
        last && S.sameTitle(last.chapter, ch.title) && S.sameTitle(last.topic, tp.title) ? h("span", { class: "ch-mark", text: "▶" })
          : S.isTopicMarked(kind, ch.title, tp.title) ? h("span", { class: "ch-mark", text: "★" }) : null)));
  };

  const render = async () => {
    tabs.replaceChildren(...TABS_CH.map(([id, t]) => h("button", { role: "tab", "aria-selected": String(st.tab === id),
      onclick: () => { if (st.tab !== id) { st.tab = id; render(); } } }, t)));
    try {
      const lesson = await loadBook("lesson");
      const ch = lesson.chapters[st.c];
      label.textContent = (ch.label || `BÖLÜM ${st.c + 1}`).toLocaleUpperCase("tr-TR");
      title.textContent = shortLaw(ch.title);
      fitWords(title);
      icon.replaceChildren(simge(bolumSimge(ch.title), "ch-simge"));
      const si = sameChapter(bank.sections, ch.title, -1);
      sub.textContent = `${ch.topics.length} konu` + (si >= 0 ? ` • ${bank.countBySection[si]} soru` : "");
      let view;
      if (st.tab === "lesson") view = topicList("lesson", lesson, st.c);
      else if (st.tab === "review") {
        const rb = await loadBook("review");
        view = topicList("review", rb, sameChapter(rb.chapters.map((x) => x.title), ch.title, st.c));
      } else if (st.tab === "questions") {
        const section = si >= 0 ? si : ALL;
        view = h("div", null,
          si < 0 ? h("p", { class: "muted small", text: "Bu bölüme ait ayrı soru grubu yok; sorular tüm konulardan gelir." }) : null,
          gtGrid(
            gtile("bullseye", "Tek Soru", "Sınırsız soru çöz", GR.mercan, () => go(() => quizScreen({ mode: "single", section })), { tile: "ch-single" }),
            gtile("memo", "10 Soruluk Test", "Sonuçta açıklama", GR.mavi, () => startQuiz({ mode: "test", section, source: "all", count: 10, seconds: 0 }), { tile: "ch-test" }),
            gtile("puzzle_piece", "Özel Test", "Kaynak, sayı, süre", GR.turkuaz, () => showTestSetup(section, "all"), { tile: "ch-custom" }),
            gtile("magnifying_glass_tilted_left", "Yanlışlarım", `${pool(section, S.wrongIds()).length} soru`, GR.kirmizi, () => showTestSetup(section, "wrong"), { tile: "ch-wrong" })));
      } else {
        const tb = await loadTraps().catch(() => null);
        const tc = tb ? tb.chapters.find((x) => x.number === st.c + 1) : null;
        const kindTile = (kind, ic, t, gr2) => gtile(ic, t, BOOKS[kind].title === t ? "Bu bölümün konuları" : "", gr2, async () => {
          const b = await loadBook(kind);
          const s2 = { kind, chapter: sameChapter(b.chapters.map((x) => x.title), ch.title, st.c) };
          go(() => reviewScreen(s2));
        }, { tile: "ch-" + kind });
        view = gtGrid(
          gtile("card_index_dividers", "Tuzak Kartları", tc ? `${tc.cards.length} kart` : "Kartları çevir", GR.pembe,
            () => go(() => trapHubScreen({ chapter: tc ? tc.number : 0 })), { tile: "ch-traps" }),
          kindTile("examtraps", "joker", "Sınav Tuzakları", GR.mercan),
          kindTile("myths", "light_bulb", "Doğru Bilinen Yanlışlar", GR.amber));
      }
      body.replaceChildren(view);
      animate(body, "enter");
    } catch (e) {
      body.replaceChildren(h("p", { class: "muted", text: "İçerik yüklenemedi. " + (e.message || "") }));
    }
  };
  render();
  return { el };
}

function homeScreen() {
  const act = S.activation();
  const content = h("div", { class: "home-content hidden" });
  const loading = h("div", { class: "loading" }, h("div", { class: "spinner" }), h("div", { class: "muted", text: "Sorular hazırlanıyor…" }));
  const greeting = h("h2", { text: "Hoş geldin 👋" });
  act.then((a) => { if (a?.surname) greeting.textContent = `Merhaba, ${titleCaseTr(a.surname)} 👋`; });

  const logo = logoImg();
  onLongPress(logo, openOwner);
  const chips = h("div", { class: "chips" });
  // Karşılama kartı iki bölüm: üstte sabit başlık, altta kendiliğinden ve parmakla kayan sayfalar
  // (ilk sayfa karşılama, ardından son 5 çalışma).
  const track = h("div", { class: "slides-track" });
  const dots = h("div", { class: "dots" });
  const slider = h("div", { class: "slides" }, track);
  const hero = h("div", { class: "hero hero2" },
    h("div", { class: "hero-top" }, logo,
      h("div", { class: "grow" }, h("div", { class: "hero-title", text: "VERGİ ROTASI" }),
        h("div", { class: "tag", text: "Soru Bankası, Konu Anlatımı, Hızlı Tekrar, Sınav Odaklı Rehber" })),
      h("button", { class: "icon-btn glass", "aria-label": "Ayarlar", onclick: showSettings }, "⚙")),
    slider, dots);
  const banners = h("div");
  const sectionName = h("div");
  const studyName = h("div");
  const wrongSub = h("span");
  const savedSub = h("span");
  const bookInfo = h("div", { class: "book-info" });
  let section = ALL;
  let slide = 0, slideTimer = null;

  const showSlide = (i) => {
    const n = track.children.length;
    slide = (i + n) % n;
    track.style.transform = `translateX(-${slide * 100}%)`;
    [...dots.children].forEach((d, k) => d.classList.toggle("on", k === slide));
  };
  const restartSlides = () => {
    clearInterval(slideTimer);
    if (track.children.length > 1) slideTimer = setInterval(() => showSlide(slide + 1), 4500);
  };
  const RECENT = {
    lesson: ["🎓", "single", "KONU ANLATIMI"], review: ["⚡", "test", "HIZLI TEKRAR"], ozelge: ["⚖️", "custom", "ÖZELGE"],
    teblig: ["📜", "stats", "TEBLİĞ"], rehber: ["🧭", "stats", "REHBER / BROŞÜR"], params: ["📊", "test", "PARAMETRE TABLOSU"],
    myths: ["💡", "wrongs", "DOĞRU BİLİNEN YANLIŞLAR"], examtraps: ["⚠️", "wrongs", "SINAV TUZAKLARI"], infonote: ["🗒️", "custom", "BİLGİ NOTU"], examguide: ["📘", "exam", "SINAV ODAKLI REHBER"], exam: ["🏆", "marks", "DENEME SINAVI"], test: ["📝", "exam", "TEST"], game: ["🎮", "wrongs", "SORU OYUNU"],
    game_master_route: ["🏆", "marks", "ÜSTADIN VERGİ ROTASI"],
  };
  let swiped = false;
  const renderSlides = () => {
    const items = [h("button", { class: "slide welcome", onclick: () => { if (!swiped && bank) go(statsScreen); } }, greeting, chips),
      ...S.recent().map((e) => {
        const [ic, color, label] = RECENT[e.type] || RECENT.test;
        // Yarım kalan tırmanış: kart her zaman güncel basamağı gösterir.
        const run = e.type === "game_master_route" && M.checkSavedRun(S.masterRouteSavedRun());
        if (run) e = { ...e, title: `Üstadın Vergi Rotası • ${run.step + 1}. Basamaktan Devam Et`, sub: `⭐ ${trCount(run.score)} puan • 🏛️ Garanti ${trCount(run.guaranteed)}` };
        return h("button", { class: "slide recent", onclick: () => { if (!swiped) openRecent(e); } },
          h("div", { class: "sphere " + color, text: ic }),
          h("div", { class: "grow" }, h("small", { text: `${label} • ${timeAgo(e.ts)}` }), h("b", { text: e.title }), h("span", { text: e.sub || "" })),
          h("div", { class: "go", text: "›" }));
      })];
    items.forEach((el, k) => { el.dataset.tone = String(k % 7); }); // 5.9.2: canlı renk her kayan sayfanın kendisinde
    track.replaceChildren(...items);
    dots.replaceChildren(...(items.length > 1 ? items.map((_, k) => h("button", { class: "dot", "aria-label": `Sayfa ${k + 1}`, onclick: () => { showSlide(k); restartSlides(); } })) : []));
    showSlide(0);
    restartSlides();
  };
  let x0 = null;
  slider.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; swiped = false; }, { passive: true });
  slider.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 40 && track.children.length > 1) {
      swiped = true;
      showSlide(slide + (dx < 0 ? 1 : -1));
      restartSlides();
      setTimeout(() => { swiped = false; }, 350);
    }
  });

  const updateCounts = () => {
    const o = S.overall();
    // Deneme sınavı soruları da toplamda gösterilsin ("2106+500 soru").
    const examQuestions = (exams || []).reduce((n, e) => n + e.questions.length, 0);
    chips.replaceChildren(
      h("span", { class: "chip", text: examQuestions ? `${bank.questions.length}+${examQuestions} soru` : `${bank.questions.length} soru` }),
      h("span", { class: "chip", text: `${o.solvedQuestions} çözüldü` }),
      o.totalAnswers ? h("span", { class: "chip", text: `%${Math.round((o.correctAnswers * 100) / o.totalAnswers)} başarı` }) : "");
    sectionName.textContent = section === ALL ? `Tüm Konular (${bank.questions.length} soru)` : `${bank.sections[section]} (${bank.countBySection[section]} soru)`;
    studyName.textContent = S.prefs.study?.title || "Tüm Konular";
    wrongSub.textContent = `${pool(section, S.wrongIds()).length} soru`;
    savedSub.textContent = `${S.savedCount()} kayıt`;
  };

  const renderBanners = () => {
    banners.replaceChildren();
    for (const sess of S.sessions()) {
      const exam = sess.mode === "exam";
      const answered = Array.isArray(sess.answers) ? sess.answers.filter((a) => a >= 0).length : 0;
      const detail = [sess.label, Array.isArray(sess.qids) ? `${answered}/${sess.qids.length} cevap` : null,
        sess.savedAt ? timeAgo(sess.savedAt) : null].filter(Boolean).join(" • ");
      banners.append(h("div", { class: "banner" },
        h("div", { class: "grow" }, exam ? "Yarım kalan bir deneme sınavın var." : "Yarım kalan bir testin var.",
          detail ? h("div", { class: "muted small", text: detail }) : null),
        h("button", { class: "btn secondary", onclick: async () => {
          if (!(await confirmDialog("Yarım kalan kayıt silinsin mi?",
            `${detail ? detail + "\n\n" : ""}Bu ${exam ? "deneme sınavına" : "teste"} kaldığın yerden devam edemezsin; sonucu da kaydedilmez.`, "Sil"))) return;
          S.clearSession(sess.id);
          renderBanners();
        } }, "Sil"),
        h("button", { class: "btn", onclick: () => go(() => quizScreen({ ...sess.params, resume: sess })) }, "Devam Et")));
    }
    if (S.saveStatus().failed) {
      banners.append(h("div", { class: "banner" },
        h("div", { class: "grow", text: "⚠️ İlerlemen bu cihaza kaydedilemiyor. Safari'de gizli sekme kapalı olmalı ve cihazda boş yer bulunmalı. Verilerini korumak için Ayarlar → İlerlemeyi yedekle." }),
        h("button", { class: "btn secondary", onclick: () => {
          toast(S.retrySave() ? "Kaydedildi." : "Hâlâ kaydedilemiyor.");
          renderBanners();
        } }, "Tekrar dene")));
    }
    if (waitingWorker) {
      banners.append(h("div", { class: "banner" }, h("div", { class: "grow", text: "Uygulamanın yeni sürümü hazır." }),
        h("button", { class: "btn", onclick: applyUpdate }, "Güncelle")));
    } else if (installingWorker) {
      banners.append(h("div", { class: "banner" }, h("div", { class: "grow", text: "Yeni sürüm indiriliyor… Bitince buradan güncelleyebilirsin." })));
    }
    if (!isStandalone() && !S.prefs.installDismissed) {
      banners.append(h("div", { class: "banner" }, h("div", { class: "grow", text: "Ana ekrana ekleyin; uygulama gibi açılsın, internetsiz çalışsın." }),
        h("button", { class: "btn secondary", onclick: () => { S.prefs.installDismissed = true; renderBanners(); } }, "Kapat"),
        h("button", { class: "btn", onclick: showInstallHelp }, "Nasıl?")));
    }
  };
  updateListeners.add(renderBanners);

  const sectionCard = h("button", { class: "card section-card sq-card" },
    h("div", { class: "sphere brand", text: "📚" }),
    h("div", { class: "grow" }, h("div", { text: "Çalışılacak Sorular" }), sectionName), h("span", { class: "chip3d", text: "Değiştir" }));
  const chooseSection = async () => {
    const items = [{ title: "Tüm Konular", sub: `${bank.questions.length} soru`, icon: "∑", color: "brand", checked: section === ALL },
      ...bank.sections.map((n, i) => ({ title: n, sub: `${bank.countBySection[i]} soru`, icon: String(i + 1), color: SPHERES[i % SPHERES.length], checked: section === i }))];
    const i = await sheetDialog({ title: "Konu seçin", icon: "📚", subtitle: `${bank.sections.length} konu • çalışmak istediğin konuya dokun`, items });
    if (i == null) return;
    section = i - 1;
    S.prefs.sectionName = section === ALL ? null : bank.sections[section];
    updateCounts();
    animate(sectionCard, "pop");
  };
  sectionCard.onclick = chooseSection;

  const studyCard = h("button", { class: "card section-card study-card" },
    h("div", { class: "sphere custom", text: "🧭" }),
    h("div", { class: "grow" }, h("div", { text: "Çalışılacak Konular" }), studyName), h("span", { class: "chip3d", text: "Değiştir" }));
  studyCard.onclick = async () => {
    let b;
    try { b = await loadBook("lesson"); } catch (e) { return toast("İçerik yüklenemedi. " + (e.message || "")); }
    const cur = studyChapter(b);
    const i = await sheetDialog({
      title: "Çalışılacak konuyu seçin", icon: "🧭",
      subtitle: `${b.chapters.length} ana başlık • Konu Anlatımı, Hızlı Tekrar, Özelgeler ve Tebliğler bu seçime göre açılır`,
      items: [{ title: "Tüm Konular", sub: "Bütün ana başlıklar listelenir", icon: "∑", color: "brand", checked: cur < 0 },
        ...b.chapters.map((ch, k) => ({ title: ch.title, sub: `${ch.label || `BÖLÜM ${k + 1}`} • ${ch.topics.length} konu`, icon: chapterBadge(ch, k), color: SPHERES[k % SPHERES.length], checked: cur === k }))],
    });
    if (i == null) return;
    S.prefs.study = i === 0 ? null : { index: i - 1, title: b.chapters[i - 1].title };
    updateCounts();
    animate(studyCard, "pop");
  };

  // Kitap bilgisi: Soru Bankası, Konu Anlatımı, Hızlı Tekrar; başlığa dokununca alt başlıklar açılır.
  const openGroups = new Set();
  const openChapters = new Set();
  const renderBookInfo = () => {
    const examCount = (exams || []).length;
    const examQ = (exams || []).reduce((n, e) => n + e.questions.length, 0);
    const group = (id, ic, color, title, sub, fill) => {
      const box = h("div", { class: "info-box" + (openGroups.has(id) ? "" : " hidden") });
      const head = h("button", { class: "card info-head" + (openGroups.has(id) ? " open" : "") },
        ic.startsWith("img:") ? h("div", { class: "info-cover" }, h("img", { src: `img/tiles/${ic.slice(4)}.png`, alt: "", draggable: "false" }))
          : h("div", { class: "sphere " + color, text: ic }), h("div", { class: "grow" }, h("b", { text: title }), h("span", { text: sub })),
        h("div", { class: "arrow", text: "▾" }));
      if (openGroups.has(id)) fill(box);
      head.onclick = () => {
        if (openGroups.has(id)) { openGroups.delete(id); box.classList.add("hidden"); head.classList.remove("open"); return; }
        openGroups.add(id);
        box.replaceChildren();
        fill(box);
        box.classList.remove("hidden");
        head.classList.add("open");
        animate(box, "drop");
      };
      return [head, box];
    };
    const row = (i, title, count, onclick) => h("button", { class: "info-row", onclick },
      h("span", { class: "sphere mini " + SPHERES[i % SPHERES.length], text: String(i + 1) }), h("span", { class: "grow", text: title }), h("b", { text: count }));
    const bookGroup = (id, kind, ic, color, title) => {
      const b = books.get(kind);
      return group(id, ic, color, title, b ? `${b.chapters.length} bölüm • ${b.order.length} konu` : "Başlığa dokun, alt başlıklarını gör", (box) => {
        const bk = books.get(kind);
        if (!bk) {
          box.append(h("p", { class: "muted small", text: "Yükleniyor…" }));
          loadBook(kind).then(() => { if (document.body.contains(el)) renderBookInfo(); }).catch(() => {});
          return;
        }
        // Bölüme dokununca konuları açılır; her konu doğrudan o konuyu açar.
        box.append(...bk.chapters.flatMap((ch, c) => {
          const key = `${kind}:${c}`;
          const open = openChapters.has(key);
          const sub = h("div", { class: "info-topics" + (open ? "" : " hidden") });
          const fillTopics = () => sub.replaceChildren(
            ...ch.topics.map((tp, t) => h("button", { class: "info-topic", onclick: () => { const ts = { kind, c, t, query: "" }; go(() => topicScreen(ts)); } },
              h("span", { class: "n", text: `${t + 1}.` }), h("span", { class: "grow", text: tp.title }), h("span", { class: "go", text: "›" }))),
            h("button", { class: "info-topic all", onclick: () => { const st = { kind, chapter: c }; go(() => reviewScreen(st)); } },
              h("span", { class: "grow", text: "Bölümün konu listesini aç" }), h("span", { class: "go", text: "›" })));
          if (open) fillTopics();
          const r = row(c, ch.title, `${ch.topics.length} konu ${open ? "▴" : "▾"}`, () => {
            if (openChapters.has(key)) { openChapters.delete(key); sub.classList.add("hidden"); r.querySelector("b").textContent = `${ch.topics.length} konu ▾`; return; }
            openChapters.add(key);
            fillTopics();
            sub.classList.remove("hidden");
            r.querySelector("b").textContent = `${ch.topics.length} konu ▴`;
            animate(sub, "drop");
          });
          return [r, sub];
        }));
      });
    };
    bookInfo.replaceChildren(
      h("h3", { class: "sec", text: "Kitap Bilgisi" }), h("p", { class: "muted small", style: "margin:0 0 4px", text: "Başlığa dokun, alt başlıklarını gör" }),
      ...group(0, "img:bank", "exam", "Soru Bankası", `${bank.questions.length} soru • ${bank.sections.length} konu`, (box) => {
        box.append(h("p", { class: "muted small", style: "white-space:pre-wrap", text: `Kitap sürümü: ${formatDate(bank.createdAt)}` + (examCount ? `\nDeneme sınavları: ${examCount} deneme, ${examQ} soru` : "") }),
          // Bölüme dokununca o bölüm seçilir ve soruları Tek Soru ile açılır.
          ...bank.sections.map((n, i) => row(i, n, `${bank.countBySection[i]} soru ›`, () => {
            section = i;
            S.prefs.sectionName = n;
            updateCounts();
            go(() => quizScreen({ mode: "single", section: i }));
          })));
      }),
      ...bookGroup(1, "lesson", "img:lesson", "single", "Konu Anlatımı"),
      ...bookGroup(3, "examguide", "img:examguide", "exam", "Sınav Odaklı Rehber"),
      ...bookGroup(2, "review", "img:review", "test", "Hızlı Tekrar"));
  };

  const book = (kind, ic, title, sub, gr) => gtile(ic, title, sub, gr, () => { const st = { kind }; go(() => reviewScreen(st)); }, { tile: kind });
  content.append(
    banners,
    h("button", { class: "card searchbar", onclick: () => go(searchScreen) }, simge("magnifying_glass_tilted_left", "sb-ic"), h("span", { text: "Ara: kavram, madde no, soru…" })),
    etiket("Kitaplar", h("button", { class: "etiket-link", onclick: () => runNav(TABS[1]) }, "Tümü")),
    studyCard,
    gtGrid(
      book("lesson", "graduation_cap", "Konu Anlatımı", "Ayrıntılı konu anlatımı", GR.turkuaz),
      book("review", "high_voltage", "Hızlı Tekrar", "Sınav öncesi tekrar", GR.amber),
      book("examguide", "open_book", "Sınav Odaklı Rehber", "24 bölüm, sınav odaklı", GR.mor),
      book("infonote", "newspaper", "Bilgi Notu", "Güncel değişiklikler", GR.camgobegi)),
    etiket("Soru Çöz & Oyna"),
    sectionCard,
    gtGrid(
      gtile("bullseye", "Tek Soru", "Sınırsız soru çöz", GR.mercan, () => go(() => quizScreen({ mode: "single", section })), { tile: "single" }),
      gtile("memo", "10 Soruluk Test", "10 soru, sonuçta açıklama", GR.mavi, () => startQuiz({ mode: "test", section, source: "all", count: 10, seconds: 0 }), { tile: "test" }),
      gtile("stopwatch", "Deneme Sınavı", "Süreli sınav provası", GR.mor, () => showExamSetup(), { tile: "exam" }),
      gtile("puzzle_piece", "Özel Test", "Kaynak, sayı, süre seç", GR.turkuaz, () => showTestSetup(section, "all"), { tile: "custom" }),
      gtile("trophy", "Soru Oyunu", "Can, 60 sn, Üstadın Rotası", GR.amber, () => go(gameScreen), { tile: "game" }),
      gtile("card_index_dividers", "Tuzak Kartları", "Kartı çevir, doğruyu öğren", GR.pembe, () => go(() => trapHubScreen()), { tile: "traps" })),
    etiket("Tuzak & Tekrar"),
    gtGrid(
      book("examtraps", "joker", "Sınav Tuzakları", "24 bölüm, çeldiriciler", GR.mercan),
      book("myths", "light_bulb", "Doğru Bilinen Yanlışlar", "Yanlış bilinenin doğrusu", GR.pembe)),
    etiket("Mevzuat"),
    gtGrid(
      gtile("briefcase", "Tebliğler", "Tebliğ ve GUT özetleri", GR.mor, () => go(() => ozelgeLawsScreen("teblig")), { tile: "teblig" }),
      gtile("balance_scale", "Özelgeler", ozelgeCountSub(), GR.turkuaz, () => go(() => ozelgeLawsScreen("ozelge")), { tile: "ozelge" }),
      gtile("bank", "Rehber ve Broşürler", "GİB yayınlarının özeti", GR.yesil, () => go(() => ozelgeLawsScreen("rehber")), { tile: "rehber" }),
      book("params", "abacus", "Güncel Parametre Tablosu", "2026–2027 oran, had ve süreler", GR.camgobegi)),
    etiket("Takip"),
    gtGrid(
      gtile("magnifying_glass_tilted_left", "Yanlışlarım", wrongSub, GR.kirmizi, () => showTestSetup(section, "wrong"), { tile: "wrong" }),
      gtile("bookmark", "Kaydettiklerim", savedSub, GR.amber, () => go(savedScreen), { tile: "bookmark" }),
      gtile("bar_chart", "İstatistikler", "Başarı ve ilerleme", GR.yesil, () => go(statsScreen), { tile: "stats" })),
    bookInfo);

  const el = h("div", { class: "screen home" }, hero, loading, content);
  renderSlides();

  const start = async () => {
    try {
      await loadBank();
    } catch (e) {
      loading.replaceChildren(h("p", { class: "muted", text: "Sorular yüklenemedi.\n" + (e.message || "") }),
        h("button", { class: "btn", onclick: start }, "Tekrar Dene"));
      // Daha yeni biçimli pakette çare uygulamayı güncellemektir; yeniden etkinleştirme önerilmez.
      if (e instanceof PackageError && !(e instanceof NewerFormatError)) {
        loading.append(h("p", { class: "muted small", text: "Kitap anahtarı değişmiş olabilir. Etkinleştirmeyi yenilemek için aşağıya dokunun." }),
          h("button", { class: "btn secondary", onclick: async () => { await S.clearActivation(); resetTo(activationScreen); } }, "Yeniden etkinleştir"));
      }
      return;
    }
    if (!document.body.contains(el)) return;
    section = selectedSection();
    updateCounts();
    renderBanners();
    renderBookInfo();
    homeRefresh = () => { if (document.body.contains(el)) { updateCounts(); renderBanners(); } };
    loading.remove();
    content.classList.remove("hidden");
    animate(content, "enter");
    if (!S.prefs.tourDone) setTimeout(() => { if (document.body.contains(el)) startTour(); }, 700);
    loadExams().then(() => { if (document.body.contains(el)) { updateCounts(); renderBookInfo(); } }).catch(() => {});
  };
  start();

  return {
    el,
    tab: "home",
    cleanup: () => {
      updateListeners.delete(renderBanners);
      homeRefresh = null;
      clearInterval(slideTimer);
      tourEl?.remove();
      tourEl = null;
    },
  };
}

/** "5 dk önce", "dün", "3 gün önce". */
function timeAgo(ts) {
  const m = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  return m < 1 ? "az önce" : m < 60 ? `${m} dk önce` : m < 1440 ? `${Math.floor(m / 60)} sa önce` : m < 2880 ? "dün" : `${Math.floor(m / 1440)} gün önce`;
}

/** Karşılama kartındaki son çalışmayı yeniden açar. */
async function openRecent(e) {
  const here = stillHere();
  try {
    if (BOOKS[e.type]) {
      const b = await loadBook(e.type);
      if (!here()) return;
      const c = b.chapters.findIndex((x) => S.sameTitle(x.title, e.a));
      const t = c >= 0 ? b.chapters[c].topics.findIndex((x) => S.sameTitle(x.title, e.b)) : -1;
      if (t >= 0) { const st = { kind: e.type, c, t, query: "" }; go(() => topicScreen(st)); } else { const st = { kind: e.type }; go(() => reviewScreen(st)); }
    } else if (READING_TEXTS[e.type]) {
      await openOzelge(e.type, e.a, e.n);
    } else if (e.type === "game") {
      go(gameScreen);
    } else if (e.type === "trap") {
      go(() => trapHubScreen());
    } else if (e.type === "game_master_route") {
      go(() => masterRouteScreen({ resume: !!M.checkSavedRun(S.masterRouteSavedRun()) }));
    } else if (bank) {
      go(statsScreen);
    }
  } catch (err) {
    toast("İçerik yüklenemedi. " + (err.message || ""));
  }
}

/** Kimliği bilinen özelgeyi / tebliği açar; siblings: önceki / sonraki ile gezilecek kayıtlar (aynı kanundan). */
async function openOzelge(kind, file, id, siblings = [id], here = stillHere()) {
  toast(`${READING_TEXTS[kind].title} açılıyor…`);
  const l = await loadLaw(file);
  if (!here()) return;
  const idx = (x) => l.entries.findIndex((e) => e.id === x);
  const target = idx(id);
  if (target < 0) return;
  let order = siblings.map(idx).filter((i) => i >= 0);
  if (!order.length) order = [target];
  const st = { kind, file, order, pos: Math.max(0, order.indexOf(target)), query: "" };
  go(() => ozelgeDetailScreen(st));
}

/** Çalışılacak Konular: bu kitapta seçili bölümün sırası (yoksa -1). Bölüm adıyla, bulunamazsa sırayla eşlenir. */
function studyChapter(b) {
  const st = S.prefs.study;
  if (!st) return -1;
  const i = b.chapters.findIndex((c) => c.title === st.title);
  return i >= 0 ? i : st.index < b.chapters.length ? st.index : -1;
}

/** Özelge / tebliğ kanunu seçili bölüme mi ait? ("Vergi Usul Kanunu" → "213 Sayılı Vergi Usul Kanunu") */
function matchesLaw(chapterTitle, lawTitle) {
  const law = normalizeSearch(lawTitle).trim().replace(/ kanunu?$/, "").trim();
  return law.length >= 4 && normalizeSearch(chapterTitle).includes(law);
}

function showBookInfo() {
  if (!bank) return;
  dialog({
    title: "Kitap bilgisi",
    body: `Toplam ${bank.questions.length} soru.\nKitap sürümü: ${formatDate(bank.createdAt)}\n\n` +
      bank.sections.map((n, i) => `• ${n}: ${bank.countBySection[i]}`).join("\n"),
  });
}


/** 6.1: Ayarlar ayrı ekran (tema, yazı boyutu kaydırıcısı, diğer ayarlar). */
function showSettings() {
  runNav({ run: () => openNav(settingsScreen) });
}

function autoBackupSub() {
  const st = P.autoBackupStatus();
  if (st.error) return "⚠ Son otomatik yedek alınamadı • ayrıntı";
  return (st.ok ? `Son otomatik yedek: ${formatDate(st.ok)}` : `Belgeler\\${P.AUTO_BACKUP_DIR}`) +
    (S.issuedCount() > 0 ? " • sahip kayıtları dahil" : "") + " • klasörü aç";
}

async function autoBackupMenu() {
  const openFolder = () => P.openAutoBackupFolder().catch(() => toast("Klasör açılamadı"));
  const st = P.autoBackupStatus();
  if (!st.error && S.issuedCount() > 0) {
    // 6.6: otomatik yedeğin kapsamı açıkça söylenir. Sahip kayıtları kaybolmasın diye otomatik yedeğe girer.
    const v = await dialog({
      title: "Otomatik yedekler",
      body: h("p", { style: "white-space:pre-wrap", text: `Belgeler\\${P.AUTO_BACKUP_DIR} klasörüne her gün bir yedek yazılır (son 14 gün saklanır).` +
        "\n\nBu yedeklerde Sahip Paneli'nde verdiğiniz onay kodu kayıtları (soyadı, telefon, cihaz kodu, onay kodu) da bulunur. " +
        "Klasörü başkasıyla paylaşmayın; bulut eşitlemesine açıksa bunu göz önünde bulundurun." }),
      buttons: [{ label: "Kapat", value: null, cls: "secondary" }, { label: "Klasörü aç", value: "open" }],
    });
    if (v === "open") openFolder();
    return;
  }
  if (!st.error) return openFolder();
  const v = await dialog({
    title: "Otomatik yedek alınamadı",
    body: h("p", { style: "white-space:pre-wrap", text: `Belgeler\\${P.AUTO_BACKUP_DIR} klasörüne yazılamadı.\n\nHata: ${st.error}` +
      (st.ok ? `\n\nSon başarılı otomatik yedek: ${formatDate(st.ok)}` : "") +
      "\n\nKlasörün silinmediğini, diskte yer olduğunu ve bulut eşitleme programının dosyayı kilitlemediğini denetleyin." }),
    dismiss: null,
    buttons: [{ label: "Klasörü aç", value: "open", cls: "secondary" }, { label: "Tekrar dene", value: "retry" }],
  });
  if (v === "open") openFolder();
  else if (v === "retry") toast((await P.retryAutoBackup()) ? "Otomatik yedek alındı" : "Yedek yine alınamadı");
}

async function saveBackup() {
  // Sahip panelinde verilen kodlar kişisel veri (soyadı, telefon) içerir; yalnızca açıkça istenirse yedeğe girer.
  let includeIssued = false;
  if (S.issuedCount() > 0) {
    const v = await dialog({
      title: "Sahip kayıtları",
      body: `Bu cihazda verilmiş ${S.issuedCount()} onay kodu kaydı (soyadı, telefon, cihaz kodu) var. Yedeğe eklensin mi?\n\n` +
        "Yalnızca dosyayı kendi cihazlarınızda kullanacaksanız ekleyin; başkasına göndereceğiniz yedeğe eklemeyin.",
      dismiss: null,
      buttons: [{ label: "Ekleme", value: false, cls: "secondary" }, { label: "Ekle", value: true }],
    });
    if (v == null) return;
    includeIssued = v;
  }
  const data = JSON.stringify(S.exportBackup({ includeIssued }), null, 1);
  const d = new Date();
  const name = `VergiRotasi-yedek-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
  let path;
  try {
    path = await P.saveTextFile(name, data);
  } catch {
    return void dialog({ title: "Yedek kaydedilemedi", body: "Dosya seçtiğiniz yere yazılamadı. Başka bir klasör deneyin." });
  }
  if (path === null) return;
  // Tarayıcıda dosyanın gerçekten kaydedildiği bilinemez (indirme engellenmiş ya da iptal edilmiş olabilir).
  S.markBackupSaved(P.isDesktop);
  dialog({
    title: P.isDesktop ? "Yedek hazır" : "Yedek indirmesi başlatıldı",
    body: h("p", { style: "white-space:pre-wrap", text: (P.isDesktop ? "İstatistiklerin, yanlışların, kaydettiklerin ve test geçmişin dosyaya yazıldı. "
      : "İstatistiklerin, yanlışların, kaydettiklerin ve test geçmişin yedek dosyası olarak indiriliyor. ") +
      (P.isDesktop ? `Dosya: ${path}\n\nUSB bellek, e-posta ya da bulut klasörüyle bilgisayar dışında da saklayın. `
        : "iPhone'da dosya \"Dosyalar\" uygulamasına (İndirilenler) kaydedilir. Dosyanın orada olduğunu kontrol edin; e-posta ya da iCloud Drive ile cihaz dışında saklayın. ") +
      "Yedekte kitap içeriği ve etkinleştirme bilgisi yoktur" + (includeIssued ? "; sahip panelindeki onay kodu kayıtları vardır, dosyayı başkasıyla paylaşmayın." : ".") }),
  });
}

function restoreBackup() {
  const input = h("input", { type: "file", accept: ".json,application/json" });
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    let msg;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error("Dosya bir yedek için fazla büyük.");
      let o;
      try { o = JSON.parse(await file.text()); } catch { throw new Error("Bu dosya bir VERGİ ROTASI yedeği değil."); }
      // Masaüstünde birleştirmeden önce mevcut durum ayrı bir dosyaya yedeklenir (geri dönüş için).
      let safety = null;
      try {
        safety = await P.savePreRestoreBackup(S.exportBackup({ includeIssued: true }));
      } catch {
        const go = await confirmDialog("Yedeği geri yükle", "Mevcut verilerin geri dönüş yedeği alınamadı. Yine de devam edilsin mi?", "Devam et");
        if (!go) return;
      }
      const r = S.importBackup(o);
      msg = (r.droppedTests
        ? `Yedek mevcut verilerle birleştirildi.\n\n• ${r.answers} soru istatistiği\n• ${r.saved} kayıt\n• ${r.tests} test sonucu eklendi ya da güncellendi.` +
          `\n\nTest geçmişinde en çok ${S.HISTORY_MAX.toLocaleString("tr-TR")} sonuç saklanır: en eski ${r.droppedTests.toLocaleString("tr-TR")} test sonucu alınmadı. ` +
          "Soru istatistikleri, yanlışlar ve kayıtlar bundan etkilenmez."
        : `Yedek mevcut verilerle birleştirildi; hiçbir şey silinmedi.\n\n• ${r.answers} soru istatistiği\n• ${r.saved} kayıt\n• ${r.tests} test sonucu eklendi ya da güncellendi.`) +
        (safety ? `\n\nÖnceki durum Belgeler\\${P.AUTO_BACKUP_DIR}\\${safety} dosyasına yedeklendi.` : "");
      updateListeners.forEach((fn) => { try { fn(); } catch {} });
    } catch (e) {
      msg = e.message || "Dosya okunamadı.";
    }
    dialog({ title: "Yedeği geri yükle", body: h("p", { style: "white-space:pre-wrap", text: msg }) });
  };
  input.click();
}

async function checkUpdate() {
  if (P.isDesktop) {
    return void dialog({ title: "Sürüm bilgisi", body: `VERGİ ROTASI ${CONFIG.appVersion || ""} Windows sürümü (${CONFIG.version}).\n\n` +
      "Uygulama kendini otomatik güncellemez. Yeni sürümler kurulum dosyasıyla gelir: yeni kurulum dosyasını çalıştırmanız yeterlidir; " +
      "ilerlemeniz ve etkinleştirmeniz korunur." });
  }
  if (waitingWorker) return applyUpdate();
  let checked = false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.update();
      checked = true;
      await new Promise((r) => setTimeout(r, 1500));
    }
  } catch {}
  if (waitingWorker) {
    if (await confirmDialog("Yeni sürüm hazır", "Uygulama şimdi güncellensin mi?", "Güncelle")) applyUpdate();
  } else if (installingWorker) {
    // Yeni sürümün paketleri iniyor; bitince ana sayfada "Güncelle" düğmesi çıkar.
    dialog({ title: "Yeni sürüm indiriliyor", body: "Yeni sürüm bulundu ve arka planda indiriliyor. İndirme bitince ana sayfada \"Uygulamanın yeni sürümü hazır\" bildirimi ve Güncelle düğmesi çıkar; o zamana kadar uygulamayı kullanmaya devam edebilirsin." });
  } else if (navigator.onLine === false) {
    toast("İnternet bağlantısı yok");
  } else {
    toast(checked ? "Uygulama güncel" : "Güncelleme denetlenemedi. Biraz sonra tekrar deneyin.");
  }
}

// ---------------------------------------------------------------- test oluşturma

async function showTestSetup(section, preselect) {
  if (!bank) return;
  const wrongCount = pool(section, S.wrongIds()).length;
  const markCount = pool(section, S.bookmarkIds()).length;
  const srcInit = preselect === "wrong" && wrongCount ? 1 : preselect === "bookmark" && markCount ? 2 : 0;
  const src = choiceGroup([
    { label: "Tüm sorular" },
    { label: `Yanlışlarım (${wrongCount})`, disabled: !wrongCount },
    { label: `Kaydettiğim sorular (${markCount})`, disabled: !markCount },
  ], srcInit);
  const counts = [10, 20, 30, 50];
  const cnt = choiceGroup(counts.map((c) => ({ label: `${c} soru` })), 0);
  const times = [0, 60, 90, 120];
  const tm = choiceGroup([
    { label: "Süresiz" },
    { label: "Süreli sınav – soru başına 1 dk" },
    { label: "Süreli sınav – soru başına 1,5 dk" },
    { label: "Süreli sınav – soru başına 2 dk" },
  ], 0);
  cnt.el.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:0 8px";

  const ok = await dialog({
    title: "Test oluştur", dismiss: false,
    body: h("div", null,
      h("p", { class: "muted", text: `Konu: ${sectionLabel(section)}` }),
      h("div", { class: "group-label", text: "Soru kaynağı" }), src.el,
      h("div", { class: "group-label", text: "Soru sayısı" }), cnt.el,
      h("div", { class: "group-label", text: "Süre" }), tm.el,
      h("p", { class: "muted small", text: "Doğru cevaplar ve açıklamalar test bitince gösterilir. Süreli sınavda süre dolunca test kendiliğinden biter." })),
    buttons: [{ label: "Vazgeç", value: false, cls: "secondary" }, { label: "Başlat", value: true }],
  });
  if (!ok) return;
  startQuiz({
    mode: "test", section, source: ["all", "wrong", "bookmark"][src.value], count: counts[cnt.value], seconds: times[tm.value],
  });
}

// ---------------------------------------------------------------- deneme sınavı

async function showExamSetup() {
  let list;
  const here = stillHere();
  try {
    list = await loadExams();
  } catch (e) {
    if (!here()) return;
    return dialog({ title: "Deneme Sınavı", body: e.message || "Deneme sınavları yüklenemedi." });
  }
  if (!here()) return;
  if (!list.length) return dialog({ title: "Deneme Sınavı", body: "Henüz deneme sınavı yok." });

  const last = S.latestTestBySection(list.map((e) => e.title));
  const firstNew = list.findIndex((e) => !last.has(e.title));
  const totalLabel = h("p", { class: "muted small" });
  const times = [0, 60, 90, 120];
  let examIdx = firstNew >= 0 ? firstNew : 0;
  let timeIdx = Math.max(0, times.indexOf(S.prefs.examSeconds));
  const update = () => {
    const sec = times[timeIdx];
    totalLabel.textContent = sec ? `Toplam süre: ${formatMinutes(Math.round((list[examIdx].questions.length * sec) / 60))}` : "";
  };
  // 5.9: yalnızca "Deneme Sınavı-N" (alt başlık ve soru sayısı yok), renkli iki sütunlu çipler.
  const ex = choiceGroup(list.map((e, i) => {
    const l = last.get(e.title);
    return {
      label: examLabel(e.title),
      cls: `exam-chip ec${i % 8}` + (l ? " done" : ""),
    };
  }), examIdx, (i) => { examIdx = i; update(); }, "exam-grid");
  const tm = choiceGroup([{ label: "Süresiz" }, { label: "Soru başına 1 dk" }, { label: "Soru başına 1,5 dk" }, { label: "Soru başına 2 dk" }],
    timeIdx, (i) => { timeIdx = i; update(); });
  update();

  const ok = await dialog({
    title: "Deneme Sınavı", dismiss: false,
    body: h("div", null,
      h("div", { class: "group-label", text: "Deneme seçin" }), ex.el,
      h("div", { class: "group-label", text: "Süre" }), tm.el, totalLabel,
      h("p", { class: "muted small", text: "Sınav boyunca doğru cevaplar gösterilmez. Sorular arasında ileri-geri gidebilir, cevabını değiştirebilirsin. Üstteki soru numarasına dokunarak soru listesini açabilirsin. 100 sorunun tamamını çözmesen de üstteki \"Bitir\" ile sınavı bitirip doğru ve yanlışlarını, cevapları ve açıklamaları görebilirsin." })),
    buttons: [{ label: "Vazgeç", value: false, cls: "secondary" }, { label: "Başlat", value: true }],
  });
  if (!ok) return;
  S.prefs.examSeconds = times[timeIdx];
  startQuiz({ mode: "exam", examKey: list[examIdx].key, seconds: times[timeIdx] });
}

// ================================================================ soru ekranı
// Tek Soru (sınırsız, her cevaptan sonra açıklama), Test (süresiz ya da süreli; deneme sınavındaki gibi
// cevaplar ve açıklamalar test bitince) ve Deneme Sınavı (ileri/geri, cevap değiştirilebilir, doğru cevaplar sonunda). Android'deki QuizActivity.kt'nin karşılığı.

/**
 * 6.6: Bölüm rozetindeki kısa ad, bölümün etiketinden türetilir ("BÖLÜM 2" → 2, "GİRİŞ" → G, "EK" → EK). Önceden sıra
 * numarası yazılıyordu; GİRİŞ ile başlayan kitapta "BÖLÜM 2"nin yanında 3 görünüyordu. Android BookActivity.chapterBadge ile aynı.
 */
function chapterBadge(ch, index) {
  const label = String(ch?.label || "").trim();
  if (!label) return String(index + 1);
  const num = label.match(/\d+/);
  if (num) return num[0];
  const word = label.split(/\s+/)[0];
  return word.length <= 3 ? word : word.charAt(0);
}

/**
 * Test ya da deneme başlatır. Yarım kalmış (kayıtlı) bir test/deneme varsa önce sorar: yenisi başlarsa eskisinin
 * kaydı silinir, bu yüzden sessizce üzerine yazılmaz. open: ekranı açan işlev (go ya da openNav).
 */
async function startQuiz(params, open = go) {
  const sess = params.mode !== "single" ? S.session() : null;
  if (sess) {
    const what = sess.mode === "exam" ? "deneme sınavın" : "testin";
    const v = await dialog({
      title: "Yarım kalan çalışman var", dismiss: null,
      body: `Yarım kalan bir ${what} var. Yenisini başlatırsan yarım kalanın kaydı silinir.`,
      buttons: [{ label: "Vazgeç", value: null, cls: "secondary" }, { label: "Yarım kalana devam et", value: "resume", cls: "secondary" },
        { label: "Yenisini başlat", value: "new" }],
    });
    if (v == null) return;
    if (v === "resume") return open(() => quizScreen({ ...sess.params, resume: sess }));
    // Eski kayıt ancak yenisi gerçekten başlayınca silinir (seçimde soru yoksa yarım kalan durur).
    params = { ...params, replaces: sess.id };
  }
  open(() => quizScreen(params));
}

function quizScreen(params) {
  const { mode } = params;
  // Kaydettiklerim'den açılan tek bir deneme sorusu: cevap ve açıklama hemen gösterilir, istatistiklere işlenmez.
  const solo = mode === "single" && !!params.examKey;
  navMark(mode === "exam" ? "exam" : solo ? "saved" : mode === "single" ? "single" : params.source === "wrong" ? "wrong"
    : params.source === "all" && params.count === 10 && !params.seconds ? "test" : "custom");
  const exam = mode === "exam";
  const seconds = params.seconds || 0;
  const timed = mode !== "single" && seconds > 0;
  // Testlerde cevap ve açıklama her sorudan sonra değil, test bitince (sonuç ekranında) gösterilir.
  const deferred = mode === "test";
  const section = params.section ?? ALL;

  let questions = [], sections = [], examTitle = "";
  let ids = [], answers = [], pos = 0, selected = -1, revealed = false;
  let sessionCorrect = 0, sessionWrong = 0, finished = false, timer = null;
  // 6.6 süre kuralı (Android ile aynı): süre yalnızca test ekranı açık ve görünürken işler. Uygulama kapatılınca,
  // arka plana alınınca ya da sekme gizlenince durur; dönünce kaldığı yerden sürer. Ölçüm performance.now() ile yapılır:
  // cihaz saatinin ileri/geri alınması kalan süreyi değiştirmez.
  let elapsedBase = 0, runStart = performance.now();
  const elapsed = () => elapsedBase + (runStart == null ? 0 : performance.now() - runStart);
  const pauseClock = () => { if (runStart != null) { elapsedBase = elapsed(); runStart = null; } };
  const resumeClock = () => { if (runStart == null && !finished) runStart = performance.now(); };
  // Her oturumun kendi kimliği: başka sekmedeki testin kaydı bu ekrandan silinmesin.
  const sessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  const title = h(exam ? "button" : "div", { class: "title" });
  // role="timer": ekran okuyucu kalan süreyi istenince okur, her saniye kendiliğinden seslendirmez.
  const score = h("div", { class: "score", role: timed ? "timer" : null, "aria-label": timed ? "Kalan süre" : null });
  // Süre azalınca bir kez sesli duyurulur.
  const timeAlert = h("div", { class: "sr-only", role: "status", style: "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)" });
  let lowAnnounced = false;
  const star = h("button", { class: "star hidden", "aria-label": "Soruyu işaretle", "data-key": "k" }, "☆");
  const closeBtn = h("button", { class: "icon-btn", "aria-label": "Kapat" }, "✕");
  // Deneme her sorudan bitirilebilir: 100 sorunun tamamını çözmeyen de doğru ve yanlışlarını görür.
  const endBtn = exam ? h("button", { class: "link end", "aria-label": "Sınavı bitir", onclick: () => confirmFinishExam() }, "Bitir") : null;
  const progress = h("div", { class: "progress" + (mode === "single" ? " hidden" : "") }, h("div", { style: "width:0" }));
  const body = h("div", { class: "grow" }, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  const prevBtn = h("button", { class: "btn secondary prev" + (exam ? "" : " hidden"), "data-key": "arrowleft" }, "‹ Önceki");
  const actionBtn = h("button", { class: "btn", disabled: true, "data-key": "enter" }, "Cevapla");
  const el = h("div", { class: "screen" },
    h("div", { class: "quiz-top" }, closeBtn, title, score, star, endBtn), progress, timeAlert, body, h("div", { class: "actions" }, prevBtn, actionBtn));

  const current = () => questions[ids[pos]];

  // ------------------------------------------------ yarım kalan oturum
  // ownsSession: kayıtlı oturum bu ekrana mı ait? Tek Soru hiç oturum yazmaz; başka bir testin yarım kalan kaydını
  // (ana sayfadaki "Yarım kalan testin var") bu ekrandan çıkarken silmemek için yalnızca kendi yazdığımız silinir.
  let ownsSession = false;
  // Bu test başlayınca yerini aldığı kayıt: devam edilen oturum ya da "Yenisini başlat" denince vazgeçilen eskisi. Devam
  // edilen test YENİ kimlikle yazılır: aynı kayıt başka bir sekmede de açıksa iki sekme birbirinin üzerine yazmaz.
  // Eski kayıt, yenisi diske yazılınca silinir.
  let takesOver = params.replaces ?? params.resume?.id ?? null;
  const persist = () => {
    if (mode === "single" || finished || !ids.length) return;
    ownsSession = true;
    // elapsedMs: o ana kadar işleyen süre; devam edilince kaldığı yerden sürer (startTs eski sürümler için).
    const ms = Math.max(0, Math.round(elapsed()));
    const written = S.saveSession({ id: sessionId, mode, label: exam ? examTitle : kindLabel(), params: { ...params, resume: undefined, replaces: undefined },
      qids: ids.map((i) => questions[i].id), answers, pos, selected, startTs: Date.now() - ms, elapsedMs: ms });
    if (written) dropTakenOver();
  };
  const dropTakenOver = () => { if (takesOver != null) { S.clearSession(takesOver); takesOver = null; } };
  const dropSession = () => { if (ownsSession) { ownsSession = false; dropTakenOver(); S.clearSession(sessionId); } };

  // ------------------------------------------------ çizim
  let optionEls = [];
  let feedbackEl = null;

  function render() {
    const q = current();
    if (mode !== "single") {
      title.textContent = exam ? `Soru ${pos + 1} / ${ids.length} ▾` : `Soru ${pos + 1} / ${ids.length}`;
      progress.firstChild.style.width = `${((pos + (revealed || exam ? 1 : 0)) / ids.length) * 100}%`;
      score.classList.toggle("hidden", !timed);
      updateTimer();
    } else {
      title.textContent = solo ? "Kaydedilen Soru" : "Tek Soru";
      score.textContent = solo ? "" : `✓ ${sessionCorrect}   ✗ ${sessionWrong}`;
    }
    if (!exam) paintStar();

    optionEls = q.options.map((o, i) => h("button", { class: "option", "data-key": optionKeys(i), onclick: () => onOption(i) },
      h("span", { class: "letter", text: LETTERS[i] }), h("span", { class: "otext", text: o })));
    feedbackEl = h("div", { class: "feedback hidden", role: "status" });
    body.replaceChildren(
      h("div", { class: "qmeta" }, h("span", { class: "badge", text: solo ? examLabel(examTitle) : sections[q.section] || "" }), h("span", { class: "muted qnum", text: `Soru ${q.number}` })),
      h("div", { class: "qtext", text: q.text }),
      ...optionEls, feedbackEl);
    paintOptions();
    paintFeedback();
    paintActions();
  }

  function paintOptions() {
    const q = current();
    optionEls.forEach((o, i) => {
      o.className = "option" +
        (revealed && i === q.answer ? " correct" : revealed && i === selected ? " wrong" : !revealed && i === selected ? " selected" : "") +
        (revealed && i !== q.answer && i !== selected ? " dim" : "");
      o.setAttribute("aria-pressed", String(i === selected));
      o.disabled = revealed;
    });
  }

  function paintFeedback() {
    const q = current();
    if (!revealed) return feedbackEl.classList.add("hidden");
    const ok = selected === q.answer;
    feedbackEl.className = "feedback " + (ok ? "ok" : "bad");
    feedbackEl.replaceChildren(h("b", { text: ok ? "✓ Doğru cevap!" : `✗ Yanlış. Doğru cevap: ${LETTERS[q.answer]}` }),
      q.explanation.trim() ? h("p", { text: q.explanation }) : "");
  }

  function paintActions() {
    const last = mode !== "single" && pos === ids.length - 1;
    if (exam) {
      prevBtn.disabled = pos === 0;
      actionBtn.disabled = false;
      actionBtn.textContent = last ? "Sınavı Bitir" : selected >= 0 ? "Sonraki Soru" : "Boş Bırak";
    } else if (deferred) {
      actionBtn.disabled = false;
      actionBtn.textContent = last ? "Testi Bitir" : selected >= 0 ? "Cevapla ve İlerle" : "Boş Bırak";
    } else {
      actionBtn.disabled = !(revealed || selected >= 0);
      actionBtn.textContent = !revealed ? "Cevapla" : solo ? "Kapat" : last ? "Sonucu Gör" : "Sonraki Soru";
    }
  }

  function paintStar() {
    const on = S.isBookmarked(current().id);
    star.classList.remove("hidden");
    star.classList.toggle("on", on);
    star.textContent = on ? "★" : "☆";
    star.setAttribute("aria-label", on ? "İşareti kaldır" : "Soruyu işaretle");
  }

  function updateTimer() {
    if (!timed || finished || !ids.length) return;
    const remaining = seconds * 1000 * ids.length - elapsed();
    if (remaining <= 0) {
      score.textContent = "⏱ 0:00";
      onTimeUp();
      return;
    }
    score.textContent = "⏱ " + formatDuration(remaining + 999);
    score.classList.toggle("low", remaining < 60000);
    if (remaining < 60000 && !lowAnnounced) { lowAnnounced = true; timeAlert.textContent = "Son bir dakika."; }
  }

  // ------------------------------------------------ etkileşim
  function onOption(i) {
    if (revealed || finished) return;
    // Süre dolduysa (sayaç yarım saniyede bir bakar) son anda gelen dokunuş kabul edilmez.
    if (timed && seconds * 1000 * ids.length - elapsed() <= 0) { updateTimer(); return; }
    selected = (deferred || exam) && selected === i ? -1 : i;
    if (exam) answers[pos] = selected;
    // Testte seçilen ama henüz "Sonraki" denmeyen cevap da saklanır; uygulama kapanırsa kaybolmaz.
    persist();
    paintOptions();
    paintActions();
  }

  function record(q, answer) {
    if (!exam && !solo) S.recordAnswer(q, sections[q.section] || "", answer === q.answer);
  }

  function commitTimed() {
    answers[pos] = selected;
    if (selected >= 0) record(current(), selected);
    persist();
  }

  function reveal() {
    const q = current();
    revealed = true;
    answers[pos] = selected;
    if (selected === q.answer) sessionCorrect++; else sessionWrong++;
    record(q, selected);
    if (mode === "single" && !solo) S.saveSingleResume(singleKey(section), null);
    persist();
    render();
    animate(optionEls[q.answer], "pop");
    if (selected !== q.answer) animate(optionEls[selected], "shake");
    animate(feedbackEl, "pop");
    setTimeout(() => feedbackEl.scrollIntoView({ behavior: "smooth", block: "nearest" }), 200);
  }

  function goTo(i) {
    pos = i;
    selected = exam ? answers[i] : -1;
    revealed = false;
    persist();
    render();
    window.scrollTo(0, 0);
  }

  function next() {
    if (mode !== "single") return pos === ids.length - 1 ? finish(false) : goTo(pos + 1);
    if (solo) return back();
    const drawn = drawSingle(section);
    if (!drawn.length) return;
    ids = drawn;
    S.saveSingleResume(singleKey(section), questions[drawn[0]].id);
    answers = [-1];
    goTo(0);
  }

  actionBtn.onclick = () => {
    if (exam) return pos === ids.length - 1 ? confirmFinishExam() : goTo(pos + 1);
    if (deferred) {
      commitTimed();
      return pos === ids.length - 1 ? finish(false) : goTo(pos + 1);
    }
    if (!revealed) { if (selected >= 0) reveal(); } else next();
  };
  prevBtn.onclick = () => { if (pos > 0) goTo(pos - 1); };
  star.onclick = () => {
    if (exam || !ids.length) return;
    const on = S.toggleBookmark(current().id);
    paintStar();
    toast(on ? "Soru işaretlendi" : "İşaret kaldırıldı");
  };
  if (exam) title.onclick = showNavigator;

  function onTimeUp() {
    if (finished) return;
    if (!exam) commitTimed();
    finish(true);
  }

  async function showNavigator() {
    if (!ids.length || finished) return;
    const answered = answers.filter((a) => a >= 0).length;
    const v = await dialog({
      title: `Sorular (${answered} / ${ids.length} cevaplandı)`, dismiss: null,
      body: h("div", { class: "nav-grid" }, ids.map((_, i) => h("button", {
        class: (answers[i] >= 0 ? "answered" : "") + (i === pos ? " current" : ""), "data-i": i,
      }, String(i + 1), h("small", { text: answers[i] >= 0 ? LETTERS[answers[i]] : "–" })))),
      buttons: [{ label: "Kapat", value: null, cls: "secondary" }, { label: "Sınavı Bitir", value: "finish" }],
      onOpen: (close, box) => {
        box.querySelectorAll(".nav-grid button").forEach((b) => b.addEventListener("click", () => close(+b.dataset.i)));
        box.querySelector(".current")?.scrollIntoView({ block: "center" });
      },
    });
    if (v === "finish") confirmFinishExam();
    else if (typeof v === "number") goTo(v);
  }

  async function confirmFinishExam() {
    if (!ids.length || finished) return;
    const empty = answers.filter((a) => a < 0).length;
    if (empty === 0 || (await confirmDialog("Sınav bitirilsin mi?",
      `${empty} soru boş. Bitirirsen doğru ve yanlışların gösterilir; boş sorular yanlış sayılmaz.`, "Sınavı Bitir", "Devam Et"))) {
      finish(false);
    }
  }

  function kindLabel() {
    const base = exam ? "Deneme sınavı" : params.source === "wrong" ? "Yanlışlarım testi"
      : params.source === "bookmark" ? "İşaretliler testi" : `${ids.length} soruluk test`;
    return timed ? `${base} (süreli)` : base;
  }

  function finish(timeUp) {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    pauseClock();
    const duration = Math.round(elapsed());
    let correct = 0, wrong = 0;
    ids.forEach((qi, i) => {
      if (answers[i] < 0) return;
      if (answers[i] === questions[qi].answer) correct++; else wrong++;
    });
    S.recordTest({
      ts: Date.now(), kind: kindLabel(), section: exam ? examTitle : sectionLabel(section),
      total: ids.length, correct, wrong, empty: ids.length - correct - wrong, durationMs: duration, timed,
    });
    S.addRecent({
      type: exam ? "exam" : "test", title: exam ? examTitle : kindLabel(),
      sub: `${correct}/${ids.length} doğru` + (exam ? "" : ` • ${sectionLabel(section)}`),
    });
    // Yarım kalan kayıt ancak sonuç yazıldıktan sonra silinir (Android ile aynı sıra): arada kapanırsa sonuç kaybolmaz.
    dropSession();
    replaceTop(() => resultScreen({ params, questions, sections, ids, answers, duration, timed: timed || deferred, timeUp }));
  }

  function inProgress() {
    return mode !== "single" && !finished && ids.length > 0 && (timed || pos > 0 || selected >= 0 || answers.some((a) => a >= 0));
  }

  function guard() {
    return confirmExit(forceBack);
  }
  /** Süren test bırakılacaksa onay ister (true döner) ve onaylanınca then() çağrılır. */
  function confirmExit(then) {
    if (!inProgress()) {
      dropSession();
      return false;
    }
    const answered = answers.filter((a) => a >= 0).length;
    // Yarıda bırakılan denemede cevaplar boşa gitmesin: çıkmadan önce sonucu görme seçeneği sunulur (Android ile aynı).
    const ask = exam && answered ? dialog({
      title: "Sınavdan çıkılsın mı?", dismiss: null,
      body: `${ids.length} sorudan ${answered} tanesini cevapladın. Sınavı şimdi bitirip doğru ve yanlışlarını görebilirsin. Çıkarsan sonuç kaydedilmez.`,
      buttons: [{ label: "Devam Et", value: null, cls: "secondary" }, { label: "Çık", value: "exit", cls: "secondary" },
        { label: "Bitir ve Sonucu Gör", value: "finish" }],
    }) : confirmDialog("Testten çıkılsın mı?",
      exam ? "Bu deneme sınavının sonucu kaydedilmeyecek." : "Bu testin sonucu kaydedilmeyecek. Cevapladığın sorular istatistiklerinde kalır.",
      "Çık", "Devam Et").then((yes) => (yes ? "exit" : null));
    ask.then((v) => {
      if (v === "finish") return finish(false);
      if (v !== "exit") return;
      finished = true;
      dropSession();
      then();
    });
    return true;
  }
  closeBtn.onclick = () => { if (!guard()) back(); };

  // ------------------------------------------------ başlangıç
  const fail = (msg) => {
    toast(msg);
    dropSession();
    setTimeout(() => { if (document.body.contains(el)) forceBack(); }, 50);
  };

  (async () => {
    try {
      if (exam || solo) {
        const e = (await loadExams()).find((x) => x.key === params.examKey);
        if (!e) return fail("Deneme sınavı bulunamadı.");
        questions = e.questions;
        sections = e.sections;
        examTitle = e.title;
      } else {
        const b = await loadBank();
        questions = b.questions;
        sections = b.sections;
      }
    } catch (e) {
      return fail(e.message || "Sorular yüklenemedi.");
    }

    const resume = params.resume;
    let resumed = false;
    if (resume) {
      const index = new Map(questions.map((q, i) => [q.id, i]));
      const restored = Array.isArray(resume.qids) ? resume.qids.map((id) => index.get(id)) : [];
      const okAnswers = Array.isArray(resume.answers) && resume.answers.length === restored.length &&
        resume.answers.every((a, i) => Number.isInteger(a) && a >= -1 && (a < 0 || questions[restored[i]]?.options[a] != null));
      if (restored.length && restored.every((i) => i !== undefined) && okAnswers) {
        ownsSession = true;
        ids = restored;
        answers = resume.answers.slice();
        pos = Math.min(Math.max(Number.isInteger(resume.pos) ? resume.pos : 0, 0), ids.length - 1);
        // Süre, uygulama kapalıyken işlemez: kayıttaki geçen süreden devam edilir (eski kayıtlarda başlangıç saati).
        elapsedBase = Number.isFinite(resume.elapsedMs) && resume.elapsedMs >= 0 ? resume.elapsedMs
          : Number.isFinite(resume.startTs) ? Math.max(0, Date.now() - resume.startTs) : 0;
        runStart = performance.now();
        selected = exam ? answers[pos] : Number.isInteger(resume.selected) && questions[ids[pos]].options[resume.selected] != null ? resume.selected : -1;
        resumed = true;
        // Süreli testte cevaplanmış sorular geçildi sayılır.
      }
    }
    if (resume && !resumed) {
      // Kayıt geri yüklenemedi (kitap güncellenip bir soru kaldırılmış ya da kayıt bozulmuş olabilir): kullanıcıya
      // söylenir; sessizce sıfırdan yeni test başlatılmaz.
      S.clearSession(resume.id);
      if (!document.body.contains(el)) return;
      await dialog({ title: "Yarım kalan test açılamadı",
        body: "Kayıtlı sorular bulunamadı (kitap güncellenmiş olabilir). Yarım kalan kayıt silindi; yeni bir test başlatabilirsin. Önceden cevapladığın sorular istatistiklerinde durur." });
      if (document.body.contains(el)) forceBack();
      return;
    }
    if (!resumed) {
      const startIndex = params.startId == null ? -1
        : solo ? questions.findIndex((q) => String(q.id) === String(params.startId)) : bank.indexById.get(params.startId) ?? -1;
      if (solo && startIndex < 0) return fail("Bu soru deneme sınavlarında artık bulunamadı.");
      if (exam) ids = questions.map((_, i) => i);
      else if (mode === "single" && startIndex >= 0) ids = [startIndex];
      else if (mode === "single") {
        // Dönen kullanıcıya en son ekranda kalan (cevaplanmamış) soru gösterilir; yoksa çözülmemiş bir soru.
        const ri = bank.indexById.get(S.singleResume(singleKey(section)));
        if (ri !== undefined) { ids = [ri]; toast("Kaldığın sorudan devam ediyorsun"); } else ids = drawSingle(section);
        S.saveSingleResume(singleKey(section), questions[ids[0]]?.id);
      }
      else if (params.source === "wrong") ids = draw(section, params.count, S.wrongIds());
      else if (params.source === "bookmark") ids = draw(section, params.count, S.bookmarkIds());
      else ids = draw(section, params.count);
      if (!ids.length) return fail("Bu seçimde çözülecek soru yok.");
      answers = ids.map(() => -1);
      elapsedBase = 0; runStart = performance.now();
    }
    if (!document.body.contains(el)) return;
    render();
    persist();
    // Süre ilk çizimde dolmuş olabilir (finish çalıştı): o durumda sayaç hiç kurulmaz.
    if (timed && !finished) timer = setInterval(updateTimer, 500);
  })();

  // Arka plana geçerken süre durur ve kaydedilir (iPhone uygulamayı bellekten atarsa süre kaldığı yerden sürer);
  // dönünce süre kaldığı yerden işler.
  const onVisible = () => {
    if (document.visibilityState === "visible") { resumeClock(); updateTimer(); } else { pauseClock(); persist(); }
  };
  document.addEventListener("visibilitychange", onVisible);

  return {
    el, guard, leave: confirmExit,
    cleanup: () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
}

// ================================================================ sonuç

function resultScreen(r) {
  const { params, questions, sections, ids, answers } = r;
  const exam = params.mode === "exam";
  const total = ids.length;
  const correct = ids.filter((qi, i) => answers[i] === questions[qi].answer).length;
  const empty = answers.filter((a) => a < 0).length;
  const wrong = total - correct - empty;
  const percent = total ? Math.round((correct * 100) / total) : 0;
  // Tamamı çözülmeden bitirilen denemede önce cevaplananlar (doğru ve yanlışlar) listelenir; boşlar "Tümünü göster" ile gelir.
  const partial = exam && empty > 0 && empty < total;
  let view = partial ? "answered" : exam ? "all" : "missed";
  const nextView = () => (view === "all" ? "missed" : view === "missed" && partial ? "answered" : "all");

  const R = 64, C = 2 * Math.PI * R;
  const ring = h("div", { class: "ring" });
  ring.innerHTML = `<svg width="150" height="150" viewBox="0 0 150 150"><circle cx="75" cy="75" r="${R}" fill="none" stroke="var(--track)" stroke-width="12"/>` +
    `<circle class="arc" cx="75" cy="75" r="${R}" fill="none" stroke="url(#g)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}"/>` +
    `<defs><linearGradient id="g"><stop offset="0" stop-color="var(--brand-start)"/><stop offset="1" stop-color="var(--brand-end)"/></linearGradient></defs></svg>`;
  const pct = h("div", { class: "pct" }, h("div", null, "%0", h("small", { text: "başarı" })));
  ring.append(pct);
  const arc = ring.querySelector(".arc");
  const t0 = performance.now() + 150;
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / 1100));
    const v = percent * (1 - Math.pow(1 - k, 2.6));
    arc.setAttribute("stroke-dashoffset", String(C * (1 - v / 100)));
    pct.firstChild.firstChild.textContent = `%${Math.round(v)}`;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);

  const message = r.timeUp ? "Süre doldu!" : partial && percent < 50 ? "Sınav tamamlanmadan bitirildi." : percent >= 90 ? "Mükemmel! 🎉" : percent >= 70 ? "Çok iyi, böyle devam!"
    : percent >= 50 ? "Fena değil, biraz daha tekrar." : "Konuyu tekrar etmekte fayda var.";
  const detail = `${total} sorudan ${correct} doğru, ${wrong} yanlış` + (empty ? `, ${empty} boş` : "") + `\nSüre: ${formatDuration(r.duration)}`;

  const reviewHead = h("h3");
  const toggle = h("button", { class: "link" });
  const list = h("div");
  const optionText = (q, i) => `${LETTERS[i]}) ${q.options[i]}`;

  const renderReview = () => {
    reviewHead.textContent = view === "answered" ? `Cevapladığın sorular (${total - empty})`
      : view === "all" ? (exam ? "Sınavdaki tüm sorular" : "Testteki tüm sorular")
      : partial ? (wrong ? `Yanlış cevapladığın sorular (${wrong})` : "Yanlış cevabın yok.")
      : wrong + empty === 0 ? "Tebrikler, tüm soruları doğru cevapladın!" : "Yanlış ve boş bıraktığın sorular";
    toggle.textContent = { answered: "Yalnızca cevapladıklarım", all: "Tümünü göster", missed: "Yalnızca yanlışlar" }[nextView()];
    list.replaceChildren();
    ids.forEach((qi, i) => {
      const q = questions[qi];
      const a = answers[i];
      const ok = a === q.answer;
      if (view === "missed" ? ok || (partial && a < 0) : view === "answered" && a < 0) return;
      let starBtn = null;
      if (!exam) {
        starBtn = h("button", { class: "rstar" });
        const paint = () => {
          const on = S.isBookmarked(q.id);
          starBtn.setAttribute("aria-label", on ? "İşareti kaldır" : "Soruyu işaretle");
          starBtn.setAttribute("aria-pressed", String(on));
          starBtn.textContent = on ? "★" : "☆";
          starBtn.classList.toggle("on", on);
        };
        starBtn.onclick = () => { S.toggleBookmark(q.id); paint(); };
        paint();
      }
      list.append(h("div", { class: "card review" },
        h("div", { class: "meta" },
          h("span", { text: `${i + 1}. soru • ${sections[q.section] || ""} • Soru ${q.number}` }),
          h("span", { class: "status", style: `color:var(${ok ? "--correct" : a < 0 ? "--text2" : "--wrong"})`, text: ok ? "DOĞRU" : a < 0 ? "BOŞ" : "YANLIŞ" })),
        h("div", { class: "q", text: q.text }),
        ok ? null : h("div", { class: "ans bad", text: a >= 0 ? `Senin cevabın: ${optionText(q, a)}` : "Senin cevabın: (boş)" }),
        h("div", { class: "ans ok", text: `Doğru cevap: ${optionText(q, q.answer)}` }),
        q.explanation.trim() ? h("div", { class: "expl", text: q.explanation }) : null,
        starBtn ? h("div", { style: "text-align:right" }, starBtn) : null));
    });
  };
  toggle.onclick = () => { view = nextView(); renderReview(); };
  renderReview();

  const again = () => startQuiz({ ...params, startId: undefined, resume: undefined, replaces: undefined }, replaceTop);
  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("h1", { text: exam ? "Deneme Sınavı Sonucu" : "Test Sonucu" })),
    h("div", { class: "card result-hero pop" }, ring,
      h("b", { style: "font-size:18px", text: message }),
      h("p", { class: "muted", style: "white-space:pre-wrap;margin:6px 0 0", text: detail }),
      h("div", { class: "counts" },
        h("div", { class: "c" }, h("b", { text: String(correct) }), "Doğru"),
        h("div", { class: "w" }, h("b", { text: String(wrong) }), "Yanlış"),
        r.timed || empty ? h("div", { class: "e" }, h("b", { text: String(empty) }), "Boş") : null)),
    h("div", { class: "review-head" }, reviewHead, toggle),
    list,
    h("div", { class: "actions" },
      h("button", { class: "btn secondary", onclick: back }, "Ana Menü"),
      h("button", { class: "btn", onclick: again }, exam ? "Tekrar Çöz" : "Yeni Test")));
  return { el };
}

// ================================================================ istatistikler

function statsScreen() {
  navMark("stats");
  const content = h("div");
  const render = () => {
    const o = S.overall();
    const stat = (value, label, color) => h("div", { class: "card stat" }, h("b", { style: `color:${color}`, text: value }), h("span", { text: label }));
    const secStats = S.sectionStats();
    const tests = S.recentTests(20);
    content.replaceChildren(
      h("div", { class: "stat-grid" },
        stat(`${o.solvedQuestions} / ${bank.questions.length}`, "Çözülen soru", "var(--brand-end)"),
        stat(o.totalAnswers ? `%${Math.round((o.correctAnswers * 100) / o.totalAnswers)}` : "—", "Başarı oranı", "var(--correct)"),
        stat(String(o.totalAnswers), "Toplam cevap", "#5b5fef"),
        stat(o.testCount ? `${o.testCount} (ort. %${o.testAvgPercent})` : "0", "Tamamlanan test", "#ff7a00")),
      h("p", { class: "muted small", text: `Yanlışlarım: ${pool(ALL, S.wrongIds()).length} soru • Kaydedilen: ${S.bookmarkIds().size} soru` }),
      h("h3", { class: "sec", text: "Konulara göre" }),
      h("div", { class: "card list" }, bank.sections.map((name, i) => {
        const st = secStats.get(name);
        const total = bank.countBySection[i];
        const solved = Math.min(st?.solved || 0, total);
        const n = (st?.correct || 0) + (st?.wrong || 0);
        return h("div", { class: "row" }, h("div", { class: "grow" }, h("div", { text: name }),
          h("div", { class: "muted small", text: `Çözülen: ${solved}/${total} soru • Başarı: ${n ? `%${Math.round(((st?.correct || 0) * 100) / n)}` : "—"}` }),
          h("div", { class: "bar" }, h("div", { style: `width:${total ? (solved * 100) / total : 0}%` }))));
      })),
      h("h3", { class: "sec", text: "Son testler" }),
      h("div", { class: "card list" }, tests.length ? tests.map((t) => {
        const p = t.total ? (t.correct * 100) / t.total : 0;
        return h("div", { class: "row" },
          h("div", { class: "grow" }, h("div", { text: t.kind }), h("div", { class: "muted small", text: `${formatDate(t.ts)} • ${t.section}` })),
          h("div", { style: "text-align:right" }, h("b", { style: `color:var(${p >= 50 ? "--correct" : "--wrong"})`, text: `${t.correct}/${t.total}` }),
            h("div", { class: "muted small", text: formatDuration(t.durationMs) })));
      }) : h("div", { class: "row muted", text: "Henüz tamamlanmış test yok." })),
      h("button", { class: "btn secondary", style: "margin-top:18px", onclick: async () => {
        if (await confirmDialog("İstatistikleri Sıfırla", "Tüm istatistikler, yanlışlar listesi, test geçmişi ve oyun rekorları (Soru Oyunu, Üstadın Vergi Rotası ve yarım kalan tırmanışın) silinecek. Kaydettiklerin korunur. Devam edilsin mi?", "Sıfırla")) {
          S.resetStats();
          render();
        }
      } }, "İstatistikleri Sıfırla"));
  };
  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Kapat", onclick: back }, "‹"), h("h1", { text: "İstatistikler" })),
    content);
  if (bank) render();
  return { el };
}

// ================================================================ arama

/** Rakamla başlayan/biten aramalar sayının parçasına eşleşmez: "30", "300" ya da "130" içinde bulunmaz. */
function searchContains(text, term) {
  const isDigit = (c) => c >= "0" && c <= "9";
  const checkStart = isDigit(term[0]);
  const checkEnd = isDigit(term[term.length - 1]);
  let from = 0;
  for (;;) {
    const i = text.indexOf(term, from);
    if (i < 0) return false;
    const end = i + term.length;
    const startOk = !checkStart || i === 0 || !isDigit(text[i - 1]);
    const endOk = !checkEnd || end === text.length || !(isDigit(text[end]) || (text[end] === "." && end + 1 < text.length && isDigit(text[end + 1])));
    if (startOk && endOk) return true;
    from = i + 1;
  }
}

function searchScreen() {
  navMark("search");
  const MAX = 200;
  const input = h("input", { type: "search", placeholder: "Soru ara: kelime, madde no…", enterkeyhint: "search", autocomplete: "off" });
  const info = h("p", { class: "muted small" });
  const list = h("div", { class: "card list hidden" });
  let timer = null;

  const search = () => {
    const query = normalizeSearch(input.value).trim();
    if (query.length < 2) {
      list.classList.add("hidden");
      info.textContent = "En az 2 harf yazın. Birden çok kelime yazarsanız hepsini içeren sorular listelenir.";
      return;
    }
    const terms = query.split(" ").filter(Boolean);
    const index = bank.searchIndex;
    const exact = [], partial = [];
    index.forEach((text, i) => {
      if (terms.every((t) => searchContains(text, t))) (terms.length > 1 && searchContains(text, query) ? exact : partial).push(i);
    });
    const all = exact.concat(partial);
    info.textContent = !all.length ? "Sonuç bulunamadı." : all.length > MAX ? `${all.length} soru bulundu (ilk ${MAX} gösteriliyor)` : `${all.length} soru bulundu`;
    list.replaceChildren(...all.slice(0, MAX).map((i) => {
      const q = bank.questions[i];
      return h("button", { class: "result-item", onclick: () => go(() => quizScreen({ mode: "single", section: ALL, startId: q.id })) },
        h("div", { class: "meta", text: `${bank.sections[q.section] || ""} • Soru ${q.number}` }), h("div", { class: "t", text: q.text }));
    }));
    list.classList.toggle("hidden", !all.length);
  };
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 250); });

  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Kapat", onclick: back }, "‹"), h("h1", { text: "Soru ara" })),
    h("div", { class: "search-input" }, h("label", { class: "field", style: "margin:0" }, input), info), list);
  if (bank) search();
  setTimeout(() => input.focus(), 150);
  return { el, cleanup: () => clearTimeout(timer) };
}

// ================================================================ okuma: ortak çizim
// Hızlı Tekrar konuları ve özelge özetleri: kalın vurgular, renkli kutu başlıkları, tuzak kutuları,
// maddeler, kaydırılabilir tablolar ve arama sözcüğü vurgusu. Android'deki ui/ReadingViews.kt'nin karşılığı.

/** normalizeSearch ile aynı sadeleştirme, ancak harf harf (konumlar korunur). */
function foldChars(s) {
  const map = { "ç": "c", "ğ": "g", "ı": "i", "ö": "o", "ş": "s", "ü": "u", "â": "a", "î": "i", "û": "u", "’": "'", "‘": "'" };
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const l = c === "İ" || c === "I" ? "i" : c.toLowerCase();
    out += l.length === 1 ? map[l] || l : c;
  }
  return out;
}

/** Arama metnini vurgulanacak terimlere ayırır. */
function highlightTerms(query) {
  return normalizeSearch(query || "").trim().split(" ").filter((t) => t.length >= 2);
}

/** Konu Anlatımı / Hızlı Tekrar araması: yazılan ibarenin tamamı (tırnaklar atılır, boşluklar teke indirilir). */
function searchPhrase(query) {
  return normalizeSearch((query || "").replace(/["“”«»]/g, " ")).trim();
}

/** İbare vurgusu: ibarenin tamamı tek terim olarak. */
function phraseTerms(query) {
  const p = searchPhrase(query);
  return p.length >= 2 ? [p] : [];
}

/** Kalın işaretli (\u0001) metni <b> ve <mark> içeren düğümlere çevirir. */
function rich(raw, terms = []) {
  let plain = "";
  const bold = [];
  let on = false;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === BOLD) { on = !on; continue; }
    plain += raw[i];
    bold.push(on);
  }
  const mark = new Array(plain.length).fill(false);
  if (terms.length) {
    const folded = foldChars(plain);
    for (const t of terms) {
      // İbaredeki boşluk, metindeki satır sonu veya birden çok boşlukla da eşleşir.
      const re = new RegExp(t.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "g");
      for (const m of folded.matchAll(re)) mark.fill(true, m.index, m.index + m[0].length);
    }
  }
  const frag = document.createDocumentFragment();
  let start = 0;
  for (let i = 1; i <= plain.length; i++) {
    if (i < plain.length && bold[i] === bold[start] && mark[i] === mark[start]) continue;
    let node = document.createTextNode(plain.slice(start, i));
    if (mark[start]) { const m = document.createElement("mark"); m.append(node); node = m; }
    if (bold[start]) { const b = document.createElement("b"); b.append(node); node = b; }
    frag.append(node);
    start = i;
  }
  return frag;
}

function boxKind(text) {
  if (text.startsWith("⏱")) return "time";
  if (text.startsWith("⚠")) return "trap";
  if (text.startsWith("📑")) return "gib";
  if (text.startsWith("🔑")) return "key";
  if (text.startsWith("🔄")) return "cmp";
  return "rule";
}

function renderBlocks(blocks, terms = []) {
  return blocks.map((b) => {
    switch (b.type) {
      case BLOCK.TABLE:
        return h("div", { class: "rb tablewrap" }, h("table", null, b.rows.map((row, r) =>
          h("tr", null, row.map((cell) => h(r === 0 ? "th" : "td", null, rich(cell, terms)))))));
      case BLOCK.HEADING: return h("h3", { class: "rb h" }, rich(b.text, terms));
      case BLOCK.SUBHEADING: return h("h4", { class: "rb sh" }, rich(b.text, terms));
      case BLOCK.BOX: return h("div", { class: "rb box " + boxKind(b.text) }, rich(b.text, terms));
      case BLOCK.ITEM: return h("div", { class: "rb item" }, rich(b.text, terms));
      case BLOCK.BULLET: return h("div", { class: "rb bullet" }, rich(b.text, terms));
      case BLOCK.BULLET2: return h("div", { class: "rb bullet l2" }, rich(b.text, terms));
      case BLOCK.TRAP: return h("div", { class: "rb trap" }, rich(b.text, terms));
      case BLOCK.NOTE: return h("p", { class: "rb note" }, rich(b.text, terms));
      default: return h("p", { class: "rb p" }, rich(b.text, terms));
    }
  });
}

/** Okuma ekranının alt çubuğu: önceki / sonraki. */
function readerActions(onPrev, onNext) {
  const prev = h("button", { class: "btn secondary", "data-key": "arrowleft", onclick: onPrev }, "‹ Önceki");
  const next = h("button", { class: "btn", "data-key": "arrowright", onclick: onNext }, "Sonraki ›");
  return { el: h("div", { class: "actions reader-actions" }, prev, next), prev, next };
}

const trCount = (n) => n.toLocaleString("tr-TR");

// ================================================================ Hızlı Tekrar

/**
 * İçindekiler. Önce ana başlıklar (bölümler) listelenir; bir başlığa dokununca o bölümün konuları açılır.
 * Çalışılacak Konular'da bir bölüm seçiliyse doğrudan o bölümle açılır. Kaldığın yerden devam, kitap içinde arama.
 * st: { kind, query, chapter (açık bölüm; -1 ana başlıklar) }
 */
function reviewScreen(st) {
  const kind = st.kind || "review";
  navMark(kind);
  const B = BOOKS[kind];
  const input = h("input", { type: "search", placeholder: B.search, enterkeyhint: "search", autocomplete: "off" });
  input.value = st.query || "";
  const info = h("p", { class: "muted small" }, `${B.title} hazırlanıyor…`);
  const sub = h("div", { class: "muted small", style: "font-weight:400" });
  const list = h("div");
  let timer = null;

  const open = (c, t, query) => {
    st.query = input.value;
    const ts = { kind, c, t, query };
    go(() => topicScreen(ts));
  };
  const showChapter = (c) => {
    if (c < 0) { st.chapter = -1; render(); requestAnimationFrame(() => window.scrollTo(0, st.listY || 0)); return; }
    st.listY = window.scrollY;
    st.chapter = c;
    render();
    window.scrollTo(0, 0);
  };

  const render = () => {
    const b = books.get(kind);
    // Yazılan ibare bir bütün olarak aranır ("finansman gider kısıtlaması" yalnızca bu sırayla geçen konuları bulur).
    const query = searchPhrase(input.value);
    st.query = input.value;
    list.replaceChildren();
    const focus = B.noFocus ? -1 : studyChapter(b);
    const header = (c) => h("div", { class: "rhead" }, h("div", { class: "num", text: chapterBadge(b.chapters[c], c) }),
      h("div", null, h("small", { text: b.chapters[c].label || `BÖLÜM ${c + 1}` }), h("b", { text: b.chapters[c].title })));
    const row = (c, t, query) => {
      const ch = b.chapters[c];
      return h("button", { class: "card rrow", onclick: () => open(c, t, query) },
        h("div", { class: "sphere " + SPHERES[c % SPHERES.length], text: String(t + 1) }),
        h("div", { class: "grow" }, h("div", { class: "meta", text: ch.title }), h("div", { class: "t", text: ch.topics[t].title }),
          ch.topics[t].outline ? h("div", { class: "outline-line", text: ch.topics[t].outline }) : null),
        S.isTopicMarked(kind, ch.title, ch.topics[t].title) ? h("div", { class: "rstar on", text: "★" }) : null);
    };
    const summary = (items) => items.length ? items.slice(0, 3).join(" · ") + (items.length > 3 ? `  +${items.length - 3}` : "") : "";
    if (query.length < 2) {
      const c = st.chapter;
      if (c >= 0 && c < b.chapters.length) {
        // Bölümün kendi etiketi ("GİRİŞ", "BÖLÜM 2", "EK") sıra numarasından önce gelir: GİRİŞ'li kitapta "BÖLÜM 2" üçüncü sıradadır.
        const lab = b.chapters[c].label ? b.chapters[c].label.toLocaleLowerCase("tr-TR") : "";
        sub.textContent = `${lab ? lab.charAt(0).toLocaleUpperCase("tr-TR") + lab.slice(1) : `Bölüm ${c + 1}`} • ${b.chapters[c].topics.length} konu`;
        list.append(h("button", { class: "card rrow", onclick: () => showChapter(-1) },
          h("div", { class: "sphere brand", text: "☰" }), h("div", { class: "grow" }, h("div", { class: "meta", text: B.title }), h("div", { class: "t", text: `Tüm ana başlıklar (${b.chapters.length})` }))),
          header(c), ...b.chapters[c].topics.map((_, t) => row(c, t, "")));
        info.textContent = focus === c ? "🧭 Çalışılacak Konular seçimine göre bu bölüm açıldı. Tüm ana başlıklar için ☰ satırına dokun." : B.info;
        animate(list, "enter");
        return;
      }
      sub.textContent = `${b.chapters.length} bölüm • ${b.order.length} konu`;
      const last = S.lastTopic(kind);
      if (last) {
        const lc = b.chapters.findIndex((x) => S.sameTitle(x.title, last.chapter));
        const lt = lc >= 0 ? b.chapters[lc].topics.findIndex((x) => S.sameTitle(x.title, last.topic)) : -1;
        if (lt >= 0) {
          list.append(h("button", { class: "card rrow resume", onclick: () => open(lc, lt, "") },
            h("div", { class: "sphere test", text: "▶" }),
            h("div", { class: "grow" }, h("div", { class: "meta", text: "KALDIĞIN YERDEN DEVAM ET" }),
              h("div", { class: "t", text: b.chapters[lc].topics[lt].title }), h("div", { class: "muted small", text: b.chapters[lc].title }))));
        }
      }
      list.append(...b.chapters.map((ch, k) => h("button", { class: "card rrow chapter", onclick: (ev) => { animate(ev.currentTarget, "pop"); showChapter(k); } },
        h("div", { class: "sphere " + SPHERES[k % SPHERES.length], text: chapterBadge(ch, k) }),
        h("div", { class: "grow" }, h("div", { class: "meta", text: `${ch.label || `BÖLÜM ${k + 1}`} • ${ch.topics.length} konu` }), h("div", { class: "t", text: ch.title }),
          h("div", { class: "outline-line", text: summary(ch.topics.map((x) => x.title)) })),
        focus === k ? h("div", { class: "rstar", text: "🧭" }) : null)));
      info.textContent = `${b.chapters.length} ana başlık • bir başlığa dokunarak konularını aç.`;
      return;
    }
    let found = 0;
    b.chapters.forEach((ch, c) => {
      const hits = ch.topics.map((_, t) => t).filter((t) => searchContains(ch.topics[t].search, query));
      if (!hits.length) return;
      found += hits.length;
      list.append(header(c), ...hits.map((t) => row(c, t, input.value)));
    });
    info.textContent = found ? `${found} konu bulundu` : "Sonuç bulunamadı.";
  };
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(render, 250); });

  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), h("h1", null, B.title, sub)),
    h("div", { class: "search-input" }, h("label", { class: "field", style: "margin:0" }, input), info),
    list);
  loadBook(kind).then((b) => {
    if (!document.body.contains(el)) return;
    if (st.chapter == null) st.chapter = B.noFocus ? -1 : studyChapter(b);
    render();
    if (st.scrollY) requestAnimationFrame(() => window.scrollTo(0, st.scrollY));
  }).catch((e) => { info.textContent = "İçerik yüklenemedi. " + (e.message || ""); });
  return {
    el,
    // Geri (düğme ya da kaydırma): bir bölüm açıksa önce ana başlıklara dönülür.
    guard: () => {
      if (st.chapter >= 0 && books.get(kind) && searchPhrase(input.value).length < 2) { showChapter(-1); return true; }
      return false;
    },
    cleanup: () => { clearTimeout(timer); st.scrollY = window.scrollY; },
  };
}

/** Konu okuma ekranı. st: { kind, c, t, query } — önceki / sonraki kitap sırasıyla; alt başlık listesi ve 🔊 sesli okuma. */
function topicScreen(st) {
  const kind = st.kind || "review";
  const title = h("div", { class: "title" });
  const position = h("div", { class: "muted small" });
  const star = h("button", { class: "star", "aria-label": "Konuyu kaydet", "data-key": "k" }, "☆");
  const body = h("div", { class: "grow reader" }, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  let index = 0;
  const nav = readerActions(() => show(index - 1), () => show(index + 1));
  const curNames = () => { const b = books.get(kind); const [c, t] = b.order[index]; return [b.chapters[c].title, b.chapters[c].topics[t].title]; };
  const paintStar = () => {
    const on = S.isTopicMarked(kind, ...curNames());
    star.textContent = on ? "★" : "☆";
    star.classList.toggle("on", on);
    star.setAttribute("aria-label", on ? "Kaydı kaldır" : "Konuyu kaydet");
  };
  star.onclick = () => {
    if (!books.get(kind)) return;
    const on = S.toggleTopicMark(kind, ...curNames());
    paintStar();
    animate(star, "pop");
    toast(on ? "Kaydettiklerim'e eklendi" : "Kayıt kaldırıldı");
  };
  // Konu bitince sesli okuma sonraki konuyla sürer.
  const speech = readAloud(() => {
    const b = books.get(kind);
    if (b && index < b.order.length - 1) { show(index + 1); return true; }
    return false;
  });

  const show = (i) => {
    const b = books.get(kind);
    if (i < 0 || i >= b.order.length) return;
    const terms = i === index && st.query ? phraseTerms(st.query) : [];
    if (i !== index) st.query = "";
    index = i;
    const [c, t] = b.order[i];
    st.c = c;
    st.t = t;
    const ch = b.chapters[c];
    const topic = ch.topics[t];
    S.saveLastTopic(ch.title, topic.title, kind);
    S.addRecent({ type: kind, title: topic.title, sub: ch.title, a: ch.title, b: topic.title });
    paintStar();
    title.textContent = ch.title;
    position.textContent = `${i + 1}/${b.order.length}`;
    const head = h("h2", { class: "reader-title", text: topic.title });
    const views = renderBlocks(topic.blocks, terms);
    const heads = topic.blocks.map((x, k) => [x, views[k]]).filter(([x]) => x.type === BLOCK.HEADING);
    const outline = heads.length >= 2 ? h("nav", { class: "outline" },
      h("div", { class: "outline-title", text: `Bu konudaki alt başlıklar (${heads.length})` }),
      heads.map(([x, v], k) => h("button", { type: "button", onclick: () => v.scrollIntoView({ behavior: "smooth", block: "start" }) },
        `${k + 1}. ${stripBold(x.text)}`))) : null;
    body.replaceChildren(
      h("span", { class: "chip3d small-chip", text: `${ch.label || `BÖLÜM ${c + 1}`} • Konu ${t + 1}/${ch.topics.length}` }),
      head, ...(outline ? [outline] : []), ...views);
    speech.setContent([{ text: speechClean(topic.title), el: head }, ...speechSegments(topic.blocks, views)]);
    nav.prev.disabled = i === 0;
    nav.next.disabled = i === b.order.length - 1;
    window.scrollTo(0, 0);
  };

  const el = h("div", { class: "screen" },
    h("div", { class: "quiz-top" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), title, position, speech.button, star),
    body, speech.bar, nav.el);
  loadBook(kind).then((b) => {
    if (!document.body.contains(el)) return;
    index = Math.max(0, b.order.findIndex(([c, t]) => c === st.c && t === st.t));
    show(index);
  }).catch((e) => {
    // Hata sessizce yutulmaz; kullanıcı bu ekrandan çoktan çıktıysa başka bir ekran kapatılmaz.
    console.warn("Konu açılamadı:", e);
    if (!document.body.contains(el)) return;
    toast("İçerik yüklenemedi. " + (e?.message || ""));
    back();
  });
  return { el, cleanup: speech.stop };
}

// ================================================================ sesli okuma
// Okuma ve sesli dinleme asistanı: tarayıcının kendi Türkçe sesiyle (speechSynthesis) bölüm bölüm okur,
// okunan bölümü vurgular ve ona kaydırır. Android'deki ReadAloud.kt ile aynı davranış.

const SPEECH_RATES = [0.8, 1, 1.25, 1.5];
const SPEECH_SYMBOLS = /[\p{So}\p{Sk}️‍➜•◦▶►→]/gu;
const speechClean = (s) => stripBold(s).replace(SPEECH_SYMBOLS, " ").replace(/\s+/g, " ").trim();

/** Blokları okunacak parçalara çevirir; tablolar satır satır okunur. */
function speechSegments(blocks, views) {
  return blocks.map((b, i) => ({
    text: b.type === BLOCK.TABLE ? b.rows.map((r) => r.map(speechClean).join(", ")).join(". ") : speechClean(b.text),
    el: views[i],
  })).filter((x) => x.text);
}

/** Uzun metni cümle sınırlarından ~220 karakterlik parçalara böler (bazı tarayıcılar uzun konuşmayı yarıda keser). */
function speechChunks(text) {
  const parts = text.match(/[^.!?;:]+[.!?;:]*\s*/g) || [text];
  const out = [];
  let cur = "";
  for (const p of parts) {
    if (cur && (cur + p).length > 220) { out.push(cur.trim()); cur = ""; }
    cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Sesli okuma kadın sesiyle yapılır: bilinen kadın sesleri (iPhone "Yelda", Edge "Emel", "Seda", "Filiz", Google Türkçe)
// öne alınır, bilinen erkek sesleri ("Tolga", "Cem", "Ahmet") ancak başka Türkçe ses yoksa kullanılır.
const FEMALE_VOICE = /yelda|emel|seda|filiz|zeynep|elif|female|kad[ıi]n|google/i;
const MALE_VOICE = /tolga|\bcem\b|ahmet|\bmale\b|erkek/i;
let trVoice = null;
let trVoiceFemale = false;
function turkishVoice() {
  if (trVoice) return trVoice;
  const tr = turkishVoices();
  trVoice = tr.find((v) => v.name === S.speechVoice()) || tr[0] || null;
  trVoiceFemale = !!trVoice && !isMaleVoice(trVoice);
  return trVoice;
}
const isMaleVoice = (v) => !FEMALE_VOICE.test(v.name) && MALE_VOICE.test(v.name);
/** Cihazdaki Türkçe sesler: önce kadın, sonra bilinmeyen, en son erkek sesler. */
function turkishVoices() {
  const score = (v) => (FEMALE_VOICE.test(v.name) ? 4 : MALE_VOICE.test(v.name) ? 0 : 2) + (v.localService ? 1 : 0);
  return speechSynthesis.getVoices().filter((v) => /^tr(-|_|$)/i.test(v.lang)).sort((a, b) => score(b) - score(a));
}

/** Ayarlar → Okuma sesi: Türkçe sesler listelenir, seçilen ses örnek cümleyle dinletilir. */
async function chooseVoice() {
  if (!("speechSynthesis" in window)) return toast("Bu tarayıcı sesli okumayı desteklemiyor.");
  const voices = turkishVoices();
  if (!voices.length) return toast(P.isDesktop ? "Bilgisayarda Türkçe ses bulunamadı. Windows Ayarları → Saat ve dil → Konuşma bölümünden Türkçe ses ekleyebilirsiniz." : "Cihazda Türkçe ses bulunamadı.");
  const saved = S.speechVoice();
  const kind = (v) => (FEMALE_VOICE.test(v.name) ? "kadın sesi" : isMaleVoice(v) ? "erkek sesi" : "dinleyerek seçin");
  const i = await sheetDialog({
    title: "Okuma sesi", icon: "🔊",
    items: [{ title: "Otomatik (kadın sesi)", sub: "Cihazdaki Türkçe kadın sesi kendiliğinden seçilir", icon: "★", color: "brand", checked: !saved },
      ...voices.map((v, k) => ({ title: `Ses ${k + 1} – ${kind(v)}`, sub: v.name, icon: String(k + 1), color: SPHERES[k % SPHERES.length], checked: v.name === saved }))],
  });
  if (i == null) return;
  S.saveSpeechVoice(i === 0 ? null : voices[i - 1].name);
  trVoice = null;
  const v = turkishVoice();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance("Merhaba, ben VERGİ ROTASI sesli okuma asistanınız.");
  u.lang = "tr-TR";
  if (v) u.voice = v;
  if (v && !trVoiceFemale) u.pitch = 1.35;
  u.rate = S.speechRate();
  speechSynthesis.speak(u);
}

/**
 * Okuyucu ekranına 🔊 düğmesi ve oynatıcı çubuğu: ⏮ önceki bölüm, ▶/⏸, ⏭ sonraki bölüm, hız, kapat.
 * Metin bitince onFinished() çağrılır; true dönerse (sonraki içeriğe geçildiyse) okuma sürer.
 */
function readAloud(onFinished = () => false) {
  const supported = "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";
  let segments = [];
  let index = 0;
  let playing = false;
  let gen = 0;
  let errors = 0;
  let marked = null;
  const status = h("span", { class: "speech-status muted small" });
  const play = h("button", { class: "speech-play", type: "button", "aria-label": "Oku", "data-key": "p" }, "▶");
  const rate = h("button", { class: "speech-rate", type: "button", "aria-label": "Okuma hızı" });
  const bar = h("div", { class: "speech-bar", hidden: true },
    h("span", { text: "🔊" }), status,
    h("button", { type: "button", "aria-label": "Önceki bölüm", onclick: () => jump(-1) }, "⏮"),
    play,
    h("button", { type: "button", "aria-label": "Sonraki bölüm", onclick: () => jump(1) }, "⏭"),
    rate,
    h("button", { type: "button", "aria-label": "Kapat", onclick: () => close() }, "✕"));
  const button = h("button", { class: "icon-btn speak", type: "button", "aria-label": "Sesli okuma", "data-key": "s", onclick: () => (bar.hidden ? open() : close()) }, "🔊");
  if (!supported) button.hidden = true;

  const paintRate = () => { rate.textContent = `${String(S.speechRate()).replace(".", ",")}×`; };
  const paintPlay = () => { play.textContent = playing ? "⏸" : "▶"; play.setAttribute("aria-label", playing ? "Duraklat" : "Oku"); };
  const paintStatus = () => { status.textContent = segments.length ? `Okunuyor: ${index + 1} / ${segments.length}` : ""; };
  const unmark = () => { marked?.classList.remove("speaking"); marked = null; };
  const mark = () => {
    unmark();
    const el = segments[index]?.el;
    if (!el) return;
    el.classList.add("speaking");
    marked = el;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const speak = () => {
    if (!segments[index]) return;
    const g = ++gen;
    speechSynthesis.cancel();
    mark();
    paintStatus();
    const chunks = speechChunks(segments[index].text);
    const voice = turkishVoice();
    chunks.forEach((text, k) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "tr-TR";
      if (voice) u.voice = voice;
      u.rate = S.speechRate();
      // Cihazda yalnızca erkek Türkçe ses varsa (ör. Windows "Tolga") ses biraz inceltilir.
      if (voice && !trVoiceFemale) u.pitch = 1.35;
      u.onstart = () => { errors = 0; };
      if (k === chunks.length - 1) u.onend = () => { if (g === gen) next(); };
      u.onerror = (e) => {
        if (g !== gen || e.error === "interrupted" || e.error === "canceled") return;
        // Tarayıcı dokunuş olmadan başlatılan konuşmayı engeller; ya da ses hiç çalışmıyor: bölümleri atlamadan durur.
        if (e.error === "not-allowed" || ++errors > 2) {
          pause();
          status.textContent = e.error === "not-allowed" ? "Okumak için ▶ düğmesine dokunun." : "Bu cihazda sesli okuma başlatılamadı.";
          return;
        }
        next();
      };
      speechSynthesis.speak(u);
    });
  };
  const next = () => {
    if (!playing) return;
    if (index < segments.length - 1) { index++; speak(); return; }
    if (!onFinished()) { playing = false; unmark(); paintPlay(); status.textContent = "Okuma tamamlandı."; }
  };
  const start = () => {
    if (!segments.length) return;
    if (!turkishVoice() && speechSynthesis.getVoices().length) toast(P.isDesktop ? "Bilgisayarda Türkçe ses bulunamadı; varsayılan sesle okunuyor. Windows Ayarları → Saat ve dil → Konuşma bölümünden Türkçe ses ekleyebilirsiniz." : "Telefonda Türkçe ses bulunamadı; varsayılan sesle okunuyor.");
    playing = true;
    paintPlay();
    speak();
  };
  const pause = () => { playing = false; gen++; speechSynthesis.cancel(); paintPlay(); paintStatus(); };
  const jump = (d) => {
    if (!segments.length) return;
    index = Math.min(Math.max(index + d, 0), segments.length - 1);
    if (playing) speak(); else { mark(); paintStatus(); }
  };
  const open = () => { bar.hidden = false; start(); };
  const close = () => { pause(); unmark(); bar.hidden = true; };
  play.onclick = () => (playing ? pause() : start());
  rate.onclick = () => {
    const cur = S.speechRate();
    const nextRate = SPEECH_RATES[(SPEECH_RATES.findIndex((r) => r >= cur - 0.01) + 1) % SPEECH_RATES.length];
    S.saveSpeechRate(nextRate);
    paintRate();
    if (playing) speak();
  };
  paintRate();
  paintPlay();

  return {
    button, bar,
    /** Ekrandaki içerik değişti; okuma sürüyorsa yeni içeriğin başından devam eder. */
    setContent(list) { unmark(); segments = list; index = 0; if (playing) speak(); else paintStatus(); },
    stop() { if (supported) { playing = false; gen++; speechSynthesis.cancel(); } },
  };
}

// Sesler bazı tarayıcılarda geç yüklenir; liste değişince Türkçe ses yeniden aranır.
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", () => { trVoice = null; });

// ================================================================ Özelgeler

/** Özelgeler ya da tebliğler (kind: "ozelge" | "teblig"): kanun listesi. */
function ozelgeLawsScreen(kind) {
  navMark(kind);
  const T = READING_TEXTS[kind];
  const info = h("p", { class: "muted small" }, `${T.title} hazırlanıyor…`);
  const sub = h("div", { class: "muted small", style: "font-weight:400" });
  const list = h("div");
  const chips = h("div", { class: "fchips hidden" });
  let focusOnly = true;
  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), h("h1", null, T.title, sub)),
    chips, info, list);
  loadCatalog(kind).then((cat) => {
    if (!document.body.contains(el)) return;
    const total = cat.laws.reduce((n, l) => n + l.count, 0);
    sub.textContent = `${cat.laws.length} kanun • ${trCount(total)} ${T.noun}${kind === "rehber" ? "" : " özeti"}`;
    render(cat);
  }).catch((e) => { info.textContent = "İçerik yüklenemedi. " + (e.message || ""); });

  // Çalışılacak Konular'da bölüm seçiliyse önce o bölümün kanunları gösterilir; "Tümü" ile bütün kanunlara geçilir.
  function render(cat) {
    const focus = S.prefs.study?.title;
    const matching = focus ? cat.laws.map((l, i) => i).filter((i) => matchesLaw(focus, cat.laws[i].title)) : [];
    const shown = focusOnly && matching.length ? matching : cat.laws.map((_, i) => i);
    info.textContent = !focus ? T.info : !matching.length ? `🧭 "${focus}" için ${T.noun} yok; tüm kanunlar gösteriliyor.`
      : focusOnly ? `🧭 Çalışılacak Konular: ${focus}` : T.info;
    chips.classList.toggle("hidden", !matching.length);
    const chip = (label, value) => h("button", { class: "fchip" + (focusOnly === value ? " on" : ""), onclick: () => { focusOnly = value; render(cat); } }, label);
    chips.replaceChildren(chip("🧭 Çalışılacak konu", true), chip(`Tümü (${cat.laws.length})`, false));
    const marks = S.ozelgeMarkCounts();
    list.replaceChildren(...shown.map((i) => {
      const l = cat.laws[i];
      const dated = l.years.map(([y]) => y).filter((y) => y > 0);
      const m = marks.get(l.key) || 0;
      return h("button", { class: "card rrow", onclick: () => { const st = { kind, file: l.file, title: l.title, filter: -1, query: "" }; go(() => ozelgeListScreen(st)); } },
        h("div", { class: "sphere " + SPHERES[i % SPHERES.length], text: String(i + 1) }),
        h("div", { class: "grow" },
          h("div", { class: "meta", text: dated.length ? `${trCount(l.count)} ${T.noun} • ${Math.min(...dated) === Math.max(...dated) ? Math.min(...dated) : `${Math.min(...dated)}–${Math.max(...dated)}`}` : `${trCount(l.count)} ${T.noun}` }),
          h("div", { class: "t", text: l.title }),
          m ? h("div", { class: "muted small", text: `★ ${m} kayıtlı` }) : null));
    }));
  }
  return { el };
}

/** Bir kanunun özelgeleri ya da tebliğleri. st: { kind, file, title, filter (-1 tümü, -2 işaretliler, yıl), query, scrollY } */
function ozelgeListScreen(st) {
  const T = READING_TEXTS[st.kind || "ozelge"];
  const PAGE = 80;
  const input = h("input", { type: "search", placeholder: "Ara: konu, sayı, madde, kelime…", enterkeyhint: "search", autocomplete: "off" });
  input.value = st.query || "";
  const sub = h("div", { class: "muted small", style: "font-weight:400" });
  const chips = h("div", { class: "fchips" });
  const info = h("p", { class: "muted small" }, `${T.title} açılıyor…`);
  const list = h("div");
  const more = h("div", { class: "more" });
  let law = null, items = [], shown = 0, marks = new Set(), timer = null, generation = 0, observer = null;

  const row = (i) => {
    const e = law.entries[i];
    return h("button", { class: "card rrow", onclick: () => {
      st.query = input.value;
      const ds = { kind: st.kind, file: st.file, order: items, pos: items.indexOf(i), query: input.value };
      go(() => ozelgeDetailScreen(ds));
    } },
      h("div", { class: "sphere " + (e.year > 0 ? SPHERES[(2026 - e.year + 64) % SPHERES.length] : "brand"), text: e.year > 0 ? "'" + String(e.year % 100).padStart(2, "0") : "?" }),
      h("div", { class: "grow" },
        h("div", { class: "meta", text: (e.date || "Tarihi belirsiz") + (e.label.startsWith("Ek") ? " • " + e.label : "") }),
        h("div", { class: "t", text: e.title }),
        e.legislation ? h("div", { class: "muted small clamp2", text: e.legislation }) : null),
      marks.has(e.id) ? h("div", { class: "rstar on", text: "★" }) : null);
  };

  const showMore = () => {
    const next = items.slice(shown, shown + PAGE);
    list.append(...next.map(row));
    shown += next.length;
    more.classList.toggle("hidden", shown >= items.length);
  };

  const show = (result, searched) => {
    items = result;
    shown = 0;
    list.replaceChildren();
    // Geri dönüldüğünde önceki kaydırma konumuna kadar olan satırlar da çizilsin.
    while (shown < items.length && (shown < PAGE || shown < (st.shown || 0))) showMore();
    if (!shown) showMore();
    info.textContent = !items.length ? (searched ? "Sonuç bulunamadı." : `Bu seçimde ${T.noun} yok.`)
      : searched ? `${trCount(items.length)} ${T.noun} bulundu` : `${trCount(items.length)} ${T.noun}`;
  };

  const renderChips = () => {
    const counts = new Map();
    law.entries.forEach((e) => counts.set(e.year, (counts.get(e.year) || 0) + 1));
    const chip = (label, value) => h("button", { class: "fchip" + (st.filter === value ? " on" : ""), onclick: () => {
      if (st.filter === value) return;
      st.filter = value;
      st.shown = 0;
      refresh();
    } }, label);
    chips.replaceChildren(
      chip(`Tümü (${trCount(law.entries.length)})`, -1),
      ...(marks.size ? [chip(`★ Kaydedilenler (${marks.size})`, -2)] : []),
      ...law.years.map((y) => chip(y === 0 ? `Tarihi belirsiz (${counts.get(0)})` : `${y} (${counts.get(y)})`, y)));
    chips.querySelector(".on")?.scrollIntoView({ inline: "center", block: "nearest" });
  };

  const refresh = async () => {
    if (!law) return;
    marks = S.ozelgeMarkIds(law.key);
    if (st.filter === -2 && !marks.size) st.filter = -1;
    renderChips();
    const f = st.filter;
    const accept = f === -1 ? () => true : f === -2 ? (e) => marks.has(e.id) : (e) => e.year === f;
    const query = normalizeSearch(input.value).trim();
    st.query = input.value;
    const gen = ++generation;
    if (query.length < 2) return show(law.entries.flatMap((e, i) => (accept(e) ? [i] : [])), false);
    const index = lawBodyIndex(law);
    // Dizin hazırsa arama birkaç milisaniye sürer; "Aranıyor…" yalnızca ilk (dizini kuran) aramada görünür.
    if (!index.ready) info.textContent = "Aranıyor…";
    // Özet metinleri kanun başına bir kez sadeleştirilir (ozelge-arama.js); eskiden her tuş vuruşunda yeniden ayrıştırılırdı.
    // Uzun kanunlarda arayüz donmasın diye arama parça parça yapılır; yeni arama başlayınca eskisi bırakılır.
    const result = await searchEntries({
      count: law.entries.length,
      accept: (i) => accept(law.entries[i]),
      meta: (i) => law.entries[i].meta,
      index,
      terms: query.split(" ").filter(Boolean),
      contains: searchContains,
      cancelled: () => gen !== generation || !document.body.contains(el),
    });
    if (result && gen === generation) show(result, true);
  };
  input.addEventListener("input", () => { clearTimeout(timer); st.shown = 0; timer = setTimeout(refresh, 350); });
  more.append(h("button", { class: "btn secondary", onclick: showMore }, "Daha fazla göster"));

  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), h("h1", null, st.title, sub)),
    h("div", { class: "search-input" }, h("label", { class: "field", style: "margin:0" }, input), chips, info),
    list, more);
  more.classList.add("hidden");

  // Liste sonuna gelince sonraki sayfa kendiliğinden eklenir.
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && shown < items.length) showMore(); }, { rootMargin: "600px" });
    observer.observe(more);
  }

  loadLaw(st.file).then(async (l) => {
    if (!document.body.contains(el)) return;
    law = l;
    sub.textContent = l.subtitle || `${trCount(l.entries.length)} ${T.noun}`;
    await refresh();
    if (st.scrollY) requestAnimationFrame(() => window.scrollTo(0, st.scrollY));
    // Liste çizildikten sonra arama dizini arka planda hazırlanır (Android: ReadingRepository.prepareSearch): ilk arama
    // da beklemeden sonuç verir. Ekran kapanınca durur; hazırlanan kısım saklanır.
    setTimeout(() => {
      if (document.body.contains(el)) lawBodyIndex(l).prepare({ sliceMs: 8, cancelled: () => !document.body.contains(el) }).catch(() => {});
    }, 300);
  }).catch((e) => { info.textContent = "İçerik yüklenemedi. " + (e.message || ""); });

  return {
    el,
    cleanup: () => {
      clearTimeout(timer);
      generation++;
      observer?.disconnect();
      st.scrollY = window.scrollY;
      st.shown = shown;
    },
  };
}

/** Tek özelge ya da tebliğ. st: { kind, file, order (kanundaki sıralar), pos, query } */
function ozelgeDetailScreen(st) {
  const T = READING_TEXTS[st.kind || "ozelge"];
  const title = h("div", { class: "title" });
  const position = h("div", { class: "muted small" });
  const star = h("button", { class: "star", "aria-label": T.mark, "data-key": "k" }, "☆");
  const body = h("div", { class: "grow reader" }, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  let law = null;
  let first = true;
  const nav = readerActions(() => show(st.pos - 1), () => show(st.pos + 1));
  // Özet bitince sesli okuma listedeki sonraki kayıtla sürer.
  const speech = readAloud(() => { if (st.pos < st.order.length - 1) { show(st.pos + 1); return true; } return false; });

  const current = () => law.entries[st.order[st.pos]];
  const paintStar = () => {
    const on = S.isOzelgeMarked(current().id);
    star.textContent = on ? "★" : "☆";
    star.classList.toggle("on", on);
    star.setAttribute("aria-label", on ? "Kaydı kaldır" : T.mark);
  };
  star.onclick = () => {
    if (!law) return;
    const on = S.toggleOzelgeMark(current().id, law.key, current().title);
    paintStar();
    animate(star, "pop");
    toast(on ? `${T.Noun} Kaydettiklerim'e eklendi` : "Kayıt kaldırıldı");
  };

  const show = (i) => {
    if (i < 0 || i >= st.order.length) return;
    st.pos = i;
    const terms = first ? highlightTerms(st.query) : [];
    first = false;
    const e = current();
    position.textContent = `${i + 1}/${st.order.length}`;
    paintStar();
    S.addRecent({ type: st.kind || "ozelge", title: e.title, sub: law.title, a: st.file, n: e.id });
    const meta = h("div", { class: "card ometa" });
    const line = (label, value) => { if (value) meta.append(h("div", null, h("b", { text: label + ": " }), rich(value, terms))); };
    line(T.date, e.date || "Tarihi belirsiz");
    line(T.number, e.number);
    line(T.office, e.office);
    line("İlgili mevzuat", e.legislation);
    const head = h("h2", { class: "reader-title" }, rich(e.title, terms));
    const blocks = ozelgeBlocks(e);
    const views = renderBlocks(blocks, terms);
    speech.setContent([{ text: speechClean(e.title), el: head }, ...speechSegments(blocks, views)]);
    body.replaceChildren(
      head,
      meta,
      ...views,
      ...(/^https?:\/\//.test(e.url) ? [h("a", { class: "btn secondary source", href: e.url, target: "_blank", rel: "noopener noreferrer" }, T.source)] : []),
      h("p", { class: "rb note", text: T.disclaimer }));
    nav.prev.disabled = i === 0;
    nav.next.disabled = i === st.order.length - 1;
    window.scrollTo(0, 0);
  };

  const el = h("div", { class: "screen" },
    h("div", { class: "quiz-top" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), title, position, speech.button, star),
    body, speech.bar, nav.el);
  loadLaw(st.file).then((l) => {
    if (!document.body.contains(el)) return;
    law = l;
    if (!st.order?.length) st.order = l.entries.map((_, i) => i);
    title.textContent = l.title;
    show(Math.min(Math.max(st.pos || 0, 0), st.order.length - 1));
  }).catch((e) => {
    console.warn("Kayıt açılamadı:", e);
    if (!document.body.contains(el)) return;
    toast("İçerik yüklenemedi. " + (e?.message || ""));
    back();
  });
  return { el, cleanup: speech.stop };
}

// ================================================================ Kaydettiklerim
// ☆ ile kaydedilen sorular, Konu Anlatımı / Hızlı Tekrar konuları, özelgeler ve tebliğler. Android'deki SavedActivity.

let examIndex = null;
/** Kimliği verilen deneme sorusu: { q, exam }. Denemeler henüz yüklenmediyse ya da soru yoksa null. */
function examQuestion(id) {
  if (!exams) return null;
  if (!examIndex) examIndex = new Map(exams.flatMap((exam) => exam.questions.map((q) => [String(q.id), { q, exam }])));
  return examIndex.get(String(id)) || null;
}

function savedScreen() {
  navMark("saved");
  const st = { filter: null };
  const chips = h("div", { class: "fchips" });
  const info = h("p", { class: "muted small" });
  const sub = h("div", { class: "muted small", style: "font-weight:400" });
  const list = h("div");
  const lawTitles = new Map();
  const GROUPS = { q: ["❓", "Sorular"], t: ["🎓", "Konular"], o: ["⚖️", "Özelgeler"], b: ["📜", "Tebliğler"], g: ["🧭", "Rehberler"] };

  const remove = async (fn) => {
    if (!(await confirmDialog("Kaydı kaldır", "Bu kayıt Kaydettiklerim'den kaldırılsın mı?", "Kaldır"))) return;
    fn();
    render();
  };
  const row = (sphere, ic, meta, title, subText, onclick, onRemove) => h("div", { class: "saved-row" },
    h("button", { class: "card rrow", onclick },
      h("div", { class: "sphere " + sphere, text: ic }),
      h("div", { class: "grow" }, h("div", { class: "meta", text: meta }), h("div", { class: "t", text: title }),
        subText ? h("div", { class: "muted small", text: subText }) : null)),
    onRemove ? h("button", { class: "rm", "aria-label": "Kaydı kaldır", onclick: () => remove(onRemove) }, "✕") : null);

  const render = () => {
    // Kitap soruları ve Üstadın Vergi Rotası'nda ☆ ile kaydedilen deneme soruları, kayıt sırasıyla birlikte.
    const qs = bank ? S.bookmarkIdsByDate().map((id) => {
      const i = bank.indexById.get(id);
      return i != null ? { q: bank.questions[i], exam: null } : examQuestion(id);
    }).filter(Boolean) : [];
    const bankCount = qs.filter((x) => !x.exam).length;
    const ts = S.savedTopics();
    const rs = S.savedOzelgeler();
    const data = {
      q: qs, t: ts, o: rs.filter((r) => !r.law.startsWith("teblig-") && !r.law.startsWith("rehber-")),
      b: rs.filter((r) => r.law.startsWith("teblig-")), g: rs.filter((r) => r.law.startsWith("rehber-")),
    };
    const total = qs.length + ts.length + rs.length;
    if (st.filter && !data[st.filter].length) st.filter = null;
    sub.textContent = `${total} kayıt`;
    info.textContent = total ? "Dokun: aç • ✕: kaydı kaldır" : "Henüz kaydettiğin bir şey yok. Sorularda, konularda, özelge ve tebliğlerde ☆ simgesine dokunarak kaydedebilirsin.";
    const nonEmpty = Object.keys(data).filter((k) => data[k].length);
    chips.classList.toggle("hidden", nonEmpty.length < 2);
    const chip = (label, v) => h("button", { class: "fchip" + (st.filter === v ? " on" : ""), onclick: () => { st.filter = v; render(); } }, label);
    chips.replaceChildren(chip(`Tümü (${total})`, null), ...nonEmpty.map((k) => chip(`${GROUPS[k][0]} ${GROUPS[k][1]} (${data[k].length})`, k)));
    const head = (k) => h("div", { class: "rhead" }, h("div", { class: "num", text: GROUPS[k][0] }),
      h("div", null, h("small", { text: "KAYDETTİKLERİM" }), h("b", { text: `${GROUPS[k][1]} (${data[k].length})` })));
    const wants = (k) => (!st.filter || st.filter === k) && data[k].length;
    list.replaceChildren();
    if (wants("q")) {
      list.append(head("q"),
        bankCount ? h("button", { class: "card rrow resume", onclick: () => startQuiz({ mode: "test", section: ALL, source: "bookmark", count: Math.min(bankCount, 50), seconds: 0 }) },
          h("div", { class: "sphere test", text: "▶" }), h("div", { class: "grow" }, h("div", { class: "meta", text: "TEST" }), h("div", { class: "t", text: "Kaydedilen sorulardan test çöz" }),
            bankCount < qs.length ? h("div", { class: "muted small", text: `${bankCount} soru bankası sorusu; deneme soruları tek tek açılır` }) : null)) : "",
        ...qs.map(({ q, exam }) => exam
          ? row("exam", "?", `${examLabel(exam.title)} • Soru ${q.number}`, q.text, null,
            () => go(() => quizScreen({ mode: "single", section: ALL, examKey: exam.key, startId: q.id })), () => S.toggleBookmark(String(q.id)))
          : row(SPHERES[q.section % SPHERES.length], "?", `${bank.sections[q.section] || ""} • Soru ${q.number}`, q.text, null,
            () => go(() => quizScreen({ mode: "single", section: ALL, startId: q.id })), () => S.toggleBookmark(q.id))));
    }
    if (wants("t")) {
      const TOPIC_IC = { lesson: ["single", "🎓"], review: ["test", "⚡"], params: ["stats", "📊"], myths: ["wrongs", "💡"], examtraps: ["wrongs", "⚠️"], examguide: ["exam", "📘"], infonote: ["custom", "🗒️"] };
      list.append(head("t"), ...ts.map((m) => row(...(TOPIC_IC[m.kind] || TOPIC_IC.review),
        BOOKS[m.kind]?.title || "", m.topic, m.chapter, async () => {
          const here = stillHere();
          const b = await loadBook(m.kind);
          if (!here()) return;
          const c = b.chapters.findIndex((x) => S.sameTitle(x.title, m.chapter));
          const t = c >= 0 ? b.chapters[c].topics.findIndex((x) => S.sameTitle(x.title, m.topic)) : -1;
          if (t < 0) return toast("Bu konu kitapta artık bulunamadı.");
          const tst = { kind: m.kind, c, t, query: "" };
          go(() => topicScreen(tst));
        }, () => S.toggleTopicMark(m.kind, m.chapter, m.topic))));
    }
    for (const k of ["o", "b", "g"]) {
      if (!wants(k)) continue;
      const kind = k === "b" ? "teblig" : k === "g" ? "rehber" : "ozelge";
      list.append(head(k), ...data[k].map((m) => row(k === "o" ? "custom" : "stats", GROUPS[k][0],
        lawTitles.get(m.law) || m.law.replace(/^(teblig|rehber)-/, "").toLocaleUpperCase("tr-TR"), m.title || "Kayıtlı özet", null, async () => {
          const here = stillHere();
          const cat = await loadCatalog(kind);
          const law = cat.laws.find((l) => l.key === m.law);
          if (!law || !here()) return;
          await openOzelge(kind, law.file, m.id, data[k].filter((x) => x.law === m.law).map((x) => x.id), here);
        }, () => S.toggleOzelgeMark(m.id, m.law))));
    }
  };

  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), h("h1", null, "Kaydettiklerim", sub)),
    chips, info, list);
  loadBank().then((b) => {
    if (!document.body.contains(el)) return;
    render();
    // Kitapta bulunmayan kayıt varsa deneme sorusu olabilir: denemeler de yüklenir.
    if (exams || S.bookmarkIdsByDate().every((id) => b.indexById.has(id))) return;
    loadExams().then(() => { if (document.body.contains(el)) render(); }).catch(() => {});
  }).catch(() => render());
  for (const kind of ["ozelge", "teblig", "rehber"]) {
    loadCatalog(kind).then((cat) => {
      cat.laws.forEach((l) => lawTitles.set(l.key, l.title));
      if (document.body.contains(el)) render();
    }).catch(() => {});
  }
  return { el };
}

// ================================================================ Tuzak Kartları
// "Sınav Çalışma Notları"ndan (Dogru_Bilinen_Yanlislar) üretilen kartlar: ön yüzde sık yapılan yanlış (ya da hatırlanacak
// konu), arka yüzde doğru bilgi, sınav ipucu ve dayanak. Kümeler: Tuzaklar, Tarihler, Formüller, Hepsi. Android'deki
// TrapCardsActivity ile aynı davranış. Kart durumu (biliyordum / tekrar sor) yedeğe girer.

const TRAP = { TRAP: 1, DATE: 2, FORMULA: 4, ROW: 8 };
const TRAP_SETS = [
  { id: "trap", mask: TRAP.TRAP, ic: "🪤", title: "Tuzaklar", cls: "trap-t", desc: "Sık yapılan yanlışı oku, doğrusunu hatırla, kartı çevir." },
  { id: "date", mask: TRAP.DATE, ic: "📅", title: "Tarihler", cls: "trap-d", desc: "Yürürlük tarihleri, süreler ve son günler." },
  { id: "formula", mask: TRAP.FORMULA, ic: "🧮", title: "Formüller", cls: "trap-f", desc: "Oranlar, tutarlar, hadler ve hesaplamalar." },
  { id: "all", mask: 0, ic: "🃏", title: "Hepsi", cls: "trap-a", desc: "Bütün kartlar: tuzaklar ve sayılar-süreler tabloları." },
];
let trapBook = null;

async function loadTraps() {
  if (trapBook) return trapBook;
  const b = await decodeReading(await fetchBytes(readingUrl("tuzaklar.sbr")), bookKey);
  b.cards = b.chapters.flatMap((c) => c.cards);
  trapBook = b;
  return b;
}

const trapCardsOf = (b, set, chapter) => b.cards.filter((k) => (!set.mask || (k.kinds & set.mask)) && (!chapter || k.chapter === chapter));

/** Kartların durum özeti: { total, known, again, seen }. */
function trapSummary(cards) {
  let known = 0, again = 0;
  for (const k of cards) { const s = S.trapCard(k.id).state; if (s === 1) known++; else if (s === 2) again++; }
  return { total: cards.length, known, again, seen: known + again };
}

/** Bölüm adının kısa hâli (seçim listesi için): "213 Sayılı Vergi Usul Kanunu" → "Vergi Usul Kanunu". */
const shortLaw = (t) => t.replace(/^\d+\s+Sayılı\s+/i, "");

function trapHubScreen(params = {}) {
  navMark("traps");
  const st = trapHubScreen.state || (trapHubScreen.state = { chapter: null });
  const sub = h("div", { class: "muted small", style: "font-weight:400" });
  const info = h("p", { class: "muted small" }, "Kartlar hazırlanıyor…");
  const pick = h("select", { class: "trap-pick", "aria-label": "Bölüm" });
  const list = h("div");

  const render = () => {
    const b = trapBook;
    if (st.chapter == null) {
      // Çalışılacak Konular seçiliyse o bölümle açılır.
      const study = S.prefs.study;
      st.chapter = study && b.chapters.some((c) => c.number === study.index + 1) ? study.index + 1 : 0;
    }
    if (params.chapter != null) { st.chapter = params.chapter; params.chapter = null; }
    pick.replaceChildren(h("option", { value: "0", text: `Tüm bölümler (${b.cards.length} kart)` }),
      ...b.chapters.map((c) => h("option", { value: String(c.number), text: `${c.number}. ${shortLaw(c.title)} (${c.cards.length})` })));
    pick.value = String(st.chapter);
    const ch = b.chapters.find((c) => c.number === st.chapter);
    sub.textContent = ch ? `${ch.number}. ${ch.title}` : `${b.chapters.length} bölüm • ${b.cards.length} kart`;
    const all = trapSummary(trapCardsOf(b, TRAP_SETS[3], st.chapter));
    info.textContent = all.seen
      ? `✓ ${all.known} biliyordum • ↻ ${all.again} tekrar sorulacak • ${all.total - all.seen} hiç bakılmadı`
      : "Bir küme seç. Kartı çevirince doğru bilgiyi görürsün; Biliyordum ya da Tekrar sor ile ilerle.";
    list.replaceChildren(...TRAP_SETS.map((set) => {
      const cards = trapCardsOf(b, set, st.chapter);
      const s = trapSummary(cards);
      const pct = s.total ? Math.round((s.known / s.total) * 100) : 0;
      return h("button", { class: `mode trapset ${set.cls}`, disabled: !cards.length,
        onclick: () => go(() => trapDeckScreen({ set: set.id, chapter: st.chapter, onlyAgain: false })) },
        h("div", { class: "num", text: set.ic }),
        h("div", { class: "grow" }, h("b", { text: `${set.title} (${s.total})` }), h("span", { text: set.desc }),
          h("div", { class: "trap-meter" }, h("div", { style: `width:${pct}%` })),
          h("span", { class: "trap-count", text: `✓ ${s.known}   ↻ ${s.again}   • ${s.total - s.seen} yeni` })));
    }));
    if (all.again) {
      list.append(h("button", { class: "card rrow resume", onclick: () => go(() => trapDeckScreen({ set: "all", chapter: st.chapter, onlyAgain: true })) },
        h("div", { class: "sphere test", text: "↻" }),
        h("div", { class: "grow" }, h("div", { class: "meta", text: "TEKRAR SORULACAKLAR" }), h("div", { class: "t", text: `Yalnızca "Tekrar sor" dediğin ${all.again} kartı çalış` }))));
    }
    if (all.seen) {
      list.append(h("button", { class: "linkish", onclick: async () => {
        const scope = ch ? `${ch.number}. bölümdeki` : "bütün";
        if (!(await confirmDialog("Kartları sıfırla", `${scope} kartların "Biliyordum / Tekrar sor" işaretleri silinsin mi?`, "Sıfırla"))) return;
        S.resetTrapCards(trapCardsOf(b, TRAP_SETS[3], st.chapter).map((k) => k.id));
        render();
      } }, "İşaretleri sıfırla"));
    }
    animate(list, "enter");
  };
  pick.addEventListener("change", () => { st.chapter = Number(pick.value) || 0; render(); });

  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), h("h1", null, "Tuzak Kartları", sub)),
    h("label", { class: "field trap-field" }, h("span", { text: "Bölüm" }), pick), info, list);
  loadTraps().then(() => { if (document.body.contains(el)) render(); })
    .catch((e) => { info.textContent = "Kartlar yüklenemedi. " + (e.message || ""); });
  return { el, refresh: () => trapBook && render() };
}

/** Bir metni "Etiket: açıklama" biçimindeyse etiketi kalın gösterir. */
function trapFact(text) {
  const m = /^([^:]{2,60}):\s+(.+)$/s.exec(text);
  return m ? h("li", null, h("b", { text: m[1] + ": " }), m[2]) : h("li", { text });
}

function trapDeckScreen(st) {
  const set = TRAP_SETS.find((x) => x.id === st.set) || TRAP_SETS[3];
  navMark("traps");
  const title = h("div", { class: "title", text: set.ic + " " + set.title });
  const position = h("div", { class: "muted small" });
  const bar = h("div", { class: "progress" }, h("div"));
  const body = h("div", { class: "grow" }, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  const actions = h("div", { class: "trap-actions" });
  let b = null;

  const build = () => {
    const cards = trapCardsOf(b, set, st.chapter).filter((k) => !st.onlyAgain || S.trapCard(k.id).state === 2);
    // Önce "tekrar sor" dediklerin, sonra hiç bakılmayanlar, en sonda bildiklerin; her grup kendi içinde karışık.
    const by = (s) => shuffle(cards.filter((k) => S.trapCard(k.id).state === s).map((k) => k.id));
    st.order = [...by(2), ...by(0), ...by(1)];
    st.pos = 0;
    st.flipped = false;
    st.known = 0;
    st.again = 0;
    st.answered = {};
  };

  const goTopic = async (card) => {
    const here = stillHere();
    try {
      const lb = await loadBook("lesson");
      if (!here()) return;
      const c = card.chapter - 1;
      if (c < 0 || c >= lb.chapters.length) return toast("Konu Anlatımı'nda bu bölüm bulunamadı.");
      const t = card.topic ? lb.chapters[c].topics.findIndex((x) => S.sameTitle(x.title, card.topic)) : -1;
      if (t >= 0) { const ts = { kind: "lesson", c, t, query: "" }; go(() => topicScreen(ts)); }
      else { const rs = { kind: "lesson", chapter: c }; go(() => reviewScreen(rs)); }
    } catch (e) {
      toast("Konu Anlatımı açılamadı. " + (e.message || ""));
    }
  };

  const finish = () => {
    position.textContent = "";
    bar.firstChild.style.width = "100%";
    const again = trapCardsOf(b, set, st.chapter).filter((k) => S.trapCard(k.id).state === 2).length;
    S.addRecent({ type: "trap", title: `Tuzak Kartları – ${set.title}`, sub: `${st.known} biliyordum • ${st.again} tekrar` });
    body.replaceChildren(h("div", { class: "card trap-done" },
      h("div", { class: "big", text: "🎉" }), h("h2", { text: "Tur bitti" }),
      h("p", { text: `✓ ${st.known} biliyordum   ↻ ${st.again} tekrar sor` }),
      h("p", { class: "muted small", text: again ? `Bu kümede tekrar sorulacak ${again} kart var.` : "Bu kümede tekrar sorulacak kart kalmadı." })));
    actions.replaceChildren(
      again ? h("button", { class: "btn", "data-key": "enter", onclick: () => { st.onlyAgain = true; build(); show(); } }, `↻ Tekrar sorulacakları çalış (${again})`) : null,
      h("button", { class: "btn secondary", onclick: () => { st.onlyAgain = false; build(); show(); } }, "Baştan başla"),
      h("button", { class: "btn secondary", onclick: back }, "Kartlara dön"));
  };

  const show = () => {
    if (!st.order.length) {
      body.replaceChildren(h("p", { class: "muted", text: st.onlyAgain ? "Tekrar sorulacak kart yok. 👏" : "Bu kümede kart yok." }));
      actions.replaceChildren(h("button", { class: "btn secondary", onclick: back }, "Kartlara dön"));
      return;
    }
    if (st.pos >= st.order.length) return finish();
    const card = b.cards.find((k) => k.id === st.order[st.pos]);
    if (!card) { st.order.splice(st.pos, 1); return show(); }
    const ch = b.chapters.find((c) => c.number === card.chapter);
    const state = S.trapCard(card.id);
    position.textContent = `${st.pos + 1}/${st.order.length}`;
    bar.firstChild.style.width = `${Math.round((st.pos / st.order.length) * 100)}%`;

    const tags = [card.kinds & TRAP.TRAP ? "🪤 Tuzak" : null, card.kinds & TRAP.DATE ? "📅 Tarih" : null, card.kinds & TRAP.FORMULA ? "🧮 Formül" : null].filter(Boolean);
    const front = card.myth
      ? [h("div", { class: "trap-label wrong", text: "❌ Sık yapılan yanlış" }), h("div", { class: "trap-myth", text: card.myth }),
        !st.flipped ? h("p", { class: "muted small trap-hint", text: "Doğrusu ne? Düşün, sonra kartı çevir." }) : null]
      : [h("div", { class: "trap-label", text: "❓ Hatırla" }), h("h2", { class: "trap-q", text: card.title }),
        !st.flipped ? h("p", { class: "muted small trap-hint", text: "Cevabı hatırla, sonra kartı çevir." }) : null];
    const backSide = st.flipped ? h("div", { class: "trap-back" },
      h("div", { class: "trap-label right", text: card.myth ? "✅ Doğru bilgi" : "✅ Cevap" }),
      card.facts.length > 1 || card.myth ? h("ul", { class: "trap-facts" }, card.facts.map(trapFact)) : h("div", { class: "trap-answer", text: card.facts[0] || "" }),
      card.table.length ? h("div", { class: "rb tablewrap" }, h("table", null, card.table.map((r, i) =>
        h("tr", null, r.map((c) => h(i === 0 ? "th" : "td", { text: c })))))) : null,
      card.tip ? h("div", { class: "trap-tip" }, h("b", { text: "💡 Sınav ipucu: " }), card.tip) : null,
      card.example ? h("div", { class: "trap-example" }, h("b", { text: "🧪 Örnek: " }), card.example) : null,
      card.basis ? h("div", { class: "trap-basis", text: "📚 Dayanak: " + card.basis }) : null) : null;

    const face = h("div", { class: "card flash" + (st.flipped ? " flipped" : ""), role: "button", tabindex: "0",
      "aria-label": st.flipped ? "Kart" : "Kartı çevir", onclick: () => { if (!st.flipped) flip(); } },
      h("div", { class: "trap-chips" },
        h("span", { class: "chip3d small-chip", text: `${card.chapter}. ${shortLaw(ch?.title || "")}` }),
        ...tags.map((t) => h("span", { class: "trap-tag", text: t })),
        state.state ? h("span", { class: "trap-tag " + (state.state === 1 ? "ok" : "again"), text: state.state === 1 ? "✓ biliyordun" : "↻ tekrar" }) : null),
      ch?.note?.startsWith("⚠") ? h("div", { class: "trap-audit", text: ch.note }) : null,
      card.myth ? h("div", { class: "trap-title", text: card.title }) : (card.group ? h("div", { class: "trap-title", text: card.group }) : null),
      ...front, backSide);
    body.replaceChildren(face);

    const topicBtn = h("button", { class: "btn secondary trap-topic", "data-key": "g", onclick: () => goTopic(card) }, "📖 Konuya git");
    const prev = h("button", { class: "btn secondary", "data-key": "arrowleft", disabled: st.pos === 0, onclick: () => { st.pos--; st.flipped = false; show(); } }, "‹");
    actions.replaceChildren(...(st.flipped
      ? [prev,
        h("button", { class: "btn again", "data-key": "2 t", onclick: () => answer(card, false) }, "↻ Tekrar sor"),
        h("button", { class: "btn green", "data-key": "1 b enter space", onclick: () => answer(card, true) }, "✓ Biliyordum"),
        topicBtn]
      : [prev, h("button", { class: "btn", "data-key": "enter space", onclick: flip }, "🔄 Kartı çevir"), topicBtn]));
    window.scrollTo(0, 0);
  };

  const flip = () => {
    st.flipped = true;
    show();
    animate(body.firstChild, "flipin");
  };

  const answer = (card, known) => {
    // "‹" ile geri dönülen kart bu turda zaten cevaplandıysa sayaçlar ikinci kez artmaz.
    const prev = st.answered[card.id];
    if (prev === undefined) {
      S.markTrapCard(card.id, known);
      if (known) st.known++; else st.again++;
    } else if (prev !== known) {
      S.markTrapCard(card.id, known);
      if (known) { st.known++; st.again--; } else { st.again++; st.known--; }
    }
    st.answered[card.id] = known;
    if (!known) {
      // Tekrar sorulan kart bu turda birkaç kart sonra yeniden gelir.
      const at = Math.min(st.order.length, st.pos + 5);
      if (!st.order.slice(st.pos + 1).includes(card.id)) st.order.splice(at, 0, card.id);
    }
    st.pos++;
    st.flipped = false;
    show();
  };

  const el = h("div", { class: "screen" },
    h("div", { class: "quiz-top" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), title, position), bar, body, actions);
  loadTraps().then((bk) => {
    if (!document.body.contains(el)) return;
    b = bk;
    if (!st.order) build();
    show();
  }).catch((e) => { body.replaceChildren(h("p", { class: "muted", text: "Kartlar yüklenemedi. " + (e.message || "") })); });
  return { el };
}

// ================================================================ Soru Oyunu
// Soru Bankası ve deneme sınavı sorularından karışık, süreli bilgi yarışması. Android'deki GameActivity.
//  - Can Oyunu: 3 can, soru başına 20 sn.  - 60 Saniye: doğru +3 sn, yanlış −5 sn.
// Puan: 100 + hız bonusu, seri çarpanı (3 seri x2, 6 seri x3, 9 seri x4). Jokerler: 50:50, Pas, +10 sn.
// Oyun cevapları istatistiklere ve Yanlışlarım listesine karışmaz.

/** Soru Oyunu penceresi ve menüler için "Üstadın Vergi Rotası" kartı; yarım kalan oyun varsa devam düğmesi. */
function masterRouteEntry() {
  const rec = S.masterRoute();
  const saved = M.checkSavedRun(S.masterRouteSavedRun());
  return [
    h("button", { class: "mode master", onclick: () => go(() => masterRouteScreen()) }, h("div", { class: "num", text: "🏆" }),
      h("div", null, h("b", { text: "Üstadın Vergi Rotası (15 Basamak)" }),
        h("span", { text: `Gelir Uzman Yrd.'dan Vergi Rotası Üstadı'na; barajlar ve mevzuat rozetleri • Rekor: ${trCount(rec.highScore)}` }))),
    saved ? h("button", { class: "btn green mr-resume", onclick: () => go(() => masterRouteScreen({ resume: true })) },
      `▶ Kaldığın Yerden Devam Et (${saved.step + 1}. Basamak)`) : null,
  ].filter(Boolean);
}

function gameScreen() {
  navMark("game");
  const LIVES = 3, QUESTION_MS = 20000, TIME_MS = 60000;
  const MODES = { lives: "Can Oyunu", time: "60 Saniye" };
  const body = h("div", { class: "game" }, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  const scoreEl = h("span", { class: "chip3d hidden" });
  const jokers = h("div", { class: "actions game-jokers hidden" });
  let poolItems = [], deck = [], g = null, raf = null, nextTimer = null;

  const stop = () => { cancelAnimationFrame(raf); clearTimeout(nextTimer); };
  // Süre yalnızca oyun görünürken ve pencere (çıkış onayı, F1) kapalıyken işler; beklenen sıradaki soru da bekler. Dönünce
  // kaldığı yerden sürer (Android GameActivity ile aynı).
  const syncClock = () => {
    if (!g) return;
    if (clockBlocked()) {
      if (g.pausedAt == null) { g.pausedAt = performance.now(); stop(); }
    } else if (g.pausedAt != null) {
      const waited = performance.now() - g.pausedAt;
      g.pausedAt = null;
      g.deadline += waited;
      g.qStart += waited;
      if (g.after) nextTimer = setTimeout(g.after, 300); else tick();
    }
  };
  const panel = (...kids) => { body.replaceChildren(...kids); animate(body, "enter"); window.scrollTo(0, 0); };

  const startPanel = () => {
    stop();
    g = null;
    scoreEl.classList.add("hidden");
    jokers.classList.add("hidden");
    const bankCount = poolItems.filter((x) => x.bank).length;
    panel(
      h("div", { class: "game-hero" }, h("div", { class: "game-logo", text: "🎮" }), h("h2", { text: "Soru Oyunu" }),
        h("p", { text: `${bankCount} Soru Bankası + ${poolItems.length - bankCount} deneme sorusu karışık gelir` })),
      h("h3", { class: "sec", text: "Oyun türünü seç" }),
      ...masterRouteEntry(),
      h("button", { class: "mode exam", onclick: () => start("lives") }, h("div", { class: "num", text: "❤️" }),
        h("div", null, h("b", { text: "Can Oyunu" }), h("span", { text: `3 can, soru başına 20 sn • Rekor: ${S.gameBest("lives")}` }))),
      h("button", { class: "mode test", onclick: () => start("time") }, h("div", { class: "num", text: "⚡" }),
        h("div", null, h("b", { text: "60 Saniye" }), h("span", { text: `Süre bitene kadar çöz; doğru +3 sn, yanlış −5 sn • Rekor: ${S.gameBest("time")}` }))),
      h("p", { class: "muted small", style: "white-space:pre-wrap;margin-top:18px", text:
        "🏅 Her doğru 100 puan + hız bonusu. Art arda doğrularda puan katlanır: 3 seri x2, 6 seri x3, 9 seri x4.\n🃏 Her oyunda birer joker: 50:50 (yanlış şıkları gizler), Pas (soruyu cezasız geçer), +10 sn.\n📊 Oyun cevapları istatistiklerine ve Yanlışlarım listesine karışmaz." }));
  };

  const draw = () => {
    if (!deck.length) deck = shuffle(poolItems.map((_, i) => i));
    return poolItems[deck.pop()];
  };
  const mult = () => 1 + Math.min(Math.floor(g.streak / 3), 3);

  const start = (mode) => {
    g = { mode, lives: LIVES, score: 0, streak: 0, best: 0, correct: 0, wrong: 0, half: false, pass: false, time: false, locked: false,
      pausedAt: null, after: null, deadline: mode === "time" ? performance.now() + TIME_MS : 0 };
    scoreEl.classList.remove("hidden");
    jokers.classList.remove("hidden");
    next();
  };

  let ui = null;
  const status = () => {
    scoreEl.textContent = `⭐ ${g.score}`;
    ui.lives.textContent = g.mode === "lives" ? "❤️".repeat(g.lives) + "🤍".repeat(LIVES - g.lives) : `✅ ${g.correct} doğru`;
    ui.streak.textContent = g.streak >= 2 ? `🔥 ${g.streak} seri • x${mult()}` : "";
    if (g.streak > 0 && g.streak % 3 === 0) animate(ui.streak, "pop");
  };
  const paintJokers = () => {
    jokers.replaceChildren(
      h("button", { class: "btn secondary", disabled: g.half, onclick: jokerHalf }, "50:50"),
      h("button", { class: "btn secondary", disabled: g.pass, onclick: jokerPass }, "Pas ⏭"),
      h("button", { class: "btn secondary", disabled: g.time, onclick: jokerTime }, "+10 sn ⏱"));
  };
  const float = (text, color) => {
    ui.float.textContent = text;
    ui.float.style.color = color;
    animate(ui.float, "rise");
  };

  const next = () => {
    stop();
    const item = draw();
    g.item = item;
    g.locked = false;
    g.after = null;
    g.qStart = performance.now();
    if (g.mode === "lives") g.deadline = g.qStart + QUESTION_MS;
    const q = item.q;
    ui = {
      lives: h("span", { class: "g-lives" }), streak: h("span", { class: "g-streak" }), timer: h("b", { class: "g-timer" }),
      bar: h("div"), float: h("div", { class: "g-float" }),
      opts: q.options.map((o, i) => h("button", { class: "option", style: `animation-delay:${i * 60}ms`, "data-key": optionKeys(i), onclick: () => answer(i) },
        h("span", { class: "letter", text: LETTERS[i] }), h("span", { class: "otext", text: o }))),
    };
    body.replaceChildren(
      h("div", { class: "g-status" }, ui.lives, h("span", { class: "grow" }), ui.streak, ui.timer),
      h("div", { class: "progress g-bar" }, ui.bar),
      h("div", { class: "card g-question pop" }, h("span", { class: "badge", text: `Soru ${g.correct + g.wrong + 1} • ${item.source}` }), h("div", { class: "qtext", text: q.text })),
      h("div", { class: "g-opts" }, ...ui.opts), ui.float);
    window.scrollTo(0, 0);
    status();
    paintJokers();
    tick();
    syncClock();
  };

  const tick = () => {
    if (!g || g.locked || g.pausedAt != null) return;
    const left = Math.max(0, g.deadline - performance.now());
    const total = g.mode === "lives" ? QUESTION_MS : TIME_MS;
    ui.bar.style.width = `${Math.min(100, (left * 100) / total)}%`;
    ui.timer.textContent = `⏱ ${Math.ceil(left / 1000)} sn`;
    ui.timer.classList.toggle("low", left < 5000);
    if (left <= 0) {
      if (g.mode === "lives") answer(-1); else { g.locked = true; finish(); }
      return;
    }
    raf = requestAnimationFrame(tick);
  };

  const answer = (i) => {
    if (!g || g.locked) return;
    g.locked = true;
    cancelAnimationFrame(raf);
    const q = g.item.q;
    const ok = i === q.answer;
    ui.opts.forEach((o, k) => { o.disabled = true; if (k !== q.answer && k !== i) o.classList.add("dim"); });
    ui.opts[q.answer].classList.add("correct");
    if (ok) {
      g.correct++;
      g.streak++;
      g.best = Math.max(g.best, g.streak);
      const remaining = g.mode === "lives" ? Math.max(0, g.deadline - performance.now()) : Math.max(0, QUESTION_MS - (performance.now() - g.qStart));
      const gained = (100 + Math.floor(remaining / 1000) * 5) * mult();
      g.score += gained;
      if (g.mode === "time") g.deadline += 3000;
      float(`+${gained}`, "var(--correct)");
      animate(ui.opts[i], "pop");
    } else {
      g.wrong++;
      g.streak = 0;
      if (i >= 0) { ui.opts[i].classList.add("wrong"); animate(ui.opts[i], "shake"); }
      if (g.mode === "lives") { g.lives--; animate(ui.lives, "shake"); } else g.deadline -= 5000;
      float(i < 0 ? "⏰ Süre doldu" : "✗ Yanlış", "var(--wrong)");
    }
    status();
    const over = (g.mode === "lives" && g.lives <= 0) || (g.mode === "time" && performance.now() >= g.deadline);
    g.after = () => (over ? finish() : next());
    nextTimer = setTimeout(g.after, ok ? 850 : 1700);
  };

  function jokerHalf() {
    if (!g || g.half || g.locked) return;
    g.half = true;
    const q = g.item.q;
    const wrongs = shuffle(q.options.map((_, k) => k).filter((k) => k !== q.answer));
    wrongs.slice(0, q.options.length >= 5 ? 3 : Math.max(1, q.options.length - 2)).forEach((k) => { ui.opts[k].disabled = true; ui.opts[k].classList.add("gone"); });
    paintJokers();
  }
  function jokerPass() {
    if (!g || g.pass || g.locked) return;
    g.pass = true;
    next();
  }
  function jokerTime() {
    if (!g || g.time || g.locked) return;
    g.time = true;
    g.deadline += 10000;
    float("+10 sn", "var(--primary)");
    paintJokers();
  }

  const finish = () => {
    stop();
    const prev = S.gameBest(g.mode);
    const record = g.score > prev;
    if (record) S.saveGameBest(g.mode, g.score);
    S.addRecent({ type: "game", title: `Soru Oyunu – ${MODES[g.mode]}`, sub: `${g.score} puan • ${g.correct} doğru` });
    scoreEl.classList.add("hidden");
    jokers.classList.add("hidden");
    const scoreBig = h("div", { class: "game-score", text: "0" });
    const mode = g.mode;
    panel(
      h("div", { class: "game-hero" },
        h("div", { class: "game-logo pop", text: record && g.score > 0 ? "🏆" : g.correct >= 10 ? "🌟" : g.correct >= 5 ? "💪" : "🎯" }),
        h("h2", { text: record && g.score > 0 ? "Yeni rekor! 🎉" : "Oyun bitti" }), scoreBig,
        h("p", { style: "white-space:pre-wrap", text: `${g.correct} doğru • ${g.wrong} yanlış • en uzun seri ${g.best}\nEn yüksek skor: ${Math.max(prev, g.score)}` })),
      h("div", { class: "actions" }, h("button", { class: "btn secondary", onclick: startPanel }, "Oyun Türleri"), h("button", { class: "btn", onclick: () => start(mode) }, "Tekrar Oyna")));
    const target = g.score, t0 = performance.now();
    const count = (t) => {
      const k = Math.min(1, (t - t0) / 900);
      scoreBig.textContent = String(Math.round(target * k));
      if (k < 1) raf = requestAnimationFrame(count);
    };
    raf = requestAnimationFrame(count);
    g = null;
  };

  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Geri", onclick: back }, "‹"), h("h1", { text: "Soru Oyunu" }), scoreEl),
    body, jokers);
  Promise.all([loadBank(), loadExams().catch(() => [])]).then(([b, ex]) => {
    if (!document.body.contains(el)) return;
    poolItems = [
      ...b.questions.filter((q) => q.options.length >= 2).map((q) => ({ q, source: b.sections[q.section] || "", bank: true })),
      ...(ex || []).flatMap((e) => e.questions.filter((q) => q.options.length >= 2).map((q) => ({ q, source: e.title, bank: false }))),
    ];
    startPanel();
  }).catch((e) => body.replaceChildren(h("p", { class: "muted", text: "Sorular yüklenemedi. " + (e.message || "") })));
  document.addEventListener("visibilitychange", syncClock);
  dialogListeners.add(syncClock);
  const confirmExit = (then) => {
    if (!g) return false;
    confirmDialog("Oyundan çıkılsın mı?", "Bu oyunun puanı kaydedilmeyecek.", "Çık", "Oyuna Dön").then((yes) => {
      if (yes) { g = null; stop(); then(); }
    });
    return true;
  };
  return {
    el,
    guard: () => confirmExit(forceBack),
    leave: confirmExit,
    cleanup: () => {
      stop();
      g = null;
      document.removeEventListener("visibilitychange", syncClock);
      dialogListeners.delete(syncClock);
    },
  };
}

// ================================================================ Üstadın Vergi Rotası
// 15 basamaklı kariyer ve strateji soru oyunu: Gelir Uzman Yrd. → Gelir Uzmanı → VD Md.Yrd. → VD Müdürü → Grup Müdürü →
// Vergi Rotası Üstadı. 5. ve 10. basamak güvenli baraj; başta ve her barajda 1 mevzuat rozeti seçilir (en fazla 3).
// Kurallar master-route.js'de (Android'deki MasterRouteActivity ile aynı). Cevaplar istatistiklere ve Yanlışlarım listesine
// karışmaz; ☆ Kaydet doğrudan Kaydettiklerim'e yazar. Çıkınca oyun kaydedilir ve kaldığı basamaktan sürer.
// Telefonda basamak merdiveni üstteki unvan düğmesiyle alttan açılır; 1024 px ve üzerinde sağda canlı "Kule" paneli durur.

function masterRouteScreen({ resume = false } = {}) {
  navMark("game");
  const fmt = (n) => trCount(Math.round(n));
  const body = h("div", { class: "mr-main" }, h("div", { class: "loading" }, h("div", { class: "spinner" })));
  const tower = h("aside", { class: "mr-tower", "aria-label": "Üstadın Vergi Rotası Kulesi" });
  const withdrawBtn = h("button", { class: "mr-withdraw hidden", "data-key": "q", onclick: () => askWithdraw() }, "← Çekil");
  const pauseBtn = h("button", { class: "icon-btn hidden", "aria-label": "Kaydet ve çık", title: "Kaydet ve çık", onclick: () => saveAndExit() }, "⏸");
  const stepBtn = h("button", { class: "mr-stepchip", onclick: () => showLadder() }, "Üstadın Vergi Rotası");
  const speech = readAloud();
  let byId = new Map(), items = [], g = null, raf = null, ui = null;

  const stop = () => cancelAnimationFrame(raf);
  const playing = () => !!g && g.phase !== "over" && g.phase !== "intro";
  const itemOf = (ref) => {
    const x = ref && byId.get(String(ref.id));
    return x ? { ...x, src: ref.src } : null;
  };
  // Kitap güncellenip kayıtlı bir soru kaldırıldıysa yerine kullanılmamış bir soru gelir.
  const replacement = () => {
    const used = new Set([...g.deck, ...g.reserves, g.cur, g.pending].filter(Boolean).map((r) => String(r.id)));
    const free = items.filter((x) => !used.has(x.id) && x.q.options.length >= 3);
    const x = free[Math.floor(Math.random() * free.length)];
    return x ? { id: x.id, src: x.exam ? "d" : "k" } : null;
  };
  const left = () => (g.frozenLeft != null ? g.frozenLeft : g.pausedLeft != null ? g.pausedLeft : Math.max(0, g.deadline - performance.now()));

  // ------------------------------------------------ kayıt
  const persist = () => {
    if (!playing()) return;
    const q = g.phase === "question";
    S.saveMasterRouteRun({
      v: 1, step: g.step, score: g.score, guaranteed: g.guaranteed, badges: g.badges, deck: g.deck, reserves: g.reserves,
      reserveUsed: g.reserveUsed, history: g.history, points: g.points, cur: q ? g.cur : g.pending, leftMs: q && !g.locked ? Math.round(left()) : null,
      elim: q ? [...g.elim] : [], uzlasma: q && g.uzlasma, islahUsed: q && g.islahUsed,
      pendingBadge: g.phase === "badge" || !!g.pendingBadge, offer: g.offer || null, ts: Date.now(),
    });
  };
  const saveIfPlaying = () => {
    if (!playing()) return;
    persist();
    S.addRecent({ type: "game_master_route", title: `Üstadın Vergi Rotası • ${g.step + 1}. Basamaktan Devam Et`,
      sub: `⭐ ${fmt(g.score)} puan • 🏛️ Garanti ${fmt(g.guaranteed)}` });
  };
  const saveAndExit = () => {
    if (!playing()) return back();
    saveIfPlaying();
    toast(`Oyun kaydedildi • ${g.step + 1}. basamaktan devam edebilirsin`);
    g = null;
    stop();
    forceBack();
  };

  // ------------------------------------------------ üst çubuk, mini harita, kule
  const chrome = () => {
    const on = playing();
    withdrawBtn.classList.toggle("hidden", !on);
    pauseBtn.classList.toggle("hidden", !on);
    if (on) {
      stepBtn.replaceChildren(h("b", { text: `Basamak ${g.step + 1}/15 ▾` }), h("small", { text: M.STEPS[g.step].rank }));
      withdrawBtn.textContent = `← Çekil (${fmt(g.score)})`;
      withdrawBtn.disabled = !(g.phase === "question" && !g.locked);
    } else stepBtn.textContent = g?.phase === "over" && g.end === "summit" ? "👑 Vergi Rotası Üstadı" : "Üstadın Vergi Rotası";
    paintTower();
  };
  const stepState = (i) => (!g || g.phase === "intro" ? "" : i < g.step || (g.phase === "over" && g.end === "summit") ? " done" : i === g.step ? " cur" : "");
  const paintTower = () => {
    tower.replaceChildren(h("div", { class: "mr-tower-head" }, h("b", { text: "🏛️ Üstadın Vergi Rotası Kulesi" }),
      h("span", { text: g && g.phase !== "intro" ? `Garanti: ${fmt(g.guaranteed)} • Toplam: ${fmt(g.score)}` : "15 basamak • 2 güvenli baraj" })),
      ...M.STEPS.map((st, i) => h("div", { class: "mr-trow" + stepState(i) + (st.safe ? " safe" : "") + (st.summit ? " summit" : "") },
        h("span", { class: "n", text: stepState(i) === " done" ? "✓" : String(i + 1) }),
        h("span", { class: "grow", text: st.title }), h("b", { text: fmt(st.base) }))).reverse());
  };
  const minimap = () => h("div", { class: "mr-map", "aria-hidden": "true" }, ...M.STEPS.map((st, i) =>
    h("i", { class: stepState(i) + (st.safe ? " safe" : "") + (st.summit ? " summit" : "") })));

  // Pencere açıkken (çekilme onayı, merdiven, F1) ve ekran görünmüyorken süre işlemez; dönünce kaldığı yerden sürer.
  const pauseTimer = () => { if (g?.phase === "question" && !g.locked && g.pausedLeft == null) { g.pausedLeft = left(); stop(); } };
  const resumeTimer = () => {
    if (g?.phase !== "question" || g.pausedLeft == null) return;
    g.deadline = performance.now() + g.pausedLeft;
    g.pausedLeft = null;
    if (!g.locked) tick();
  };
  const syncClock = () => (clockBlocked() ? pauseTimer() : resumeTimer());
  dialogListeners.add(syncClock);

  const showLadder = async () => {
    if (!g || g.phase === "intro") return;
    await sheetDialog({
      title: "Üstadın Vergi Rotası", icon: "🏆",
      subtitle: `Garanti baraj: ${fmt(g.guaranteed)} • Toplam: ${fmt(g.score)}`,
      items: M.STEPS.map((st, i) => {
        const s = stepState(i);
        return { title: `${i + 1}. ${st.title}`, icon: s === " done" ? "✓" : String(i + 1), checked: s === " cur",
          color: st.summit ? "exam" : st.safe ? "marks" : s === " done" ? "test" : "brand",
          sub: `${fmt(st.base)} puan • ${M.stepSeconds(i, g.badges || [])} sn${st.safe ? " • 🏛️ Güvenli baraj" : ""}${st.summit ? " • 👑 Zirve" : ""}` };
      }).reverse(),
    });
  };

  // ------------------------------------------------ rozetler
  const badgeBar = () => {
    const slots = [];
    for (let k = 0; k < M.MAX_BADGES; k++) {
      const b = g.badges[k];
      if (!b) { slots.push(h("div", { class: "mr-slot empty" }, h("span", { class: "ic plus", text: "+" }), h("small", { text: "boş yuva" }))); continue; }
      const def = M.BADGES[b.id];
      const usable = def.active && b.left !== 0 && g.phase === "question" && !g.locked && !g.uzlasma;
      slots.push(h(def.active ? "button" : "div", {
        class: "mr-slot" + (def.active ? " active" : "") + (b.left === 0 ? " spent" : ""), title: def.desc,
        ...(def.active ? { "data-key": "r j", disabled: !usable, onclick: useUzlasma, "aria-label": `${def.name} rozetini kullan` } : {}),
      }, h("span", { class: "ic", text: def.icon }), h("span", { class: "nm", text: def.name.replace(/ \(.*\)$/, "") }),
        h("small", { text: b.left < 0 ? "süresiz" : `${b.left} hak` })));
    }
    return h("div", { class: "mr-badges" }, ...slots);
  };

  const choose = (title, sub) => {
    g.phase = "badge";
    if (!g.offer) g.offer = M.badgeOffer(g.badges);
    persist();
    chrome();
    const cards = g.offer.map((id, i) => {
      const d = M.BADGES[id];
      return h("button", { class: "mr-badge-card", "data-key": String(i + 1), onclick: () => pick(id) },
        h("div", { class: "ic", text: d.icon }), h("div", { class: "grow" }, h("b", { text: d.name }), h("span", { text: d.desc })));
    });
    body.replaceChildren(minimap(),
      h("div", { class: "mr-hero small" }, h("div", { class: "game-logo", text: "🎖️" }), h("h2", { text: title }), sub ? h("p", { text: sub }) : ""),
      ...cards, h("p", { class: "muted small", text: `Envanter: ${g.badges.length}/${M.MAX_BADGES} rozet. Bir karta dokun (bilgisayarda 1–3).` }));
    animate(body, "enter");
    window.scrollTo(0, 0);
  };
  const pick = (id) => {
    if (!g || g.phase !== "badge") return;
    g.badges.push({ id, left: M.BADGES[id].charges });
    g.offer = null;
    g.pendingBadge = false;
    toast(`${M.BADGES[id].icon} ${M.BADGES[id].name} kuşanıldı`);
    showQuestion(g.pending || g.deck[g.step]);
  };
  const baraj = () => `${g.step >= 10 ? "2." : "1."} Güvenli Baraj geçildi!`;

  // ------------------------------------------------ soru
  const float = (text, color) => {
    ui.float.textContent = text;
    ui.float.style.color = color;
    animate(ui.float, "rise");
  };
  const paintMult = () => {
    const m = M.multiplier(g.badges, ui.it.section, ui.it.exam, g.uzlasma);
    ui.mult.textContent = m === 1 ? "" : `⚡ x${m.toFixed(1)}`;
    ui.mult.classList.toggle("hidden", m === 1);
  };
  const activeWrongs = (q) => q.options.map((_, k) => k).filter((k) => k !== q.answer && !g.elim.has(k));
  const eliminate = (q, n) => {
    const wrongs = activeWrongs(q);
    shuffle(wrongs).slice(0, Math.max(0, Math.min(n, wrongs.length - 1))).forEach((k) => g.elim.add(k));
  };
  const paintBadges = () => ui.badgeHost.replaceChildren(badgeBar());

  function showQuestion(ref, restore = null) {
    stop();
    let it = itemOf(ref);
    if (!it) {
      ref = replacement();
      it = itemOf(ref);
      if (!it) { commit("withdraw"); return renderOver(); }
    }
    g.phase = "question";
    g.cur = ref;
    g.pending = null;
    g.locked = false;
    g.frozenLeft = null;
    g.pausedLeft = null;
    g.elim = new Set(restore?.elim || []);
    g.uzlasma = !!restore?.uzlasma;
    g.islahUsed = !!restore?.islahUsed;
    const q = it.q;
    g.total = M.stepSeconds(g.step, g.badges) * 1000;
    const startLeft = restore?.leftMs != null ? Math.min(g.total, Math.max(0, restore.leftMs)) : g.total;
    if (!restore && M.hasBadge(g.badges, "KANUN_UZMANI") && !it.exam && M.isCoreLaw(it.section)) eliminate(q, 1);
    if (g.uzlasma) g.frozenLeft = startLeft;

    const star = h("button", { class: "star", "data-key": "k" }, "☆");
    const paintStar = (on) => {
      star.classList.toggle("on", on);
      star.textContent = on ? "★" : "☆";
      star.setAttribute("aria-label", on ? "Kaydı kaldır" : "Soruyu kaydet");
    };
    star.onclick = () => {
      const on = S.toggleBookmark(it.id);
      paintStar(on);
      toast(on ? "Kaydettiklerim'e eklendi" : "Kaydettiklerim'den çıkarıldı");
    };
    paintStar(S.isBookmarked(it.id));
    const qtext = h("div", { class: "qtext", text: q.text });
    ui = {
      it, qtext,
      timer: h("b", { class: "g-timer" }), bar: h("div"), float: h("div", { class: "g-float" }),
      mult: h("span", { class: "mr-chip mult" }), warn: h("div", { class: "mr-warn hidden" }),
      explain: h("div", { class: "mr-explain hidden" }), next: h("button", { class: "btn hidden", "data-key": "enter space" }),
      badgeHost: h("div"),
      opts: q.options.map((o, i) => h("button", { class: "option", style: `animation-delay:${i * 60}ms`, "data-key": optionKeys(i), onclick: () => answer(i) },
        h("span", { class: "letter", text: LETTERS[i] }), h("span", { class: "otext", text: o }))),
    };
    paintBadges();
    body.replaceChildren(
      minimap(),
      h("div", { class: "mr-status" }, ui.timer, h("span", { class: "grow" }),
        h("span", { class: "mr-pill gold", text: `🏛️ Garanti ${fmt(g.guaranteed)}` }), h("span", { class: "mr-pill", text: `⭐ ${fmt(g.score)}` })),
      h("div", { class: "progress g-bar mr-bar" }, ui.bar),
      ui.badgeHost,
      h("div", { class: "card g-question pop" },
        h("div", { class: "mr-meta" },
          h("span", { class: "badge", text: it.section || (it.exam ? "Deneme Sınavı" : "Soru Bankası") }),
          h("span", { class: "mr-chip src-" + ref.src, text: M.SOURCES[ref.src] }), ui.mult, h("span", { class: "grow" }), star),
        qtext),
      h("div", { class: "g-opts" }, ...ui.opts), ui.warn, ui.float, ui.explain, h("div", { class: "actions mr-next" }, ui.next), speech.bar);
    paintMult();
    g.elim.forEach((k) => { ui.opts[k].disabled = true; ui.opts[k].classList.add("gone"); });
    if (g.islahUsed) {
      ui.warn.textContent = "🔄 Pişmanlık ve Islah kullanıldı: bu soruda yanlış şık kapandı, son seçim hakkın kaldı.";
      ui.warn.classList.remove("hidden");
    }
    speech.setContent([{ text: speechClean(q.text), el: qtext },
      ...q.options.map((o, i) => ({ text: `${LETTERS[i]} şıkkı. ${speechClean(o)}`, el: ui.opts[i] }))]);
    window.scrollTo(0, 0);
    g.deadline = performance.now() + startLeft;
    chrome();
    persist();
    tick();
    syncClock();
  }

  function tick() {
    if (!g || g.phase !== "question" || g.locked || g.pausedLeft != null) return;
    const l = left();
    ui.bar.style.width = `${Math.min(100, (l * 100) / g.total)}%`;
    ui.timer.textContent = `${g.frozenLeft != null ? "⏸" : "⏱"} ${Math.ceil(l / 1000)} sn`;
    ui.timer.classList.toggle("low", l < 5000 && g.frozenLeft == null);
    if (l <= 0) return void answer(-1);
    if (g.frozenLeft == null) raf = requestAnimationFrame(tick);
  }

  function useUzlasma() {
    if (!g || g.phase !== "question" || g.locked || g.uzlasma || !M.hasBadge(g.badges, "UZLASMA")) return;
    M.useBadge(g.badges, "UZLASMA");
    g.uzlasma = true;
    g.frozenLeft = left();
    stop();
    eliminate(ui.it.q, 2);
    g.elim.forEach((k) => { ui.opts[k].disabled = true; ui.opts[k].classList.add("gone"); });
    paintMult();
    paintBadges();
    float("⚖️ Uzlaşma: süre durdu, puan ×0,8", "var(--primary)");
    tick();
    persist();
  }

  function answer(i) {
    if (!g || g.phase !== "question" || g.locked || g.elim.has(i)) return;
    const q = ui.it.q;
    if (i === q.answer) return onCorrect(i);
    if (i >= 0 && !g.islahUsed && M.useBadge(g.badges, "PISMANLIK_ISLAH")) {
      g.islahUsed = true;
      g.elim.add(i);
      ui.opts[i].classList.add("wrong");
      ui.opts[i].disabled = true;
      animate(ui.opts[i], "shake");
      ui.warn.textContent = "🔄 Pişmanlık ve Islah (VUK m.371): yanlış şık kapandı. İkinci bir şık seç; doğru bilirsen +250 puan!";
      ui.warn.classList.remove("hidden");
      animate(ui.warn, "pop");
      paintBadges();
      persist();
      return;
    }
    onWrong(i);
  }

  const lock = () => {
    g.locked = true;
    stop();
    ui.opts.forEach((o) => { o.disabled = true; });
  };
  const showExplain = (cls, heading, label, onNext) => {
    const q = ui.it.q;
    ui.explain.className = "mr-explain " + cls;
    ui.explain.replaceChildren(h("b", { text: heading }),
      h("p", { class: "mr-answer", text: `Doğru cevap: ${LETTERS[q.answer]}) ${q.options[q.answer]}` }),
      q.explanation.trim() ? h("p", { text: q.explanation }) : "");
    ui.next.textContent = label;
    ui.next.onclick = onNext;
    ui.next.classList.remove("hidden");
    speech.setContent([{ text: speechClean(`${heading}. Doğru cevap ${LETTERS[q.answer]} şıkkı: ${q.options[q.answer]}. ${q.explanation}`), el: ui.explain }]);
    animate(ui.explain, "pop");
    setTimeout(() => ui.explain.scrollIntoView({ behavior: "smooth", block: "nearest" }), 120);
  };

  function onCorrect(i) {
    const it = ui.it;
    const l = left();
    lock();
    ui.opts.forEach((o, k) => { if (k !== i && !g.elim.has(k)) o.classList.add("dim"); });
    ui.opts[i].classList.add("correct");
    animate(ui.opts[i], "pop");
    const pts = M.stepPoints(g.step, Math.floor(l / 1000), M.speedRate(g.badges), g.islahUsed ? M.ISLAH_BONUS : 0,
      M.multiplier(g.badges, it.section, it.exam, g.uzlasma));
    g.score += pts;
    g.points.push(pts);
    float(`+${fmt(pts)}`, "var(--correct)");
    const st = M.STEPS[g.step];
    g.history.push(st.summit ? "summit" : st.safe ? "safe" : "ok");
    if (st.safe) g.guaranteed = g.score;
    g.phase = "explain";
    paintBadges();
    if (st.summit) {
      commit("summit");
      return showExplain("ok", `👑 Zirve! +${fmt(pts)} puan`, "Zirveyi Gör 👑", renderOver);
    }
    g.step++;
    g.pendingBadge = !!st.safe && g.badges.length < M.MAX_BADGES;
    persist();
    chrome();
    const promo = M.promotionAfter(g.step - 1);
    const head = (st.safe ? `🏛️ ${st.rank} barajı kilitlendi! +${fmt(pts)} puan (garanti ${fmt(g.guaranteed)})`
      : `✓ Doğru! +${fmt(pts)} puan${g.islahUsed ? " (Islah bonusu dahil)" : ""}`) + (promo ? `\n🎖️ Terfi: ${promo}` : "");
    if (promo) toast(`🎖️ Terfi! Yeni unvanın: ${promo}`);
    showExplain("ok", head, g.pendingBadge ? "Baraj Ödülü: Yeni Rozet Seç 🎖️" : "Sonraki Basamağa Geç ›", () => {
      if (g.pendingBadge) choose(baraj(), "Yeni bir mevzuat rozeti seçerek envanterine ekle.");
      else showQuestion(g.deck[g.step]);
    });
  }

  function onWrong(i) {
    const it = ui.it;
    lock();
    ui.opts[it.q.answer].classList.add("correct");
    ui.opts.forEach((o, k) => { if (k !== it.q.answer && k !== i && !g.elim.has(k)) o.classList.add("dim"); });
    if (i >= 0) { ui.opts[i].classList.add("wrong"); animate(ui.opts[i], "shake"); }
    float(i < 0 ? "⏰ Süre doldu" : "✗ Yanlış", "var(--wrong)");
    if (M.useBadge(g.badges, "IHTIRAZI_KAYIT")) {
      g.history.push("shield");
      const tier = M.STEPS[g.step].tier - 1;
      const k = g.reserveUsed[tier] ? g.reserveUsed.findIndex((u) => !u) : tier;
      if (k >= 0) g.reserveUsed[k] = true;
      g.pending = k >= 0 && g.reserves[k] ? g.reserves[k] : replacement();
      g.phase = "explain";
      persist();
      chrome();
      paintBadges();
      return showExplain("shield", `🛡️ İhtirazi Kayıt devrede: elenmedin! ${i < 0 ? "Süre doldu." : "Cevabın yanlıştı."}`,
        "Yedek Soruya Geç ›", () => showQuestion(g.pending));
    }
    g.history.push("out");
    // Sonuç hemen kaydedilir (bu arada çıkılsa da elenme geçerlidir); oyun sonu ekranı biraz sonra açılır.
    commit("out", { q: it.q, wrong: i, section: it.section });
    setTimeout(() => { if (document.body.contains(el)) renderOver(); }, 1100);
  }

  function askWithdraw() {
    if (!g || g.phase !== "question" || g.locked) return;
    const rank = M.rankAfter(g.step);
    confirmDialog("Puanı al ve çekil?",
      `Şu ana kadar topladığın ${fmt(g.score)} puan${rank ? ` ve "${rank}" unvanı` : ""} rekor tablosuna yazılır; baraja düşmezsin. Tırmanış burada biter.`,
      "Puanı Al ve Çekil", "Tırmanışa Dön").then((yes) => {
      if (yes && g?.phase === "question") { commit("withdraw"); renderOver(); }
    });
  }

  // ------------------------------------------------ oyun sonu
  /** Tırmanışı bitirir ve sonucu kaydeder (çekilme, elenme, zirve); ekran renderOver ile çizilir. */
  function commit(end, info = null) {
    if (!playing()) return;
    stop();
    const passed = end === "summit" ? 15 : g.step;
    const final = end === "out" ? g.guaranteed : g.score;
    // Elenen oyuncunun unvanı son geçtiği güvenli barajdır; rekor tablosuna ulaştığı en yüksek basamak yazılır.
    const title = end === "out" ? (passed >= 10 ? "VD Müdürü" : passed >= 5 ? "Gelir Uzmanı" : "") : M.rankAfter(passed);
    const prev = S.masterRoute();
    S.recordMasterRoute(final, passed, M.rankAfter(passed));
    S.saveMasterRouteRun(null);
    S.addRecent({ type: "game_master_route", title: "Üstadın Vergi Rotası", sub: `${title || "Henüz unvan yok"} • ${fmt(final)} puan • ${passed}/15 basamak` });
    g.phase = "over";
    g.end = end;
    g.result = { passed, final, title, info, prevHigh: prev.highScore, record: final > prev.highScore };
    chrome();
  }

  function renderOver() {
    if (!g?.result) return;
    stop();
    speech.stop();
    const { passed, final, title, info, prevHigh, record } = g.result;
    const end = g.end;
    const share = M.shareText(g.history, final, title, end);
    const scoreBig = h("div", { class: "game-score", text: "0" });
    const kids = [
      minimap(),
      h("div", { class: "mr-hero" + (end === "out" ? " out" : "") },
        h("div", { class: "game-logo pop", text: end === "summit" ? "👑" : end === "withdraw" ? "🏛️" : "🔴" }),
        h("h2", { text: end === "summit" ? "Vergi Rotası Üstadı! 👑" : end === "withdraw" ? "Puanını aldın, çekildin" : "Rotadan düştün" }),
        scoreBig,
        h("p", { style: "white-space:pre-wrap", text: `${title ? `Unvan: ${title}` : "Henüz unvan yok"} • ${passed}/15 basamak` +
          (end === "out" ? `\nPuanın son güvenli baraja düştü.` : "") +
          (record && final > 0 ? "\nYeni rekor! 🎉" : `\nEn yüksek skor: ${fmt(Math.max(prevHigh, final))}`) })),
    ];
    if (end === "out" && info) {
      const q = info.q;
      kids.push(h("div", { class: "card mr-lost" },
        info.section ? h("span", { class: "badge", text: info.section }) : "",
        h("b", { text: info.wrong < 0 ? "⏰ Süre doldu" : `✗ Cevabın: ${LETTERS[info.wrong]}) ${q.options[info.wrong]}` }),
        h("p", { class: "mr-answer", text: `✓ Doğru cevap: ${LETTERS[q.answer]}) ${q.options[q.answer]}` }),
        q.explanation.trim() ? h("p", { text: q.explanation }) : "",
        info.section ? h("p", { class: "muted small", text: `💡 Rotaya dönmeden önce "${info.section}" konusunu Konu Anlatımı ya da Hızlı Tekrar'dan tazeleyebilirsin.` }) : ""));
    }
    // Tırmanış karnesi: geçilen her basamağın puanı (barajlar altın).
    if (g.points.length) {
      kids.push(h("div", { class: "card mr-card" }, h("b", { text: "📋 Tırmanış Karnesi" }),
        ...g.points.map((p, i) => h("div", { class: "mr-crow" + (M.STEPS[i].safe || M.STEPS[i].summit ? " safe" : "") },
          h("span", { class: "n", text: String(i + 1) }), h("span", { class: "grow", text: M.STEPS[i].title }), h("b", { text: `+${fmt(p)}` }))),
        end === "out" && passed < 15 ? h("div", { class: "mr-crow out" }, h("span", { class: "n", text: String(passed + 1) }),
          h("span", { class: "grow", text: M.STEPS[passed].title }), h("b", { text: "🔴" })) : ""));
    }
    kids.push(h("div", { class: "mr-share", text: g.history.length ? share.split("\n")[2] : "" }),
      h("button", { class: "btn green", onclick: async () => { if (await copyText(share)) toast("Sonuç kopyalandı; WhatsApp'a yapıştırabilirsin"); } }, "📋 Sonucu Kopyala (WhatsApp)"),
      h("div", { class: "actions" }, h("button", { class: "btn secondary", onclick: back }, "Oyun Türleri"),
        h("button", { class: "btn", onclick: () => startNew() }, "Yeniden Tırman")));
    body.replaceChildren(...kids);
    animate(body, "enter");
    window.scrollTo(0, 0);
    const t0 = performance.now();
    const count = (t) => {
      const k = Math.min(1, (t - t0) / 900);
      scoreBig.textContent = fmt(final * k);
      if (k < 1) raf = requestAnimationFrame(count);
    };
    raf = requestAnimationFrame(count);
  }

  // ------------------------------------------------ başlangıç
  const startNew = () => {
    stop();
    const stats = S.sectionStats();
    const answered = new Set(items.filter((x) => S.isAnswered(x.id)).map((x) => x.id));
    const built = M.buildMasterRouteDeck({ items, stats, answered, wrongs: S.wrongIds(), marks: S.bookmarkIds() });
    g = { phase: "badge", step: 0, score: 0, guaranteed: 0, badges: [], deck: built.deck, reserves: built.reserves,
      reserveUsed: [false, false, false], history: [], points: [], cur: null, pending: null, offer: null, pendingBadge: true, elim: new Set() };
    choose("Mevzuat rozetini seç", "Tırmanışa başlamadan önce envanterine 1 rozet ekle.");
  };
  const resumeRun = (run) => {
    g = { ...run, phase: "badge", pending: null, elim: new Set(), points: Array.isArray(run.points) ? run.points.slice() : [],
      reserveUsed: Array.isArray(run.reserveUsed) ? run.reserveUsed.slice(0, 3) : [false, false, false] };
    if (run.pendingBadge) {
      g.pending = run.cur || null;
      return choose(g.step === 0 ? "Mevzuat rozetini seç" : baraj(), "Kaldığın yerden: envanterine 1 rozet ekle.");
    }
    showQuestion(run.cur || g.deck[g.step],
      run.cur && run.leftMs != null ? { leftMs: run.leftMs, elim: run.elim, uzlasma: run.uzlasma, islahUsed: run.islahUsed } : null);
  };

  const intro = () => {
    g = { phase: "intro" };
    chrome();
    const rec = S.masterRoute();
    const saved = M.checkSavedRun(S.masterRouteSavedRun());
    const kids = [
      h("div", { class: "mr-hero" }, h("div", { class: "game-logo", text: "🏆" }), h("h2", { text: "Üstadın Vergi Rotası" }),
        h("p", { text: "Gelir Uzman Yrd.'dan Vergi Rotası Üstadı'na 15 basamaklı kariyer tırmanışı." }),
        h("p", { class: "mr-rec", text: rec.highScore ? `Rekor: ${fmt(rec.highScore)} puan • En yüksek: ${rec.maxStep}/15${rec.highestTitle ? ` (${rec.highestTitle})` : ""}` : "Henüz rekor yok; ilk tırmanışını yap!" })),
    ];
    if (saved) kids.push(h("button", { class: "btn green", "data-key": "enter", onclick: () => resumeRun(saved) },
      `▶ Kaldığın Yerden Devam Et (${saved.step + 1}. Basamak)`));
    kids.push(h("button", { class: "btn" + (saved ? " secondary" : ""), ...(saved ? {} : { "data-key": "enter" }), onclick: async () => {
      if (saved && !(await confirmDialog("Yeni tırmanış başlatılsın mı?", `Kayıtlı oyunun (${saved.step + 1}. basamak, ${fmt(saved.score)} puan) silinir.`, "Yeni Başlat"))) return;
      S.saveMasterRouteRun(null);
      startNew();
    } }, saved ? "Yeni Tırmanış Başlat" : "Tırmanışa Başla"),
      h("h3", { class: "sec", text: "Kariyer basamakları" }),
      ...M.TIER_NAMES.map((name, t) => {
        const steps = M.STEPS.map((s, i) => ({ s, i })).filter((x) => x.s.tier === t + 1);
        return h("div", { class: "card mr-tier" }, h("b", { text: `Kademe ${t + 1} • ${name} (${steps[0].i + 1}–${steps[steps.length - 1].i + 1}. basamak)` }),
          h("span", { text: steps.map((x) => `${x.i + 1}. ${x.s.title}${x.s.safe ? " 🏛️" : x.s.summit ? " 👑" : ""}`).join(" → ") }));
      }),
      h("h3", { class: "sec", text: "Mevzuat rozetleri (en fazla 3)" }),
      ...M.BADGE_IDS.map((id) => h("div", { class: "mr-rule" }, h("span", { class: "ic", text: M.BADGES[id].icon }),
        h("div", null, h("b", { text: M.BADGES[id].name }), h("span", { text: M.BADGES[id].desc })))),
      h("p", { class: "muted small", style: "white-space:pre-wrap;margin-top:14px", text:
        "🏅 Basamak puanı = (taban puan + kalan saniye × 20 + Pişmanlık bonusu) × rozet çarpanı.\n" +
        "🏛️ 5. ve 10. basamak güvenli barajdır: elenirsen puanın son geçtiğin baraja düşer. Cevaplamadan önce ← Çekil ile puanını alıp çekilebilirsin.\n" +
        "⏸ Çıkarsan oyun kaydedilir; kaldığın basamaktan devam edersin.\n" +
        "📊 Oyun cevapları istatistiklerine ve Yanlışlarım listesine karışmaz; ☆ ile kaydettiğin sorular Kaydettiklerim'e gider." +
        (document.documentElement.classList.contains("wide") ? "\n⌨️ 1–5 / A–E şık • R / J Uzlaşma • S sesli oku • K kaydet • Esc / Q çekil • Enter / Boşluk sonraki basamak" : "") }));
    body.replaceChildren(...kids);
    animate(body, "enter");
  };

  // Esc: soru ekranında çekilme onayı; diğer durumlarda genel geri davranışı (oyun kaydedilerek çıkılır).
  const onKey = (e) => {
    if (e.key !== "Escape" || !g || g.phase !== "question" || g.locked || document.querySelector(".overlay")) return;
    if (e.target.closest?.("input, textarea, select")) return;
    e.preventDefault();
    e.stopPropagation();
    askWithdraw();
  };
  document.addEventListener("keydown", onKey, true);
  // iPhone arka plandaki web uygulamasını bellekten atabilir: arka plana geçerken süre durur ve tırmanış kaydedilir.
  const onHide = () => { syncClock(); if (document.visibilityState === "hidden") saveIfPlaying(); };
  document.addEventListener("visibilitychange", onHide);

  const el = h("div", { class: "screen mr-screen" },
    h("div", { class: "topbar mr-top" }, withdrawBtn, pauseBtn, h("div", { class: "grow mr-center" }, stepBtn), speech.button),
    h("div", { class: "mr-layout" }, body, tower));
  paintTower();
  Promise.all([loadBank(), loadExams().catch(() => [])]).then(([b, ex]) => {
    if (!document.body.contains(el)) return;
    items = [
      ...b.questions.map((q) => ({ id: String(q.id), q, section: b.sections[q.section] || "", exam: false })),
      ...(ex || []).flatMap((e) => e.questions.map((q) => ({ id: String(q.id), q, section: e.title, exam: true }))),
    ];
    byId = new Map(items.map((x) => [x.id, x]));
    const saved = M.checkSavedRun(S.masterRouteSavedRun());
    if (resume && saved) resumeRun(saved); else intro();
  }).catch((e) => body.replaceChildren(h("p", { class: "muted", text: "Sorular yüklenemedi. " + (e.message || "") })));

  return {
    el,
    // Geri hareketi ya da menüden başka bölüm: tırmanış kaydedilerek çıkılır (kaldığı basamaktan sürer).
    guard: () => { saveIfPlaying(); return false; },
    leave: () => { saveIfPlaying(); return false; },
    cleanup: () => {
      saveIfPlaying();
      stop();
      // Ekran kapandı: açık pencerenin (çekilme onayı, merdiven) sonradan çözülen devamı sayacı yeniden başlatmasın.
      g = null;
      speech.stop();
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("visibilitychange", onHide);
      dialogListeners.delete(syncClock);
    },
  };
}

// ================================================================ sahip paneli
// Logoya 1–2 saniye basılı tutunca şifreyle açılır. 14.12.2026'dan beri sunucu istemez (Android'deki gibi): config.js'teki
// kilitli blok (web/build.py owner_block) sahip şifresiyle bu cihazda, bellekte açılır ve onay kodu burada imzalanır.
// Blok yoksa (eski derleme) kod sunucuda (functions/api/owner.js) imzalanır. Android Sahip Paneli'nin ürettiği kodlarla
// aynı biçimdedir (ikisi de her iki uygulamada geçerlidir; imza her üretimde farklı olduğundan kod metni aynı çıkmaz).
// Verilen kodların kaydı yalnızca bu cihazda tutulur.

// Oturum yalnızca şifre DOĞRULANINCA açılır (ownerOpen); panel kapanınca, menüden başka bölüme geçilince ve 30 dakika işlem
// yapılmayınca şifre ve açılmış anahtarlar bellekten silinir (lockOwner), panel yeniden şifre ister. Android ile aynı.
let ownerOpen = false;
// Yalnızca sunucuda imzalanan eski kurulumda gerekir; blok varsa şifrenin kendisi bellekte tutulmaz.
let ownerPassword = null;
let ownerLastUse = 0;
const OWNER_IDLE_MS = 30 * 60 * 1000;
const OWNER_BLOCK = (window.VR_CONFIG && window.VR_CONFIG.owner) || null;
// Açılmış blok: { sign: PKCS#8 base64, seed: hex }. Yalnızca bellekte; hiçbir yere yazılmaz.
let ownerKeys = null;

function lockOwner() {
  ownerOpen = false;
  ownerPassword = null;
  ownerKeys = null;
}
/** Doğrulanmış ve süresi dolmamış sahip oturumu var mı? Süresi dolmuş oturum burada kapatılır. */
function ownerActive() {
  if (ownerOpen && Date.now() - ownerLastUse > OWNER_IDLE_MS) lockOwner();
  return ownerOpen;
}

/**
 * Şifreyi denetler; hiçbir oturum açmaz. { ok, keys } döner. Oturumu, pencere hâlâ açıksa openOwner açar: denetim sürerken
 * vazgeçilirse sonuç atılır ve panel şifresiz açılamaz.
 */
async function ownerCheck(password) {
  if (!OWNER_BLOCK) return ownerServer({ password, action: "check" });
  let keys;
  try {
    keys = password ? await A.openOwnerBlock(OWNER_BLOCK, password) : null;
  } catch {
    return { ok: false, error: "LOCAL" }; // tarayıcıda Web Crypto yok / blok bozuk
  }
  return keys ? { ok: true, keys } : { ok: false, error: "BAD_PASSWORD" };
}

async function ownerLocal(payload) {
  if (!ownerKeys) return { ok: false, error: "EXPIRED" };
  const surname = A.normalizeSurname(payload.surname);
  if (surname.length < 2) return { ok: false, error: "BAD_SURNAME" };
  const phone = A.normalizePhone(payload.phone);
  if (!phone) return { ok: false, error: "BAD_PHONE" };
  const device = A.normalizeCode(payload.device);
  if (device.length !== 8) return { ok: false, error: "BAD_DEVICE" };
  let code;
  try {
    code = await A.makeCode(ownerKeys.sign, ownerKeys.seed, surname, phone, device);
  } catch {
    return { ok: false, error: "LOCAL" };
  }
  return { ok: true, code, surname, phone, device: A.formatCode(device, 4) };
}

/** Onay kodu isteği; oturum her istekte denetlenir (açık bırakılmış panel 30 dakika sonra kod üretemez). */
async function ownerCall(payload) {
  if (!ownerActive()) return { ok: false, error: "EXPIRED" };
  ownerLastUse = Date.now();
  return OWNER_BLOCK ? ownerLocal(payload) : ownerServer({ password: ownerPassword, ...payload });
}

async function ownerServer(payload) {
  const res = await P.apiFetch("api/owner", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  // GitHub Pages gibi yalnızca dosya sunan adreslerde /api/owner yoktur (404 / 405 / 501): "şifre yanlış" denmez.
  if (res.status === 404 || res.status === 405 || res.status === 501) return { ok: false, error: "NO_SERVER" };
  return res.json().catch(() => ({ ok: false }));
}

async function openOwner() {
  if (document.querySelector(".overlay")) return; // şifre penceresi zaten açık
  if (ownerActive()) return go(ownerScreen);
  const input = h("input", { type: "password", placeholder: "Şifre", autocomplete: "current-password" });
  const err = h("div", { class: "error hidden", text: "Şifre yanlış." });
  const ok = await dialog({
    title: "Sahip şifresi", dismiss: false,
    body: h("div", null, h("label", { class: "field" }, input), err),
    buttons: [{ label: "Vazgeç", value: false, cls: "secondary" }],
    onOpen: (close, box) => {
      const btn = h("button", { class: "btn" }, "Aç");
      box.querySelector(".buttons").append(btn);
      const submit = async () => {
        btn.disabled = true;
        btn.textContent = "Kontrol ediliyor…";
        const password = input.value;
        let r;
        try {
          r = await ownerCheck(password);
        } catch {
          r = { ok: false, error: "NETWORK" };
        }
        // Denetim sürerken "Vazgeç" denmiş ya da pencere kapanmış: sonuç atılır, oturum açılmaz.
        if (!box.isConnected) return;
        btn.disabled = false;
        btn.textContent = "Aç";
        if (r.ok) {
          ownerKeys = r.keys || null;
          ownerPassword = OWNER_BLOCK ? null : password;
          ownerLastUse = Date.now();
          ownerOpen = true;
          return close(true);
        }
        err.textContent = r.error === "NETWORK" ? "İnternet bağlantısı gerekiyor."
          : r.error === "NO_SERVER" ? "Bu adreste Sahip Paneli çalışmaz. Onay kodunu Android uygulamasındaki Sahip Paneli'nden verin."
          : r.error === "LOCAL" ? "Sahip Paneli bu tarayıcıda açılamadı. Güncel bir tarayıcı ya da Android Sahip Paneli'ni kullanın."
          : r.error === "SERVER_CONFIG" ? "Sunucu anahtarları güncel değil: python web/build.py secrets ve ardından deploy gerekir."
          : r.error === "TOO_MANY" ? `Çok fazla hatalı deneme. ${Math.ceil((r.retryAfter || 900) / 60)} dakika sonra yeniden deneyin.` : "Şifre yanlış.";
        err.classList.remove("hidden");
        animate(input, "shake");
      };
      btn.onclick = submit;
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
      setTimeout(() => input.focus(), 100);
    },
  });
  if (ok) go(ownerScreen);
}

function ownerScreen() {
  // Oturum kapalıysa (ör. ekran geçmişten yeniden açılırsa) kayıtlar gösterilmez.
  if (!ownerActive()) {
    const locked = h("div", { class: "screen" }, h("p", { class: "muted", text: "Sahip oturumu kapandı." }));
    setTimeout(() => { if (locked.isConnected) forceBack(); }, 50);
    return { el: locked };
  }
  const paste = h("textarea", { rows: "3", placeholder: "Gelen WhatsApp talebini buraya yapıştırın" });
  const surname = h("input", { autocapitalize: "characters", placeholder: "Soyad" });
  const phone = h("input", { type: "tel", inputmode: "numeric", placeholder: "5XX XXX XX XX" });
  const device = h("input", { autocapitalize: "characters", placeholder: "XXXX-XXXX", spellcheck: "false" });
  const error = h("div", { class: "error hidden" });
  const resultFor = h("div", { class: "muted small center" });
  const resultCode = h("div", { class: "code-long" });
  const genBtn = h("button", { class: "btn" }, "Onay Kodu Üret");
  const historyHead = h("h3", { class: "sec" });
  const historyList = h("div", { class: "card list" });
  let last = null;
  // Müşteriye gönderilen yanıt: tam üç satır (sürüm satırı, kod, yapıştırma açıklaması). Android ile aynı metin.
  const replyText = (item) => `VERGİ ROTASI ${A.REQUEST_MARKER} onay kodunuz:\n${item.code}\n` +
    "Kod uzundur; elle yazmayın. Bu mesajı kopyalayıp uygulamadaki \"Onay kodu\" alanına yapıştırın.";
  /** İmzalı (128 karakterlik) güncel kod mu? Geçmişte eski kuşakların 10 karakterlik kodları da durur. */
  const isCurrentCode = (c) => A.normalizeCode(c).length === A.CODE_CHARS;
  const shortCode = (c) => (String(c).length > 20 ? String(c).slice(0, 8) + "…" : String(c));

  const fill = (text) => {
    const r = A.parseRequest(text);
    if (!r.surname && !r.phone && !r.device) return false;
    // Eski sürümlerin (3.x, 4.0, 5.x–6.1) talebinde "6.2" – "6.8" ibaresi yoktur; bu panelin kodu orada çalışmaz.
    if (/talebi/i.test(text) && !A.isCurrentRequest(text)) {
      dialog({ title: "Bu talep eski sürümden", body: "Talep metninde \"6.2\", \"6.3\", \"6.4\", \"6.5\", \"6.6\", \"6.7\" ya da \"6.8\" yok; eski bir sürümden (5.x ya da daha eski VERGİ ROTASI) gönderildi. Bu panelin ürettiği kod yalnızca VERGİ ROTASI 6.2 ve sonrasında çalışır. VERGİ ROTASI 6 ayrı bir uygulamadır; 5.x ondan güncellenmez. Kullanıcı 5.x'i kullanmayı sürdürecekse kodunu 5.x Sahip Paneli'nden verin (5.x kurulu bir cihaz ya da 5.x sitesi); VERGİ ROTASI 6'yı kullanacaksa onu kurup talebi oradan göndermesini isteyin." });
    }
    if (r.surname) surname.value = r.surname;
    if (r.phone) phone.value = r.phone;
    if (r.device) device.value = r.device;
    error.classList.add("hidden");
    return true;
  };
  paste.addEventListener("input", () => fill(paste.value));
  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      paste.value = text;
      if (!fill(text)) toast("Panoda talep metni bulunamadı. Mesajı kopyalayıp tekrar deneyin.");
    } catch {
      toast("Pano okunamadı; mesajı kutuya basılı tutup Yapıştır'ı seçin.");
      paste.focus();
    }
  };

  const showError = (msg, field) => {
    error.textContent = msg;
    error.classList.remove("hidden");
    animate(field, "shake");
  };

  const resultCard = h("div", { class: "card step hidden" }, resultFor, resultCode,
    h("div", { style: "display:flex;gap:10px" },
      h("button", { class: "btn secondary grow", onclick: async () => { if (await copyText(replyText(last))) toast("Mesaj kopyalandı"); } }, "Mesajı Kopyala"),
      h("button", { class: "btn green grow", onclick: () => {
        P.openExternal(`https://wa.me/90${last.phone}?text=${encodeURIComponent(replyText(last))}`);
      } }, "WhatsApp ile Gönder")),
    h("p", { class: "center" }, h("button", { class: "link", onclick: async () => { if (await copyText(last.code)) toast("Onay kodu kopyalandı"); } }, "Yalnızca kodu kopyala")));

  const showResult = (item) => {
    last = item;
    resultFor.textContent = `${item.surname} • ${item.phone} için onay kodu`;
    resultCode.textContent = item.code;
    resultCard.classList.remove("hidden");
    animate(resultCard, "pop");
  };

  const renderHistory = () => {
    historyHead.textContent = `Verilen onay kodları (${S.issuedCount()})`;
    const items = S.issuedRecent(100);
    historyList.replaceChildren(...(items.length ? items.map((it) => h("button", { class: "row", onclick: () => {
      surname.value = it.surname;
      phone.value = it.phone;
      device.value = it.device;
      // Eski kuşak (10 karakterlik) kod 6.x'te çalışmaz: gösterilip gönderilmez, alanlar dolar ve yeniden üretilir.
      if (isCurrentCode(it.code)) showResult(it);
      else { last = null; resultCard.classList.add("hidden"); toast("Bu kayıt eski sürümün kodu; VERGİ ROTASI 6 için \"Onay Kodu Üret\" ile yenisini üretin."); }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } }, h("div", { class: "grow" }, h("div", { text: `${it.surname} • ${it.phone}` }),
      h("div", { class: "muted small", text: `Cihaz ${it.device} • ${isCurrentCode(it.code) ? "Kod " + shortCode(it.code) : "eski sürüm kodu"} • ${formatDate(it.ts)}` })))) :
      [h("div", { class: "row muted", text: "Henüz onay kodu üretilmedi." })]));
  };

  const generate = async (force) => {
    const s = A.normalizeSurname(surname.value);
    if (s.length < 2) return showError("Lütfen soyadı yazın.", surname);
    const p = A.normalizePhone(phone.value);
    if (!p) return showError("Telefon numarasını başında 0 olmadan 10 hane olarak yazın (5XX XXX XX XX).", phone);
    const dRaw = A.normalizeCode(device.value);
    if (dRaw.length !== 8) return showError("Cihaz kodu 8 karakter olmalı (ör. K7QM-2XRA).", device);
    const d = A.formatCode(dRaw, 4);
    error.classList.add("hidden");
    surname.value = s;
    phone.value = p;
    device.value = d;

    // 1 kişi = 1 telefon: bu kişiye başka bir cihaz için kod verildiyse uyar.
    const others = S.issuedFor(s, p).filter((i) => i.device !== d);
    if (others.length && !force) {
      const yes = await confirmDialog("Bu kişiye daha önce kod verildi",
        `${s} • ${p} için şu cihaz(lar)a daha önce onay kodu verildi:\n\n${others.map((o) => `• ${o.device}  (${formatDate(o.ts)})`).join("\n")}\n\nYeni bir telefon için de kod üretilsin mi? (Kural: 1 kişi = 1 telefon)`,
        "Yine de üret");
      if (yes) generate(true);
      return;
    }
    genBtn.disabled = true;
    let r;
    try {
      r = await ownerCall({ action: "code", surname: s, phone: p, device: d });
    } catch {
      r = { ok: false, error: "NETWORK" };
    } finally {
      genBtn.disabled = false;
    }
    if (!r.ok) {
      if (r.error === "BAD_PASSWORD" || r.error === "EXPIRED") return expire();
      return showError(r.error === "NETWORK" ? "Kod üretmek için internet bağlantısı gerekiyor."
        : r.error === "TOO_MANY" ? `Çok fazla hatalı deneme: sunucu bu adresi geçici olarak engelledi. ${Math.ceil((r.retryAfter || 900) / 60)} dakika sonra yeniden deneyin.`
        : r.error === "SERVER_CONFIG" ? "Sunucu anahtarları güncel değil: python web/build.py secrets ve ardından deploy gerekir."
        : r.error === "BAD_SURNAME" || r.error === "BAD_PHONE" || r.error === "BAD_DEVICE" ? "Soyad, telefon ya da cihaz kodu geçersiz; alanları denetleyin."
        : "Kod üretilemedi.", genBtn);
    }
    S.recordIssued(s, p, d, r.code);
    showResult({ surname: s, phone: p, device: d, code: r.code });
    renderHistory();
  };
  genBtn.onclick = () => generate(false);
  renderHistory();

  const expire = () => {
    lockOwner();
    if (!el.isConnected) return;
    toast("Oturum sona erdi, yeniden giriş yapın.");
    forceBack();
  };
  // Açık bırakılan panel 30 dakika işlem yapılmayınca kendiliğinden kapanır. Arka planda sayaçlar yavaşladığı (telefon
  // uyuduğu) için dönüşte de hemen bakılır.
  const checkIdle = () => { if (!ownerActive()) expire(); };
  const idleTimer = setInterval(checkIdle, 15000);
  document.addEventListener("visibilitychange", checkIdle);

  const el = h("div", { class: "screen" },
    h("div", { class: "topbar" }, h("button", { class: "icon-btn", "aria-label": "Kapat", onclick: back }, "‹"),
      h("h1", null, "Sahip Paneli", h("div", { class: "muted small", style: "font-weight:400", text: "Onay kodu üretin – yalnızca sizin yetkinizde" }))),
    h("div", { class: "card step" },
      h("label", { class: "field" }, h("span", { text: "Gelen talep" }), paste),
      h("button", { class: "btn secondary", onclick: pasteFromClipboard }, "Gelen talebi yapıştır"),
      h("label", { class: "field" }, h("span", { text: "Soyad" }), surname),
      h("label", { class: "field" }, h("span", { text: "Telefon (başında 0 olmadan)" }), phone),
      h("label", { class: "field" }, h("span", { text: "Cihaz kodu" }), device),
      error, genBtn),
    resultCard, historyHead, historyList);
  return {
    el,
    cleanup: () => {
      clearInterval(idleTimer);
      document.removeEventListener("visibilitychange", checkIdle);
      lockOwner();
    },
  };
}

// ================================================================

/** Açılış ekranı (Splash.jpeg): 1,4 sn gösterilir, dokununca hemen kalkar; aynı oturumda yeniden yüklemede gösterilmez. */
function hideSplash() {
  const sp = document.getElementById("splash");
  if (!sp) return;
  let shown = false;
  try { shown = sessionStorage.getItem("splashShown") === "1"; sessionStorage.setItem("splashShown", "1"); } catch {}
  const hide = () => { sp.classList.add("out"); setTimeout(() => sp.remove(), 300); };
  if (shown) return void sp.remove();
  sp.addEventListener("click", hide, { once: true });
  setTimeout(hide, 1400);
}

hideSplash();
boot();
