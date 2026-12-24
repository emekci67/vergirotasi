// Özelge / tebliğ / rehber listelerinde özet metni araması için kanun başına dizin.
//
// Özet metinleri pakette ham bayt olarak durur ve ancak açılınca ayrıştırılır (bellek için, bkz. pkg.js). Arama eskiden
// künyede eşleşmeyen HER kaydın bloklarını HER sorguda yeniden ayrıştırıp sadeleştiriyordu: en büyük kanunda (5.064
// kayıt, 10 MB metin) sorgu başına masaüstünde ~300 ms, telefonda saniyeler. Burada sadeleştirilmiş metin kayıt başına
// bir kez hesaplanıp saklanır; sonraki sorgular yalnızca hazır metinde arar (aynı kanunda ~4 ms). Android'deki
// karşılığı: TextSearch.BodyIndex + ReadingRepository.prepareSearch.
//
// Dizin, kanun nesnesi bellekte kaldıkça yaşar (app.js en fazla 2 kanun tutar); kanun bırakılınca dizin de bırakılır.
// En büyük kanunda yaklaşık 10 milyon karakter (≈ 11 MB) yer tutar.

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const defaultPause = () => new Promise((r) => setTimeout(r));

/** Kayıt başına bir kez hesaplanan arama metinleri. textOf(i): i. kaydın sadeleştirilmiş özet metni. */
export class BodyIndex {
  constructor(count, textOf) {
    this.count = count;
    this.textOf = textOf;
    this.texts = new Array(count);
    this.done = 0; // hazır kayıt sayısı
    this.next = 0; // arka plan hazırlığının kaldığı yer
    this.running = null;
  }

  get ready() { return this.done >= this.count; }

  /** i. kaydın arama metni (ilk istekte hesaplanır, sonra saklanır). Ayrıştırılamayan kayıt boş metin sayılır. */
  text(i) {
    let t = this.texts[i];
    if (t === undefined) {
      try { t = this.textOf(i) || ""; } catch { t = ""; }
      this.texts[i] = t;
      this.done++;
    }
    return t;
  }

  /**
   * Dizini arka planda, arayüzü dondurmadan hazırlar: sliceMs kadar çalışır, sonra sırayı bırakır. cancelled() true
   * dönünce durur; hazırlanan kısım saklanır ve sonraki çağrı kaldığı yerden sürer. Aynı anda tek hazırlık çalışır.
   * Dönüş: dizin tamamlandıysa true.
   */
  prepare({ sliceMs = 12, cancelled = () => false, pause = defaultPause } = {}) {
    if (this.ready) return Promise.resolve(true);
    if (this.running) return this.running;
    const run = async () => {
      let start = now();
      while (this.next < this.count) {
        this.text(this.next++);
        if ((this.next & 15) === 0 && now() - start >= sliceMs) {
          await pause();
          if (cancelled()) return this.ready;
          start = now();
        }
      }
      return true;
    };
    this.running = run().finally(() => { this.running = null; });
    return this.running;
  }
}

const indexes = new WeakMap();

/** Kanunun dizini (yoksa kurulur). textOf(kayıt): kaydın sadeleştirilmiş özet metni. */
export function bodyIndexOf(law, textOf) {
  let index = indexes.get(law);
  if (!index) {
    index = new BodyIndex(law.entries.length, (i) => textOf(law.entries[i]));
    indexes.set(law, index);
  }
  return index;
}

/**
 * Kanundaki kayıtlarda arar. Önce bütün terimleri künyesinde (başlık, sayı, mevzuat…) taşıyanlar, sonra terimleri
 * künye + özet metninde taşıyanlar gelir (her terim ikisinden birinde geçmelidir).
 *   count     kayıt sayısı
 *   accept(i) süzgeç (yıl / kaydedilenler); false dönen kayıt atlanır
 *   meta(i)   kaydın sadeleştirilmiş künyesi
 *   index     BodyIndex
 *   terms     sadeleştirilmiş arama terimleri (boş değil)
 *   contains(metin, terim)  eşleşme kuralı (app.js → searchContains: sayılarda tam eşleşme)
 *   cancelled()  yeni arama başladıysa / ekran kapandıysa true
 * Dönüş: kayıt sıraları; iptal edildiyse null.
 */
export async function searchEntries({ count, accept, meta, index, terms, contains, cancelled = () => false, sliceMs = 12, pause = defaultPause }) {
  const inMeta = [], inBody = [];
  let start = now();
  for (let i = 0; i < count; i++) {
    if ((i & 31) === 31 && now() - start >= sliceMs) {
      await pause();
      if (cancelled()) return null;
      start = now();
    }
    if (!accept(i)) continue;
    const m = meta(i);
    let all = true;
    for (const t of terms) if (!contains(m, t)) { all = false; break; }
    if (all) { inMeta.push(i); continue; }
    const text = index.text(i);
    if (!text) continue;
    all = true;
    for (const t of terms) if (!contains(m, t) && !contains(text, t)) { all = false; break; }
    if (all) inBody.push(i);
  }
  return cancelled() ? null : inMeta.concat(inBody);
}
