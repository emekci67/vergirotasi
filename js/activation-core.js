// VERGİ ROTASI – etkinleştirme çekirdeği. Hem tarayıcıda hem sunucu fonksiyonunda (functions/api/owner.js)
// kullanılır; bağımlılığı yoktur (yalnızca WebCrypto). Android'deki data/Activation.kt ile bayt bayt aynı düzeni
// kullanır: Android Sahip Paneli'nde üretilen kod web'de, web'de üretilen kod Android'de doğrulanır.
//
// 6.2 (VR7) onay kodu İMZALIDIR ve içerik anahtarının tohumunu kendi içinde taşır:
//   kimlik  = "VR7|SOYAD|telefon(10 hane)|CIHAZKODU(8)"
//   maske   = SHA-256(kimlik + "|K") → ilk 16 bayt
//   sarılı  = tohum (16 bayt) XOR maske
//   imza    = ECDSA P-256 / SHA-256( UTF8(kimlik + "|") ‖ sarılı )  → ham r‖s (64 bayt)
//   kod     = Base32( imza ‖ sarılı )  → 80 bayt = 128 karakter, 8'erli 16 grup
//   içerik anahtarı (paketleri çözen AES-256-GCM anahtarı) = SHA-256("VR-ICERIK|" ‖ tohum)
// Uygulamada yalnızca imzayı doğrulayan AÇIK anahtar bulunur (config.js → signPub): kod üretilemez, içerik
// anahtarı da hiçbir dağıtılan dosyada yoktur. İmza anahtarı ve tohum yalnızca sahipte / sunucuda durur.

/**
 * Onay kodu ön eki (kod kuşağı). "VR6" → "VR7": kod artık 10 karakterlik HMAC değil, imzalı 128 karakterlik koddur;
 * önceki kuşakların (VR6 ve öncesi) kodları geçersizdir. Android Activation.kt ile aynı olmalı.
 */
export const CODE_VERSION = "VR7";

/** Talep ve yanıt mesajlarındaki sürüm ibaresi; Sahip Paneli talepte bunu arar (Android Activation.REQUEST_MARKER). */
export const REQUEST_MARKER = "6.8";

/**
 * Sahip Paneli'nin güncel saydığı talep ibareleri: imzalı (VR7) kod 6.2'de geldi ve 6.3'te değişmedi, bu yüzden 6.2
 * uygulamasından gelen talep de güncel sayılır. Android Activation.CURRENT_MARKERS ile aynı olmalı.
 */
export const CURRENT_MARKERS = ["6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8"];

/** Talep metni güncel kod kuşağını (VR7) kullanan bir sürümden mi gönderilmiş? */
export function isCurrentRequest(text) {
  return CURRENT_MARKERS.some((m) => String(text || "").includes(m));
}

/** Onay kodunun uzunluğu (tiresiz): 64 bayt imza + 16 bayt sarılı tohum = 80 bayt = 128 Base32 karakteri. */
export const CODE_CHARS = 128;

/** Onay kodu 8'erli gruplar hâlinde yazılır (16 grup). */
export const CODE_GROUP = 8;

/** Crockford Base32: karışabilecek I, L, O, U harfleri yok. */
export const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const SURNAME_MAP = { "Ç": "C", "Ğ": "G", "İ": "I", "I": "I", "Î": "I", "Ö": "O", "Ş": "S", "Ü": "U", "Û": "U", "Â": "A" };

/** "Yılmaz", "YILMAZ", "yilmaz" -> "YILMAZ". Yalnızca A-Z harfleri kalır. */
export function normalizeSurname(input) {
  let out = "";
  for (const ch of String(input || "").toLocaleUpperCase("tr-TR")) {
    const m = SURNAME_MAP[ch] || ch;
    if (m >= "A" && m <= "Z") out += m;
  }
  return out;
}

/** "0532 123 45 67", "+90 532..." -> "5321234567"; geçersizse null. */
export function normalizePhone(input) {
  let d = String(input || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("90")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 && d[0] !== "0" ? d : null;
}

/** Kullanıcının yazdığı kodu karşılaştırılabilir hâle getirir (O->0, I/L->1, U->V). */
export function normalizeCode(input) {
  let out = "";
  for (const ch of String(input || "").toUpperCase()) {
    const m = ch === "O" ? "0" : ch === "I" || ch === "L" ? "1" : ch === "U" ? "V" : ch;
    if (ALPHABET.includes(m)) out += m;
  }
  return out;
}

export function formatCode(raw, group) {
  const parts = [];
  for (let i = 0; i < raw.length; i += group) parts.push(raw.slice(i, i + group));
  return parts.join("-");
}

const CODE_TOKEN = /^[0-9A-Za-z-]+$/;

/**
 * Yapıştırılan metindeki onay kodunu normalize edilmiş (tiresiz, 128 karakter) olarak verir. Kullanıcı çoğunlukla
 * WhatsApp / SMS mesajının tamamını yapıştırır: boşlukla ayrılmış parçalardan yalnızca harf, rakam ve tireden oluşan
 * ve normalize edilince tam 128 karakter eden İLK parça koddur. Böyle bir parça yoksa metnin tamamı normalize
 * edilir (gruplar arasına boşluk ya da satır sonu girmiş, başka bir şey içermeyen kod yine çalışsın diye).
 * Geriye bakış (?<!…) iOS 16.4 öncesinde desteklenmediği için düzenli ifadeyle değil, parçalara bölerek aranır.
 */
export function extractCode(input) {
  const text = String(input || "");
  for (const token of text.split(/\s+/)) {
    if (!CODE_TOKEN.test(token)) continue;
    const raw = normalizeCode(token);
    if (raw.length === CODE_CHARS) return raw;
  }
  return normalizeCode(text);
}

const NEXT_LABEL = String.raw`(?=\s*[|,;]?\s*(?:Soyad[ıi]?|Telefon|Cihaz\s*kodu)\s*:|[\r\n|]|$)`;
const REQ_SURNAME = new RegExp(String.raw`Soyad[ıi]?\s*:\s*(.+?)\s*` + NEXT_LABEL, "i");
const REQ_PHONE = /Telefon\s*:\s*([+\d][\d\s()\-]{7,}\d)/i;
const REQ_DEVICE = /Cihaz\s*kodu\s*:\s*([0-9A-Za-z]{4})\s*-?\s*([0-9A-Za-z]{4})(?![0-9A-Za-z])/i;

/** Etkinleştirme talebi mesajını (satır satır ya da tek satır) ayrıştırır. */
export function parseRequest(text) {
  const t = String(text || "").replace(/ /g, " ");
  const s = REQ_SURNAME.exec(t);
  const p = REQ_PHONE.exec(t);
  const d = REQ_DEVICE.exec(t);
  const surname = s ? normalizeSurname(s[1]) || null : null;
  const phone = p ? normalizePhone(p[1]) : null;
  let device = null;
  if (d) {
    const raw = normalizeCode(d[1] + d[2]);
    if (raw.length === 8) device = formatCode(raw, 4);
  }
  return { surname, phone, device };
}

/**
 * İlk [chars]*5 biti Base32 olarak yazar (en anlamlı bit önce). Her uzunlukta dizi için doğrudur: tamponda hiçbir
 * zaman 12 bitten fazlası beklemez, 0xffff maskesi bu yüzden yeterlidir.
 */
export function encodeBase32(bytes, chars) {
  let out = "";
  let buffer = 0;
  let bits = 0;
  let i = 0;
  while (out.length < chars) {
    if (bits < 5) {
      buffer = ((buffer << 8) | bytes[i++]) & 0xffff;
      bits += 8;
    }
    out += ALPHABET[(buffer >> (bits - 5)) & 0x1f];
    bits -= 5;
  }
  return out;
}

/** Bayt dizisinin tamamını Base32 yazar (son eksik grup sıfır bitlerle tamamlanır). */
export function encodeBase32All(bytes) {
  return encodeBase32(bytes, Math.ceil((bytes.length * 8) / 5));
}

/**
 * Base32 metni baytlara çevirir (encodeBase32 ile aynı bit sırası). Metin önce normalizeCode'dan geçer: tire, boşluk
 * ve küçük harf sorun olmaz. Tam bayta yetmeyen son bitler atılır (128 karakter → tam 80 bayt).
 */
export function decodeBase32(text) {
  const raw = normalizeCode(text);
  const out = new Uint8Array(Math.floor((raw.length * 5) / 8));
  let buffer = 0;
  let bits = 0;
  let n = 0;
  for (let i = 0; i < raw.length && n < out.length; i++) {
    buffer = ((buffer << 5) | ALPHABET.indexOf(raw[i])) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      out[n++] = (buffer >> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out;
}

/** Onaltılık metni baytlara çevirir; uzunluk tam [size] bayt değilse hata verir. */
export function hexToBytes(hex, size) {
  const h = String(hex || "").trim();
  if (h.length !== size * 2 || !/^[0-9a-fA-F]*$/.test(h)) throw new Error(`Değer ${size * 2} karakterlik onaltılık (hex) olmalı`);
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i++) b[i] = parseInt(h.substr(i * 2, 2), 16);
  return b;
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || "").replace(/\s+/g, ""));
  if (!bin.length) throw new Error("boş anahtar");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const utf8 = (text) => new TextEncoder().encode(text);

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

const EC = { name: "ECDSA", namedCurve: "P-256" };
const EC_SIGN = { name: "ECDSA", hash: "SHA-256" };
const SIG_BYTES = 64;
const SEED_BYTES = 16;

/**
 * Kodun bağlandığı kimlik: "VR7|SOYAD|5321234567|QGDVTSMR". Soyad, telefon ve cihaz kodu normalize edilir;
 * biri geçersizse (soyad boş, telefon 10 hane değil, cihaz kodu 8 karakter değil) null döner.
 */
export function identOf(surname, phone, device) {
  const s = normalizeSurname(surname);
  const p = normalizePhone(phone);
  const d = normalizeCode(device);
  if (!s || !p || d.length !== 8) return null;
  return `${CODE_VERSION}|${s}|${p}|${d}`;
}

/** Kimliğe özel 16 baytlık maske; tohum bununla XOR'lanarak kodun içinde taşınır. */
async function maskOf(ident) {
  return (await sha256(utf8(ident + "|K"))).subarray(0, SEED_BYTES);
}

function xor(a, b) {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i];
  return out;
}

/** İçerik anahtarı (paketlerin AES-256-GCM anahtarı) = SHA-256("VR-ICERIK|" ‖ tohum). */
async function contentKeyOf(seed) {
  return sha256(concat(utf8("VR-ICERIK|"), seed));
}

/**
 * Onay kodunu bu soyad + telefon + cihaz kodu için doğrular; geçerliyse içerik anahtarını (Uint8Array(32)) verir.
 * Kod bozuksa, imza tutmuyorsa ya da başka kişi / cihaz için üretilmişse null döner; kullanıcı girdisi yüzünden
 * hata fırlatmaz. Ağ isteği yapmaz. Yalnızca açık anahtarın kendisi (pubKeyB64: SPKI DER, base64) okunamıyorsa
 * code = "CONFIG" taşıyan bir hata fırlatır: bu, kullanıcının değil derlemenin (config.js → signPub) hatasıdır.
 */
export async function verifyCode(pubKeyB64, surname, phone, device, codeInput) {
  let key;
  try {
    key = await crypto.subtle.importKey("spki", base64ToBytes(pubKeyB64), EC, false, ["verify"]);
  } catch {
    throw Object.assign(new Error("İmza doğrulama anahtarı (signPub) okunamadı."), { code: "CONFIG" });
  }
  try {
    const raw = extractCode(codeInput);
    const ident = identOf(surname, phone, device);
    if (raw.length !== CODE_CHARS || !ident) return null;
    const bytes = decodeBase32(raw);
    const sig = bytes.subarray(0, SIG_BYTES);
    const wrapped = bytes.subarray(SIG_BYTES);
    if (!(await crypto.subtle.verify(EC_SIGN, key, sig, concat(utf8(ident + "|"), wrapped)))) return null;
    return await contentKeyOf(xor(wrapped, await maskOf(ident)));
  } catch {
    return null;
  }
}

/**
 * İmzalı onay kodunu üretir (8'erli 16 grup). YALNIZCA sunucuda / sahipte çağrılır: signKeyB64 imza anahtarı
 * (PKCS#8 DER, base64), seedHex içerik tohumudur (32 onaltılık karakter). Anahtar, tohum ya da kimlik geçersizse
 * hata fırlatır.
 */
export async function makeCode(signKeyB64, seedHex, surname, phone, device) {
  const seed = hexToBytes(seedHex, SEED_BYTES);
  const key = await crypto.subtle.importKey("pkcs8", base64ToBytes(signKeyB64), EC, false, ["sign"]);
  const ident = identOf(surname, phone, device);
  if (!ident) throw new Error("Soyad, telefon ya da cihaz kodu geçersiz");
  const wrapped = xor(seed, await maskOf(ident));
  const sig = new Uint8Array(await crypto.subtle.sign(EC_SIGN, key, concat(utf8(ident + "|"), wrapped)));
  if (sig.length !== SIG_BYTES) throw new Error("Beklenmeyen imza uzunluğu");
  return formatCode(encodeBase32(concat(sig, wrapped), CODE_CHARS), CODE_GROUP);
}

/**
 * Sahip Paneli'nin kilitli bloğunu (config.js → owner; web/build.py owner_block, Android'deki OWNER_BLOB ile aynı biçim)
 * şifreyle açar: anahtar = PBKDF2-HMAC-SHA256(şifre, tuz, block.iter), blok = nonce(12) + AES-256-GCM(uzunluk(2) +
 * PKCS#8 + tohum(16)), AAD "VR7-SAHIP". Şifre yanlışsa null döner; sonuç { sign: PKCS#8 base64, seed: hex } (makeCode girdileri).
 */
export async function openOwnerBlock(block, password) {
  const salt = base64ToBytes(block.salt);
  const blob = base64ToBytes(block.blob);
  const base = await crypto.subtle.importKey("raw", utf8(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: block.iter },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  let plain;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: blob.slice(0, 12), additionalData: utf8("VR7-SAHIP") }, key, blob.slice(12)));
  } catch {
    return null;
  }
  const len = (plain[0] << 8) | plain[1];
  const pkcs8 = plain.slice(2, 2 + len);
  const seed = plain.slice(2 + len);
  if (seed.length !== SEED_BYTES) return null;
  let bin = "";
  for (const b of pkcs8) bin += String.fromCharCode(b);
  return { sign: btoa(bin), seed: Array.from(seed, (b) => b.toString(16).padStart(2, "0")).join("") };
}
