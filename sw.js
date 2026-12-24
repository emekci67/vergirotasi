// VERGİ ROTASI 6 – servis çalışanı: uygulama dosyalarını ve şifreli paketleri önbelleğe alır, böylece
// ilk açılıştan sonra internetsiz çalışır. Sürüm ve dosya listesi build.py tarafından doldurulur.
//
// 6.3: VERGİ ROTASI 6 kendi adresinde yaşayan bağımsız bir uygulamadır; bu sitede 5.x sürümü yoktur (5.x kendi eski
// adresinde kalır, bkz. web/legacy5/OKUBENI.md). Burada yalnızca 6.x dosyaları önbelleğe alınır.
//
// Kurulum (11.12.2026): eskiden 114 dosyanın (18 MB) hepsi aynı anda istenirdi; biri üç denemede inmezse bütün kurulum
// düşer ve sonraki deneme her şeyi baştan indirirdi. Şimdi:
//   - önce uygulama kabuğu (sayfa, betikler, stiller, yazı tipleri), sonra paketler indirilir;
//   - aynı anda en fazla birkaç dosya istenir (zayıf bağlantıda istekler birbirini boğmaz);
//   - inen her dosya hemen bu sürümün önbelleğine yazılır: kurulum yarıda kalırsa sonraki deneme KALDIĞI YERDEN sürer;
//   - ilerleme ve sonuç açık sayfalara bildirilir (Ayarlar → Çevrimdışı kullanım).
// Kurulum yine ancak bütün dosyalar inince tamamlanır: etkin sürüm her zaman eksiksizdir.
const VERSION = "2026.12.24-092911";
const ASSETS = ["./", "config.js", "manifest.webmanifest", "css/app.css", "css/tasarim.css", "data/denemeler.sdp", "data/sbkitap.sbp", "data/okuma/bilginotu.622ed525bd4f.sbr", "data/okuma/dogrubilinen.a974fee4942a.sbr", "data/okuma/hizlitekrar.882a26b1bcfb.sbr", "data/okuma/konuanlatimi.606824271a91.sbr", "data/okuma/ozelge-01.194f140df58a.sbr", "data/okuma/ozelge-02.37b125b6f69f.sbr", "data/okuma/ozelge-03.6f8e6178d7e9.sbr", "data/okuma/ozelge-04.7674f87b46fa.sbr", "data/okuma/ozelge-05.be31a597f2e6.sbr", "data/okuma/ozelge-06.0f1df115252a.sbr", "data/okuma/ozelge-07.e6f819c46a59.sbr", "data/okuma/ozelge-08.996cf77b2e7c.sbr", "data/okuma/ozelge-09.ad05b451fb41.sbr", "data/okuma/ozelge-10.fae1d79c46d2.sbr", "data/okuma/ozelge-11.2514be68e24a.sbr", "data/okuma/ozelge-12.8fa8fec2e11b.sbr", "data/okuma/ozelge-13.e14276b1dd5f.sbr", "data/okuma/ozelge-14.4dbbd814a8f6.sbr", "data/okuma/ozelge-15.0ba6ba7a6953.sbr", "data/okuma/ozelge-16.5278d2723857.sbr", "data/okuma/ozelge-17.431798190dbe.sbr", "data/okuma/ozelge-18.b32367a36291.sbr", "data/okuma/ozelgeler.47dbcd134d38.sbr", "data/okuma/parametre.ee3e4cec9977.sbr", "data/okuma/rehber-01.c9b54972896c.sbr", "data/okuma/rehber-02.f1b5a3b6ffde.sbr", "data/okuma/rehber-03.bac0c46b1f69.sbr", "data/okuma/rehber-04.44f8fbd7bee6.sbr", "data/okuma/rehber-05.48d3044f0610.sbr", "data/okuma/rehber-06.77df8fcf67d6.sbr", "data/okuma/rehber-07.dd7416a5396a.sbr", "data/okuma/rehber-08.7441b726f8c8.sbr", "data/okuma/rehber-09.bfcca9add590.sbr", "data/okuma/rehberler.0a3792208ab8.sbr", "data/okuma/sinavrehberi.e241379a02fa.sbr", "data/okuma/sinavtuzaklari.303e766f6ecd.sbr", "data/okuma/teblig-01.7ad182cff037.sbr", "data/okuma/teblig-02.b3c7e33a62eb.sbr", "data/okuma/teblig-03.72dbf45a16a0.sbr", "data/okuma/teblig-04.76cd406690dc.sbr", "data/okuma/teblig-05.ef0c1638cef0.sbr", "data/okuma/teblig-06.f03709a7c169.sbr", "data/okuma/teblig-07.f43072196492.sbr", "data/okuma/teblig-08.cbefb6b88cdc.sbr", "data/okuma/teblig-09.eec6f21d1b35.sbr", "data/okuma/teblig-10.040cfcb5764b.sbr", "data/okuma/teblig-11.0450959fb53d.sbr", "data/okuma/teblig-12.e0e43137cb54.sbr", "data/okuma/tebligler.b2cd8f299b00.sbr", "data/okuma/tuzaklar.912a7d578049.sbr", "fonts/Nunito-Bold.ttf", "fonts/Nunito-ExtraBold.ttf", "fonts/Nunito-Regular.ttf", "fonts/Nunito-SemiBold.ttf", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "img/splash.jpg", "img/simge/LISANS.txt", "img/simge/abacus.png", "img/simge/balance_scale.png", "img/simge/bank.png", "img/simge/bar_chart.png", "img/simge/bookmark.png", "img/simge/books.png", "img/simge/briefcase.png", "img/simge/bullseye.png", "img/simge/card_index_dividers.png", "img/simge/chart_increasing.png", "img/simge/gear.png", "img/simge/graduation_cap.png", "img/simge/high_voltage.png", "img/simge/joker.png", "img/simge/light_bulb.png", "img/simge/locked_with_key.png", "img/simge/magnifying_glass_tilted_left.png", "img/simge/memo.png", "img/simge/newspaper.png", "img/simge/open_book.png", "img/simge/party_popper.png", "img/simge/puzzle_piece.png", "img/simge/seedling.png", "img/simge/speaker_high_volume.png", "img/simge/stopwatch.png", "img/simge/trophy.png", "img/simge/umbrella.png", "img/tiles/bank.png", "img/tiles/bookmark.png", "img/tiles/custom.png", "img/tiles/exam.png", "img/tiles/examguide.png", "img/tiles/examtraps.png", "img/tiles/game.png", "img/tiles/infonote.png", "img/tiles/lesson.png", "img/tiles/myths.png", "img/tiles/ozelge.png", "img/tiles/params.png", "img/tiles/rehber.png", "img/tiles/review.png", "img/tiles/single.png", "img/tiles/stats.png", "img/tiles/teblig.png", "img/tiles/test.png", "img/tiles/traps.png", "img/tiles/wrong.png", "js/activation-core.js", "js/app.js", "js/inflate.js", "js/master-route.js", "js/ozelge-arama.js", "js/pkg.js", "js/platform.js", "js/store.js"];
const CACHE = "vr-" + VERSION;

// İçerik özetli adlı paketler (ör. data/okuma/ozelge-03.1a2b3c4d5e6f.sbr) hiç değişmez: önceki sürümün
// önbelleğinde varsa yeniden indirilmez. Böylece güncellemede yalnızca değişen dosyalar indirilir.
const IMMUTABLE = /\.[0-9a-f]{12}\.sbr$/;
// Aynı anda istenen dosya sayısı: küçük kabuk dosyaları için daha çok, büyük paketler için daha az.
const SHELL_PARALLEL = 6;
const DATA_PARALLEL = 3;
const TRIES = 3;

const isData = (a) => a.startsWith("data/");
// cache.put(a, …) göreli adı bu betiğin adresine göre çözer; önbellekteki anahtarlarla aynı biçim.
const urlOf = (a) => new URL(a, self.location.href).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Açık sayfalara (henüz bu çalışanın denetiminde olmayanlar dahil) bildirim. */
async function notify(message) {
  try {
    for (const client of await self.clients.matchAll({ includeUncontrolled: true, type: "window" })) client.postMessage(message);
  } catch {
    // Bildirim gönderilemese de kurulum sürer.
  }
}

/** Bu sürümün önbelleğinde henüz bulunmayan dosyalar (liste sırasıyla). */
async function missingAssets(cache) {
  const have = new Set((await cache.keys()).map((r) => r.url));
  return ASSETS.filter((a) => !have.has(urlOf(a)));
}

/** Tek dosyayı önbelleğe yazar: değişmeyen paket eski önbellekten kopyalanır, öteki her şey ağdan taze indirilir. */
async function store(cache, a) {
  if (IMMUTABLE.test(a)) {
    const kept = await caches.match(a);
    if (kept) return cache.put(a, kept);
  }
  // Zayıf bağlantıda (özellikle iPhone) tek dosyanın yarıda kesilmesi kurulumu düşürmesin diye her dosya birkaç kez
  // denenir; yine olmazsa kurulum bu seferlik durur, inenler önbellekte kalır ve sonraki deneme kaldığı yerden sürer.
  let err;
  for (let i = 0; i < TRIES; i++) {
    try {
      const res = await fetch(new Request(a, { cache: "reload" }));
      if (res.ok) return await cache.put(a, res);
      err = new Error(a + " indirilemedi (" + res.status + ")");
    } catch (e) {
      err = e;
    }
    if (i + 1 < TRIES) await sleep(1500 * (i + 1));
  }
  throw err;
}

/**
 * Eksik dosyaları indirir. Dönüş: { total, cached } (cached === total ise sürüm eksiksizdir).
 * İlk hatada yeni dosya başlatılmaz; süren indirmeler bitince hata fırlatılır (inenler önbellekte kalır).
 */
async function fill(reason) {
  const cache = await caches.open(CACHE);
  const missing = await missingAssets(cache);
  const total = ASSETS.length;
  let done = total - missing.length;
  let failure = null;
  const report = () => notify({ type: "VR_SW_PROGRESS", version: VERSION, reason, done, total });
  await report();
  const run = async (list, parallel) => {
    let next = 0;
    const worker = async () => {
      while (!failure && next < list.length) {
        const a = list[next++];
        try {
          await store(cache, a);
          done++;
          report();
        } catch (e) {
          failure = failure || e;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(parallel, list.length) }, worker));
  };
  await run(missing.filter((a) => !isData(a)), SHELL_PARALLEL);
  if (!failure) await run(missing.filter(isData), DATA_PARALLEL);
  if (failure) {
    await notify({ type: "VR_SW_FAILED", version: VERSION, reason, done, total });
    throw failure;
  }
  return { total, cached: done };
}

async function status() {
  const cache = await caches.open(CACHE);
  const missing = await missingAssets(cache);
  return { type: "VR_SW_STATUS", version: VERSION, total: ASSETS.length, cached: ASSETS.length - missing.length };
}

self.addEventListener("install", (event) => {
  event.waitUntil(fill("install"));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // Yalnızca bu uygulamanın eski önbellekleri ("vr-…") silinir; aynı adresteki başka önbelleklere dokunulmaz.
    for (const key of await caches.keys()) {
      if (key !== CACHE && key.startsWith("vr-")) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data === "SKIP_WAITING") return void self.skipWaiting();
  if (!data || typeof data !== "object") return;
  const reply = (message) => (event.ports && event.ports[0] ? event.ports[0] : event.source)?.postMessage(message);
  // Ayarlar → Çevrimdışı kullanım: önbellekteki dosya sayısı.
  if (data.type === "VR_SW_STATUS") event.waitUntil(status().then(reply).catch(() => {}));
  // Tarayıcı önbelleğin bir kısmını sildiyse (depolama baskısı) eksik dosyalar yeniden indirilir.
  if (data.type === "VR_SW_REPAIR") event.waitUntil(fill("repair").catch(() => {}).then(status).then(reply).catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/")) return;
  const nav = req.mode === "navigate";
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(nav ? "./" : req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch (e) {
      if (nav) return (await cache.match("./")) || Response.error();
      throw e;
    }
  })());
});
