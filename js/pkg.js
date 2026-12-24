// Şifreli soru (.sbp), deneme sınavı (.sdp) ve okuma (.sbr: Hızlı Tekrar, özelgeler) paketlerini okur.
// Biçim buildSrc/src/main/kotlin/sbkitap/BookPackager.kt ile birebir aynıdır; Android ve iOS
// uygulamalarıyla aynı paket dosyaları kullanılır. Paket yalnızca bellekte çözülür.

import { gunzip, InflateLimitError } from "./inflate.js";

const HEADER = 4 + 1 + 8 + 4;
const IV = 12;
const MAX_STRING = 1 << 20;
/** Bu uygulamanın okuyabildiği paket biçimi (başlığın 5. baytı). */
const FORMAT_VERSION = 1;

export class PackageError extends Error {}

/** Paket sağlam ama bu uygulamanın tanımadığı (daha yeni) bir biçimde; uygulama güncellenince okunabilir. */
export class NewerFormatError extends PackageError {
  constructor() { super("Bu paket uygulamanın daha yeni bir sürümü için hazırlanmış. Önce uygulamayı güncelleyin."); }
}

function magic(bytes, m) {
  return bytes.length >= HEADER + IV + 16 && [...m].every((c, i) => bytes[i] === c.charCodeAt(0));
}

function packageKind(bytes) {
  return magic(bytes, "SBP1") ? "book" : magic(bytes, "SBD1") ? "exam" : magic(bytes, "SBR1") ? "reading" : null;
}

/** Şifre çözmeden başlığı okur: { kind: "book" | "exam" | "reading", createdAt, count } */
export function readHeader(bytes) {
  const kind = packageKind(bytes);
  if (!kind || bytes[4] !== FORMAT_VERSION) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { kind, createdAt: Number(v.getBigInt64(5)), count: v.getInt32(13) };
}

/**
 * Beklenen türde paketin başlığı. Android ile aynı ayrım (BookPackage.decode): tür doğru ama biçim sürümü daha yeniyse
 * "bozuk paket" yerine "uygulamayı güncelleyin" denir; başka her durumda [invalid] iletisi.
 */
function expectHeader(bytes, kind, invalid) {
  if (packageKind(bytes) === kind && bytes[4] > FORMAT_VERSION) throw new NewerFormatError();
  const h = readHeader(bytes);
  if (!h || h.kind !== kind) throw new PackageError(invalid);
  return h;
}

async function decrypt(bytes, key) {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(HEADER, HEADER + IV), additionalData: bytes.slice(0, HEADER), tagLength: 128 },
      key,
      bytes.slice(HEADER + IV),
    );
    return await gunzip(new Uint8Array(plain));
  } catch (e) {
    // Açılmış veri sınırı (Android'deki gunzipBounded ile aynı ileti).
    if (e instanceof InflateLimitError) throw new PackageError("Paket içeriği tutarsız");
    throw new PackageError("Paket bu uygulamaya ait değil veya bozulmuş");
  }
}

class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.p = 0;
    this.dec = new TextDecoder("utf-8");
  }
  int() { const x = this.v.getInt32(this.p); this.p += 4; return x; }
  long() { const x = this.v.getBigInt64(this.p); this.p += 8; return x; }
  ubyte() { return this.b[this.p++]; }
  count() {
    const n = this.int();
    if (n < 0 || n > 1_000_000) throw new PackageError("Paket içeriği tutarsız");
    return n;
  }
  str() {
    const n = this.int();
    if (n < 0 || n > MAX_STRING || this.p + n > this.b.length) throw new PackageError("Paket içeriği tutarsız");
    const s = this.dec.decode(this.b.subarray(this.p, this.p + n));
    this.p += n;
    return s;
  }
}

function readQuestion(r, withSection, sectionCount) {
  const id = r.long().toString();
  const section = withSection ? r.int() : 0;
  const number = r.str();
  const text = r.str();
  const optCount = r.ubyte();
  const options = [];
  for (let i = 0; i < optCount; i++) options.push(r.str());
  const answer = r.ubyte();
  const explanation = r.str();
  if (answer >= options.length || (withSection && (section < 0 || section >= sectionCount))) {
    throw new PackageError("Paket içeriği tutarsız");
  }
  return { id, section, number, text, options, answer, explanation };
}

/** .sbp -> { createdAt, sections, questions, skipped } */
export async function decodeBook(bytes, key) {
  const h = expectHeader(bytes, "book", "Geçerli bir soru paketi değil");
  const r = new Reader(await decrypt(bytes, key));
  const sections = Array.from({ length: r.count() }, () => r.str());
  const skipped = Array.from({ length: r.count() }, () => r.str());
  const n = r.count();
  const questions = new Array(n);
  for (let i = 0; i < n; i++) questions[i] = readQuestion(r, true, sections.length);
  return { createdAt: h.createdAt, sections, questions, skipped };
}

/** .sdp -> [{ key, title, subtitle, createdAt, questions, sections }] */
export async function decodeExams(bytes, key) {
  const h = expectHeader(bytes, "exam", "Geçerli bir deneme sınavı paketi değil");
  const r = new Reader(await decrypt(bytes, key));
  const exams = [];
  for (let e = r.count(); e > 0; e--) {
    const examKey = r.str();
    const title = r.str();
    const subtitle = r.str();
    const date = Number(r.long());
    const n = r.count();
    const questions = new Array(n);
    for (let i = 0; i < n; i++) questions[i] = readQuestion(r, false, 1);
    exams.push({ key: examKey, title, subtitle, createdAt: date > 0 ? date : h.createdAt, questions, sections: [title] });
  }
  return exams
    .filter((e) => e.questions.length)
    .sort((a, b) => examNo(a.key) - examNo(b.key) || a.key.localeCompare(b.key));
}

function examNo(key) {
  const m = /\d+/.exec(key);
  return m ? parseInt(m[0], 10) : Number.MAX_SAFE_INTEGER;
}

// ---------------------------------------------------------------- okuma paketleri (.sbr)
// Biçim: buildSrc/src/main/kotlin/sbkitap/ReadingParser.kt (ReadingPackager). Özelgelerde özet metni
// açılınca çözülür; liste için yalnızca künye okunur (büyük kanunlarda belleği korur).

export const BLOCK = { PARAGRAPH: 0, HEADING: 1, SUBHEADING: 2, BOX: 3, ITEM: 4, BULLET: 5, BULLET2: 6, TRAP: 7, NOTE: 8, TABLE: 9 };
/** Kalın yazının başı ve sonu. */
export const BOLD = "\u0001";

function readBlocks(r) {
  const n = r.count();
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const type = r.ubyte();
    if (type === BLOCK.TABLE) {
      const rows = Array.from({ length: r.count() }, () => Array.from({ length: r.count() }, () => r.str()));
      out[i] = { type, text: "", rows };
    } else {
      out[i] = { type, text: r.str() };
    }
  }
  return out;
}

/** Özelge özetinin blokları (ham baytlardan, açılınca). */
export function ozelgeBlocks(entry) {
  const r = new Reader(entry.data.subarray(entry.off, entry.off + entry.len));
  return readBlocks(r);
}

/**
 * .sbr -> { kind: "book", createdAt, title, subtitle, chapters: [{ label, title, topics: [{ title, blocks }] }] }
 *       | { kind: "ozelge", createdAt, key, title, subtitle, entries: [{ id, label, year, title, date, number, office, legislation, url, data, off, len }] }
 *       | { kind: "catalog", createdAt, laws: [{ file, key, title, subtitle, count, years: [[yıl, adet]] }] }
 */
export async function decodeReading(bytes, key) {
  const h = expectHeader(bytes, "reading", "Geçerli bir okuma paketi değil");
  const data = await decrypt(bytes, key);
  const r = new Reader(data);
  const kind = r.ubyte();
  if (kind === 1) {
    const title = r.str();
    const subtitle = r.str();
    const chapters = Array.from({ length: r.count() }, () => {
      const label = r.str();
      const ctitle = r.str();
      const topics = Array.from({ length: r.count() }, () => ({ title: r.str(), blocks: readBlocks(r) }));
      return { label, title: ctitle, topics };
    });
    return { kind: "book", createdAt: h.createdAt, title, subtitle, chapters };
  }
  if (kind === 2) {
    const lawKey = r.str();
    const title = r.str();
    const subtitle = r.str();
    const n = r.count();
    const entries = new Array(n);
    for (let i = 0; i < n; i++) {
      const id = r.long().toString();
      const label = r.str();
      const year = r.int();
      const etitle = r.str();
      const date = r.str();
      const number = r.str();
      const office = r.str();
      const legislation = r.str();
      const url = r.str();
      const len = r.int();
      if (len < 0 || r.p + len > data.length) throw new PackageError("Paket içeriği tutarsız");
      entries[i] = { id, label, year, title: etitle, date, number, office, legislation, url, data, off: r.p, len };
      r.p += len;
    }
    return { kind: "ozelge", createdAt: h.createdAt, key: lawKey, title, subtitle, entries };
  }
  if (kind === 3) {
    const laws = Array.from({ length: r.count() }, () => {
      const file = r.str();
      const lawKey = r.str();
      const title = r.str();
      const subtitle = r.str();
      const count = r.int();
      const years = Array.from({ length: r.count() }, () => [r.int(), r.int()]);
      return { file, key: lawKey, title, subtitle, count, years };
    });
    return { kind: "catalog", createdAt: h.createdAt, laws };
  }
  if (kind === 4) {
    // Tuzak Kartları (okuma/tuzaklar.sbr): ReadingPackager.packTraps ile aynı sıra.
    const chapters = Array.from({ length: r.count() }, () => {
      const number = r.int();
      const ctitle = r.str();
      const note = r.str();
      const cards = Array.from({ length: r.count() }, () => {
        const id = r.str();
        const kinds = r.int();
        const group = r.str();
        const title = r.str();
        const myth = r.str();
        const facts = Array.from({ length: r.count() }, () => r.str());
        const tip = r.str();
        const example = r.str();
        const basis = r.str();
        const table = Array.from({ length: r.count() }, () => Array.from({ length: r.count() }, () => r.str()));
        const topic = r.str();
        return { id, kinds, group, title, myth, facts, tip, example, basis, table, topic, chapter: number };
      });
      return { number, title: ctitle, note, cards };
    });
    return { kind: "traps", createdAt: h.createdAt, chapters };
  }
  throw new PackageError("Beklenmeyen paket türü");
}
