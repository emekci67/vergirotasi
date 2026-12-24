// Üstadın Vergi Rotası: 15 basamaklı kariyer ve strateji soru oyununun kuralları (ekrandan bağımsız, saf işlevler).
// Android'deki data/MasterRoute.kt ile birebir aynı kurallar: unvanlar, süreler, taban puanlar, rozetler, deste
// algoritması (buildMasterRouteDeck), puan formülü, kayıt biçimi ve WhatsApp paylaşım metni.

/** Unvan hiyerarşisi: Gelir Uzman Yrd. → Gelir Uzmanı → VD Md.Yrd. → VD Müdürü → Grup Müdürü → Vergi Rotası Üstadı. */
export const STEPS = [
  { title: "Gelir Uzman Yrd. (1. Kademe)", rank: "Gelir Uzman Yrd.", tier: 1, seconds: 40, base: 100 },
  { title: "Gelir Uzman Yrd. (2. Kademe)", rank: "Gelir Uzman Yrd.", tier: 1, seconds: 40, base: 200 },
  { title: "Gelir Uzman Yrd. (3. Kademe)", rank: "Gelir Uzman Yrd.", tier: 1, seconds: 40, base: 300 },
  { title: "Gelir Uzmanı (1. Kademe)", rank: "Gelir Uzmanı", tier: 1, seconds: 35, base: 500 },
  { title: "Gelir Uzmanı", rank: "Gelir Uzmanı", tier: 1, seconds: 35, base: 1000, safe: true },
  { title: "VD Md.Yrd. (1. Kademe)", rank: "VD Md.Yrd.", tier: 2, seconds: 30, base: 1500 },
  { title: "VD Md.Yrd. (2. Kademe)", rank: "VD Md.Yrd.", tier: 2, seconds: 30, base: 2200 },
  { title: "VD Md.Yrd. (Kıdemli)", rank: "VD Md.Yrd.", tier: 2, seconds: 30, base: 3000 },
  { title: "VD Müdürü (1. Kademe)", rank: "VD Müdürü", tier: 2, seconds: 30, base: 4500 },
  { title: "VD Müdürü", rank: "VD Müdürü", tier: 2, seconds: 30, base: 7500, safe: true },
  { title: "Grup Müdürü (1. Kademe)", rank: "Grup Müdürü", tier: 3, seconds: 25, base: 10000 },
  { title: "Grup Müdürü (2. Kademe)", rank: "Grup Müdürü", tier: 3, seconds: 25, base: 13500 },
  { title: "Grup Müdürü (3. Kademe)", rank: "Grup Müdürü", tier: 3, seconds: 25, base: 18000 },
  { title: "Grup Müdürü (Kıdemli)", rank: "Grup Müdürü", tier: 3, seconds: 25, base: 25000 },
  { title: "Vergi Rotası Üstadı", rank: "Vergi Rotası Üstadı", tier: 3, seconds: 25, base: 50000, summit: true },
];
export const TIER_NAMES = ["Uzmanlık Kademesi", "Vergi Dairesi Yönetimi", "Grup Müdürlüğü ve Zirve"];

/** Rozet kimlikleri Android'le aynıdır (kayıtlı oyun ve yedek iki platformda da açılır). charges: -1 = süresiz. */
export const BADGES = {
  IHTIRAZI_KAYIT: { icon: "🛡️", name: "İhtirazi Kayıt", charges: 1,
    desc: "Yanlış cevapta ya da süre dolunca elenmezsin: doğru cevap ve açıklama gösterilir, aynı basamakta yedek soruya geçersin. (1 hak)" },
  PISMANLIK_ISLAH: { icon: "🔄", name: "Pişmanlık ve Islah (VUK m.371)", charges: 2,
    desc: "Yanlış şıkta elenmezsin: şık kapanır ve o soruda ikinci bir seçim hakkın olur. Doğru bilirsen +250 puan. (2 hak)" },
  UZLASMA: { icon: "⚖️", name: "Uzlaşma Komisyonu", charges: 2, active: true,
    desc: "Dokununca 2 yanlış şık elenir ve süre durur; o basamağın puanına %20 uzlaşma indirimi uygulanır (×0,8). (2 hak • R / J)" },
  KANUN_UZMANI: { icon: "📘", name: "Temel Kanun Uzmanı", charges: -1,
    desc: "213 sayılı VUK, 193 sayılı GVK ve 3065 sayılı KDV sorularında 1 yanlış şık kendiliğinden elenir, puan ×2. (Süresiz)" },
  MUKERRER_SURE: { icon: "⏳", name: "Mücbir Sebep Süresi", charges: -1,
    desc: "Her basamağın süresine +10 sn eklenir; kalan saniye başına hız bonusu 20 yerine 35 puan olur. (Süresiz)" },
  USTAD_RISKI: { icon: "🔥", name: "Resen Takdir Riski", charges: -1,
    desc: "Her sorunun süresi 8 sn kısalır (en az 12 sn) ama bütün basamak puanları ×2 olur. (Süresiz)" },
};
export const BADGE_IDS = Object.keys(BADGES);
export const MAX_BADGES = 3;
export const ISLAH_BONUS = 250;
/** Kaynak havuzu etiketleri (kayıtta tek harf). */
export const SOURCES = { k: "Kitap", d: "Deneme", y: "Yanlışlarım", i: "Kaydettiklerim" };

const SHORT_TEXT = 280;
const norm = (s) => String(s || "").toLocaleLowerCase("tr-TR")
  .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u");

/** Bölüm 213 sayılı VUK, 193 sayılı GVK ya da 3065 sayılı KDV mi? (Temel Kanun Uzmanı rozeti) */
export function isCoreLaw(sectionName) {
  const n = norm(sectionName);
  return /\b213\b|vergi usul|\b193\b|gelir vergisi|\b3065\b|katma deger/.test(n);
}

/** Başarı oranına göre bölüm düzeyi: "easy" (≥ %70), "medium" (%45–69 ya da hiç çözülmemiş), "hard" (< %45). */
export function sectionLevel(stat) {
  const total = stat ? stat.correct + stat.wrong : 0;
  if (!total) return "medium";
  const rate = stat.correct / total;
  return rate >= 0.7 ? "easy" : rate >= 0.45 ? "medium" : "hard";
}

function shuffled(a, rng) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

/**
 * 15 ana soru + 3 yedek soru (her kademeden birer) seçer; hiçbir soru tekrar etmez.
 * items: [{ id, q, section (bölüm adı ya da deneme adı), exam: boolean }]; stats: Map(bölüm adı → { correct, wrong });
 * answered / wrongs / marks: kimlik kümeleri. Dönen öğeler: { id, src } (src: SOURCES anahtarı).
 */
export function buildMasterRouteDeck({ items, stats, answered, wrongs, marks, rng = Math.random }) {
  const usable = items.filter((x) => x.q.options.length >= 3);
  const bank = usable.filter((x) => !x.exam);
  const exams = usable.filter((x) => x.exam);
  const level = (x) => sectionLevel(stats.get(x.section));
  const easy = bank.filter((x) => level(x) === "easy");
  const medium = bank.filter((x) => level(x) === "medium");
  const hard = bank.filter((x) => level(x) === "hard");
  const unsolved = bank.filter((x) => !answered.has(x.id));
  const sh = (a) => shuffled(a, rng);
  // Uzmanlık kademesinde metni makul uzunluktaki sorular önce gelir.
  const short = (a) => [...sh(a.filter((x) => x.q.text.length <= SHORT_TEXT)), ...sh(a.filter((x) => x.q.text.length > SHORT_TEXT))];
  const src = (x) => (x.exam ? "d" : "k");

  const used = new Set();
  const take = (lists, n, as) => {
    const out = [];
    for (const list of lists) {
      for (const x of list) {
        if (out.length >= n) return out;
        if (used.has(x.id)) continue;
        used.add(x.id);
        out.push({ id: x.id, src: as || src(x) });
      }
    }
    return out;
  };

  const deck = [
    ...take([short(easy), short(unsolved), short(bank)], 3),
    ...take([short(unsolved.filter((x) => level(x) !== "hard")), short(easy), short(medium), short(bank)], 1),
    ...take([short(unsolved), short(medium), short(bank)], 1),
    ...take([sh(medium), sh(unsolved), sh(bank)], 3),
    ...take([sh(exams), sh(medium), sh(bank)], 2),
  ];
  const byId = new Map(usable.map((x) => [x.id, x]));
  const personal = [
    ...take([sh([...wrongs].map((id) => byId.get(id)).filter(Boolean))], 3, "y"),
    ...take([sh([...marks].map((id) => byId.get(id)).filter(Boolean))], 2, "i"),
  ];
  // Zor bölümler ve deneme soruları sırayla karışık gelir; kişisel havuz (Yanlışlarım / Kaydettiklerim) zirveye yakın.
  const hardQ = sh(hard), examQ = sh(exams), mixed = [];
  for (let i = 0; i < Math.max(hardQ.length, examQ.length); i++) {
    if (hardQ[i]) mixed.push(hardQ[i]);
    if (examQ[i]) mixed.push(examQ[i]);
  }
  const fillers = take([mixed, sh(bank), sh(exams)], 5 - personal.length);
  deck.push(...fillers, ...personal);

  const reserves = [
    ...take([short(easy), short(unsolved), sh(bank), sh(exams)], 1),
    ...take([sh(medium), sh(exams), sh(bank)], 1),
    ...take([sh(hard), sh(exams), sh(bank)], 1),
  ];
  return { deck, reserves };
}

/** Rozetler: [{ id, left }] (left: kalan hak, -1 süresiz). */
export const hasBadge = (badges, id) => badges.some((b) => b.id === id && b.left !== 0);
export function useBadge(badges, id) {
  const b = badges.find((x) => x.id === id);
  if (!b || b.left === 0) return false;
  if (b.left > 0) b.left--;
  return true;
}

/** Basamağın süresi (sn): Mücbir Sebep +10, Resen Takdir −8 (en az 12). */
export function stepSeconds(step, badges) {
  let s = STEPS[step].seconds;
  if (hasBadge(badges, "MUKERRER_SURE")) s += 10;
  if (hasBadge(badges, "USTAD_RISKI")) s = Math.max(12, s - 8);
  return s;
}

/** Kalan saniye başına hız bonusu. */
export const speedRate = (badges) => (hasBadge(badges, "MUKERRER_SURE") ? 35 : 20);

/** Sorunun rozet çarpanı: Uzlaşma ×0,8, Temel Kanun Uzmanı ×2 (VUK/GVK/KDV), Resen Takdir ×2. */
export function multiplier(badges, sectionName, exam, uzlasma) {
  let m = 1;
  if (uzlasma) m *= 0.8;
  if (!exam && hasBadge(badges, "KANUN_UZMANI") && isCoreLaw(sectionName)) m *= 2;
  if (hasBadge(badges, "USTAD_RISKI")) m *= 2;
  return m;
}

/** KazanılanPuan = Yuvarla((TabanPuan + KalanSaniye × HızKatsayısı + PişmanlıkBonusu) × RozetÇarpanı) */
export function stepPoints(step, leftSec, rate, islahBonus, mult) {
  return Math.round((STEPS[step].base + leftSec * rate + islahBonus) * mult);
}

/** Barajdan sonra sunulan 3 rozet kartı (sahip olunmayanlardan rastgele). */
export function badgeOffer(badges, rng = Math.random) {
  return shuffled(BADGE_IDS.filter((id) => !badges.some((b) => b.id === id)), rng).slice(0, 3);
}

/** Basamak geçilince unvan değişiyorsa yeni unvan (terfi), değişmiyorsa "". */
export const promotionAfter = (step) => (step + 1 < STEPS.length && STEPS[step + 1].rank !== STEPS[step].rank ? STEPS[step + 1].rank : "");

/** Geçilen basamak sayısına göre ulaşılan unvan ("" = henüz unvan yok). */
export const rankAfter = (passed) => (passed > 0 ? STEPS[passed - 1].rank : "");

const MARKS = { ok: "🟢", safe: "🏛️", shield: "🛡️", out: "🔴", summit: "👑" };

/** "Sonucu Kopyala (WhatsApp)" metni. history: ["ok", "safe", "shield", "out", "summit" …] */
export function shareText(history, score, title, end) {
  const line = history.map((x) => MARKS[x] || "").join("");
  const head = end === "summit" ? "👑 Vergi Rotası Üstadı oldum!" : end === "withdraw" ? "🏛️ Puanımı alıp çekildim." : "🔴 Rotadan düştüm.";
  return `🏆 Üstadın Vergi Rotası\n${head}\n${line}\nUnvan: ${title || "Henüz unvan yok"} • ${score.toLocaleString("tr-TR")} puan\n— VERGİ ROTASI`;
}

/** Kayıtlı (yarım kalan) oyunun biçim denetimi; bozuksa null. */
export function checkSavedRun(o) {
  if (!o || typeof o !== "object" || o.v !== 1) return null;
  const okList = (x, n) => Array.isArray(x) && x.length <= n && x.every((e) => e && (typeof e.id === "string" || typeof e.id === "number") && e.src in SOURCES);
  if (!Number.isInteger(o.step) || o.step < 0 || o.step >= STEPS.length) return null;
  if (!Number.isFinite(o.score) || o.score < 0 || !Number.isFinite(o.guaranteed) || o.guaranteed < 0) return null;
  if (!okList(o.deck, STEPS.length) || o.deck.length !== STEPS.length || !okList(o.reserves, 3)) return null;
  if (!Array.isArray(o.badges) || o.badges.length > MAX_BADGES || !o.badges.every((b) => b && BADGE_IDS.includes(b.id) && Number.isInteger(b.left))) return null;
  if (!Array.isArray(o.history) || o.history.length > 40 || !o.history.every((x) => x in MARKS)) return null;
  if (o.cur != null && !okList([o.cur], 1)) return null;
  if (o.points != null && (!Array.isArray(o.points) || o.points.length > STEPS.length || !o.points.every((x) => Number.isFinite(x) && x >= 0))) return null;
  return o;
}
