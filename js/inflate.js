// Gzip açıcı. Yeni tarayıcılarda yerleşik DecompressionStream kullanılır; bulunmayan eski
// iOS sürümleri (16.4 öncesi) için küçük bir DEFLATE çözücü (tiny-inflate'ten uyarlandı, MIT).

/**
 * Açılmış verinin üst sınırı; Android ile aynı (BookPackage.MAX_PLAIN / ReadingPackage.MAX_PLAIN = 96 MiB). Bu sınır
 * olmadan hatalı üretilmiş küçük bir paket açılınca sekmenin belleğini doldurabilirdi.
 */
export const MAX_PLAIN = 96 * 1024 * 1024;

/** Açılmış veri [MAX_PLAIN] sınırını aşıyor. */
export class InflateLimitError extends Error {
  constructor() { super("Açılmış veri sınırı aşıldı"); }
}

export async function gunzip(bytes, limit = MAX_PLAIN) {
  if (typeof DecompressionStream === "function") {
    try {
      // Akış parça parça okunur ve gerçek baytlar sayılır: sınır aşılınca kalanı hiç açılmaz.
      const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) {
          reader.cancel().catch(() => {});
          throw new InflateLimitError();
        }
        chunks.push(value);
      }
      if (chunks.length === 1) return chunks[0];
      const out = new Uint8Array(total);
      let p = 0;
      for (const c of chunks) { out.set(c, p); p += c.length; }
      return out;
    } catch (e) {
      if (e instanceof InflateLimitError) throw e;
      // Aşağıdaki yedek çözücüye düş.
    }
  }
  return gunzipFallback(bytes, limit);
}

export function gunzipFallback(src, limit = MAX_PLAIN) {
  if (src[0] !== 0x1f || src[1] !== 0x8b || src[2] !== 8) throw new Error("gzip değil");
  const flg = src[3];
  let p = 10;
  if (flg & 4) p += 2 + (src[p] | (src[p + 1] << 8));
  if (flg & 8) while (src[p++]);
  if (flg & 16) while (src[p++]);
  if (flg & 2) p += 2;
  const n = src.length;
  const size = (src[n - 4] | (src[n - 3] << 8) | (src[n - 2] << 16) | (src[n - 1] << 24)) >>> 0;
  // Bildirilen boyut bellek ayrılmadan ÖNCE denetlenir.
  if (size > limit) throw new InflateLimitError();
  return inflateRaw(src.subarray(p), new Uint8Array(size));
}

class Tree {
  constructor() {
    this.table = new Uint16Array(16);
    this.trans = new Uint16Array(288);
  }
}

const sltree = new Tree();
const sdtree = new Tree();
const lengthBits = new Uint8Array(30), lengthBase = new Uint16Array(30);
const distBits = new Uint8Array(30), distBase = new Uint16Array(30);
const clcidx = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
const codeTree = new Tree();
const lengths = new Uint8Array(288 + 32);
const offs = new Uint16Array(16);

function buildBitsBase(bits, base, delta, first) {
  for (let i = 0; i < delta; i++) bits[i] = 0;
  for (let i = 0; i < 30 - delta; i++) bits[i + delta] = (i / delta) | 0;
  for (let sum = first, i = 0; i < 30; i++) {
    base[i] = sum;
    sum += 1 << bits[i];
  }
}

function buildFixedTrees(lt, dt) {
  for (let i = 0; i < 7; i++) lt.table[i] = 0;
  lt.table[7] = 24; lt.table[8] = 152; lt.table[9] = 112;
  for (let i = 0; i < 24; i++) lt.trans[i] = 256 + i;
  for (let i = 0; i < 144; i++) lt.trans[24 + i] = i;
  for (let i = 0; i < 8; i++) lt.trans[24 + 144 + i] = 280 + i;
  for (let i = 0; i < 112; i++) lt.trans[24 + 144 + 8 + i] = 144 + i;
  for (let i = 0; i < 5; i++) dt.table[i] = 0;
  dt.table[5] = 32;
  for (let i = 0; i < 32; i++) dt.trans[i] = i;
}

function buildTree(t, lens, off, num) {
  for (let i = 0; i < 16; i++) t.table[i] = 0;
  for (let i = 0; i < num; i++) t.table[lens[off + i]]++;
  t.table[0] = 0;
  for (let sum = 0, i = 0; i < 16; i++) {
    offs[i] = sum;
    sum += t.table[i];
  }
  for (let i = 0; i < num; i++) if (lens[off + i]) t.trans[offs[lens[off + i]]++] = i;
}

buildFixedTrees(sltree, sdtree);
buildBitsBase(lengthBits, lengthBase, 4, 3);
buildBitsBase(distBits, distBase, 2, 1);
lengthBits[28] = 0;
lengthBase[28] = 258;

function inflateRaw(source, dest) {
  const d = { source, i: 0, tag: 0, bitcount: 0, dest, destLen: 0 };
  const ltree = new Tree(), dtree = new Tree();

  const getbit = () => {
    if (!d.bitcount--) {
      d.tag = d.source[d.i++];
      d.bitcount = 7;
    }
    const bit = d.tag & 1;
    d.tag >>>= 1;
    return bit;
  };
  const readBits = (num, base) => {
    if (!num) return base;
    while (d.bitcount < 24) {
      d.tag |= (d.source[d.i++] || 0) << d.bitcount;
      d.bitcount += 8;
    }
    const val = d.tag & (0xffff >>> (16 - num));
    d.tag >>>= num;
    d.bitcount -= num;
    return val + base;
  };
  const decodeSym = (t) => {
    while (d.bitcount < 24) {
      d.tag |= (d.source[d.i++] || 0) << d.bitcount;
      d.bitcount += 8;
    }
    let sum = 0, cur = 0, len = 0, tag = d.tag;
    do {
      cur = 2 * cur + (tag & 1);
      tag >>>= 1;
      ++len;
      sum += t.table[len];
      cur -= t.table[len];
    } while (cur >= 0);
    d.tag = tag;
    d.bitcount -= len;
    return t.trans[sum + cur];
  };
  const decodeTrees = () => {
    const hlit = readBits(5, 257), hdist = readBits(5, 1), hclen = readBits(4, 4);
    for (let i = 0; i < 19; i++) lengths[i] = 0;
    for (let i = 0; i < hclen; i++) lengths[clcidx[i]] = readBits(3, 0);
    buildTree(codeTree, lengths, 0, 19);
    for (let num = 0; num < hlit + hdist;) {
      const sym = decodeSym(codeTree);
      switch (sym) {
        case 16: {
          const prev = lengths[num - 1];
          for (let length = readBits(2, 3); length; --length) lengths[num++] = prev;
          break;
        }
        case 17:
          for (let length = readBits(3, 3); length; --length) lengths[num++] = 0;
          break;
        case 18:
          for (let length = readBits(7, 11); length; --length) lengths[num++] = 0;
          break;
        default:
          lengths[num++] = sym;
      }
    }
    buildTree(ltree, lengths, 0, hlit);
    buildTree(dtree, lengths, hlit, hdist);
  };
  const inflateBlock = (lt, dt) => {
    for (;;) {
      let sym = decodeSym(lt);
      if (sym === 256) return;
      if (sym < 256) {
        d.dest[d.destLen++] = sym;
      } else {
        sym -= 257;
        const length = readBits(lengthBits[sym], lengthBase[sym]);
        const dist = decodeSym(dt);
        const offset = d.destLen - readBits(distBits[dist], distBase[dist]);
        for (let i = offset; i < offset + length; ++i) d.dest[d.destLen++] = d.dest[i];
      }
    }
  };
  const uncompressed = () => {
    while (d.bitcount > 8) {
      d.i--;
      d.bitcount -= 8;
    }
    const length = d.source[d.i] | (d.source[d.i + 1] << 8);
    d.i += 4;
    for (let i = length; i; --i) d.dest[d.destLen++] = d.source[d.i++];
    d.bitcount = 0;
  };

  let bfinal;
  do {
    bfinal = getbit();
    const btype = readBits(2, 0);
    if (btype === 0) uncompressed();
    else if (btype === 1) inflateBlock(sltree, sdtree);
    else if (btype === 2) {
      decodeTrees();
      inflateBlock(ltree, dtree);
    } else throw new Error("Bozuk sıkıştırılmış veri");
  } while (!bfinal);

  return d.destLen < d.dest.length ? d.dest.subarray(0, d.destLen) : d.dest;
}
