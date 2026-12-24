// Tarayıcı (PWA) ile Windows masaüstü uygulaması (windows/, Tauri) arasındaki farklar. Windows'ta arayüz
// aynı dosyalardan açılır; yalnızca sunucu isteği, dış bağlantılar ve dosya kaydetme Tauri eklentileriyle yapılır.

const T = window.__TAURI__;

/** Windows masaüstü uygulamasında mı çalışıyoruz? */
export const isDesktop = !!T;

// Masaüstünde sayfa yerel dosyalardan açılır. Etkinleştirme ve Sahip Paneli sunucu istemez (6.6: Windows'taki http
// eklentisi ve apiBase kaldırıldı). apiFetch yalnızca config.js'te Sahip Paneli bloğu olmayan eski bir web derlemesinde
// kullanılır; masaüstünde ağ isteği yapılmaz.
export function apiFetch(path, init) {
  if (isDesktop) return Promise.reject(new Error("Windows uygulaması sunucuya bağlanmaz."));
  return fetch(path, init);
}

/** WhatsApp, GİB gibi dış adresleri açar; masaüstünde varsayılan tarayıcıda (uygulama penceresi yerinde kalır). */
export function openExternal(url) {
  if (isDesktop) T.opener.openUrl(url).catch(() => {});
  else location.href = url;
}

/**
 * Metin dosyası kaydeder. Masaüstünde "Farklı kaydet" penceresi açılır; kaydedilen yolu ya da vazgeçilirse null
 * döndürür. Tarayıcıda dosya indirilir ve "" döner.
 */
export async function saveTextFile(name, text, mime = "application/json") {
  if (isDesktop) {
    const path = await T.dialog.save({ defaultPath: name, filters: [{ name: "Yedek dosyası", extensions: ["json"] }] });
    if (!path) return null;
    await T.fs.writeTextFile(path, text);
    return path;
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return "";
}

/** Tam ekran aç / kapat (Windows uygulamasında pencere, tarayıcıda sayfa). Yeni durumu döndürür. */
export async function toggleFullscreen() {
  if (isDesktop) {
    const w = T.window.getCurrentWindow();
    const on = !(await w.isFullscreen());
    await w.setFullscreen(on);
    return on;
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return false;
  }
  if (!document.documentElement.requestFullscreen) throw new Error("Bu tarayıcı tam ekranı desteklemiyor.");
  await document.documentElement.requestFullscreen();
  return true;
}

// ---------------------------------------------------------------- otomatik yerel yedek (yalnızca Windows)
// İlerleme değiştikçe (5 dakikada bir denetlenir ve pencere kapanırken) Belgeler\VERGİ ROTASI 6 Yedekleri
// klasörüne günlük bir dosya yazılır; son 14 gün saklanır. Biçim elle alınan yedekle aynıdır.

export const AUTO_BACKUP_DIR = "VERGİ ROTASI 6 Yedekleri";
const AUTO_BACKUP_KEEP = 14;
const AUTO_BACKUP_NAME = /^otomatik-yedek-\d{4}-\d{2}-\d{2}\.json$/;

/** Otomatik yedek klasörünün tam yolu (ör. C:\Users\…\Documents\VERGİ ROTASI 6 Yedekleri). */
export async function autoBackupPath() {
  return T.path.join(await T.path.documentDir(), AUTO_BACKUP_DIR);
}

export function openAutoBackupFolder() {
  return autoBackupPath().then((dir) => T.opener.openPath(dir));
}

const fsOpt = () => ({ baseDir: T.fs.BaseDirectory.Document });

/**
 * Belgeler\VERGİ ROTASI 6 Yedekleri klasöründeki name dosyasını güvenle yazar: önce geçici dosyaya yazılır, geri okunup
 * denetlenir, sonra eski dosyanın yerine taşınır. Yazım yarıda kesilirse önceki sağlam yedek bozulmaz.
 */
async function writeBackupFile(name, text) {
  const opt = fsOpt();
  // Her yazımın kendi geçici dosyası olur: aynı anda iki yazım (ör. pencere kapanışı + 5 dakikalık denetim) birbirinin
  // geçici dosyasını bozmasın (6.6).
  const tmp = `${AUTO_BACKUP_DIR}/${name}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.tmp`;
  await T.fs.mkdir(AUTO_BACKUP_DIR, { ...opt, recursive: true });
  try {
    await T.fs.writeTextFile(tmp, text, opt);
    if ((await T.fs.readTextFile(tmp, opt)) !== text) throw new Error("Yedek dosyası doğrulanamadı.");
    await T.fs.rename(tmp, `${AUTO_BACKUP_DIR}/${name}`, { oldPathBaseDir: opt.baseDir, newPathBaseDir: opt.baseDir });
  } catch (e) {
    await T.fs.remove(tmp, opt).catch(() => {});
    throw e;
  }
}

async function prune(pattern, keep) {
  const opt = fsOpt();
  const old = (await T.fs.readDir(AUTO_BACKUP_DIR, opt)).map((f) => f.name).filter((n) => pattern.test(n)).sort();
  for (const n of old.slice(0, -keep)) await T.fs.remove(`${AUTO_BACKUP_DIR}/${n}`, opt);
}

const stamp = (d, time) => {
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` + (time ? `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` : "");
};

// Son otomatik yedeğin durumu Ayarlar'da gösterilir: { ok: zaman | 0, error: ileti | "" }.
const autoStatus = { ok: 0, error: "" };
export function autoBackupStatus() { return { ...autoStatus }; }
let runAutoBackup = null;
/** Otomatik yedeği hemen dener (Ayarlar'daki "tekrar dene"); başarılıysa true. */
export async function retryAutoBackup() {
  if (runAutoBackup) await runAutoBackup(true);
  return !autoStatus.error;
}

/** snapshot() → yedek nesnesi. Yalnızca içerik değiştiyse yazılır. */
export function startAutoBackup(snapshot) {
  if (!isDesktop) return;
  let lastKey = null;
  // Yeniden giriş kilidi: bir yedek yazılırken gelen çağrı aynı anda ikinci yazımı başlatmaz; süren yazımın bitmesini
  // bekler, sonra durumu bir kez daha denetler. Süren yazım başladıktan sonra verilen cevaplar (ör. pencere kapanırken)
  // böylece dışarıda kalmaz; içerik değişmediyse run() dosyaya yazmaz ("zorla": Ayarlar → Tekrar dene).
  let inFlight = null;
  const run = async (force) => {
    try {
      const o = snapshot();
      const key = JSON.stringify({ ...o, created: 0 });
      if (key === lastKey && !force) return;
      await writeBackupFile(`otomatik-yedek-${stamp(new Date())}.json`, JSON.stringify(o, null, 1));
      lastKey = key;
      autoStatus.ok = Date.now();
      autoStatus.error = "";
      await prune(AUTO_BACKUP_NAME, AUTO_BACKUP_KEEP);
    } catch (e) {
      console.warn("Otomatik yedek alınamadı:", e);
      autoStatus.error = String(e?.message || e || "bilinmeyen hata");
    }
  };
  runAutoBackup = async (force) => {
    while (inFlight) await inFlight;
    inFlight = run(force);
    try { await inFlight; } finally { inFlight = null; }
  };
  runAutoBackup();
  setInterval(runAutoBackup, 5 * 60 * 1000);
  // Kapatırken son durum da yazılsın; Tauri pencereyi işleyici bitince kapatır.
  T.window.getCurrentWindow().onCloseRequested(() => runAutoBackup());
}

/**
 * Yedek geri yüklenmeden önceki durumu yedekler klasörüne ayrı bir dosyaya yazar (son 5 saklanır); masaüstü
 * dışında hiçbir şey yapmaz. Yazılamazsa hata fırlatır.
 */
export async function savePreRestoreBackup(o) {
  if (!isDesktop) return null;
  const name = `geri-yukleme-oncesi-${stamp(new Date(), true)}.json`;
  await writeBackupFile(name, JSON.stringify(o, null, 1));
  await prune(/^geri-yukleme-oncesi-[\d-]+\.json$/, 5).catch(() => {});
  return name;
}

if (isDesktop) {
  document.documentElement.classList.add("desktop");
  // Yeni sekmede açılacak bağlantılar varsayılan tarayıcıya gider.
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a || !/^https?:/i.test(a.href) || (a.target !== "_blank" && new URL(a.href).origin === location.origin)) return;
    e.preventDefault();
    openExternal(a.href);
  }, true);
  // WebView2'nin sağ tık menüsü (Yazdır, Farklı kaydet…) ve yazdırma/kaydetme kısayolları kapatılır;
  // yazı kutularında kopyala/yapıştır menüsü kalır.
  document.addEventListener("contextmenu", (e) => {
    if (!e.target.closest?.("input, textarea")) e.preventDefault();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && ["p", "s", "u"].includes(e.key.toLowerCase())) e.preventDefault();
  });
}
