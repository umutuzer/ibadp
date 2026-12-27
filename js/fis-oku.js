// Sipariş ekran görüntüsünü cihazın içinde okur. Görsel hiçbir sunucuya gönderilmez.

const KOK = new URL('../vendor/tesseract/', import.meta.url).href;
let isciSozu = null;
let dinleyici = () => {};

function isci() {
  isciSozu ??= (async () => {
    const { default: Tesseract } = await import('../vendor/tesseract/tesseract.esm.min.js');
    const w = await Tesseract.createWorker('tur', 1, {
      workerPath: `${KOK}worker.min.js`, corePath: KOK, langPath: KOK, workerBlobURL: false,
      logger: (m) => dinleyici(m.status === 'recognizing text' ? m.progress : 0),
    });
    await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
    return w;
  })().catch((e) => { isciSozu = null; throw e; });
  return isciSozu;
}

/** Görseli gri tona çevirir, koyu temayı ters çevirir, küçükse büyütür. */
async function hazirla(dosya) {
  const resim = await createImageBitmap(dosya);
  const olcek = Math.min(Math.max(1500 / resim.width, 1), 3, 9000 / resim.height);
  const t = document.createElement('canvas');
  t.width = Math.round(resim.width * olcek);
  t.height = Math.round(resim.height * olcek);
  const c = t.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high';
  c.drawImage(resim, 0, 0, t.width, t.height);
  const d = c.getImageData(0, 0, t.width, t.height);
  const p = d.data;
  let toplam = 0;
  for (let i = 0; i < p.length; i += 4) {
    const g = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
    p[i] = g;
    toplam += g;
  }
  const koyu = toplam / (p.length / 4) < 115;
  for (let i = 0; i < p.length; i += 4) {
    const g = koyu ? 255 - p[i] : p[i];
    p[i] = p[i + 1] = p[i + 2] = Math.max(0, Math.min(255, (g - 128) * 1.25 + 140));
    p[i + 3] = 255;
  }
  c.putImageData(d, 0, 0);
  return t;
}

// ₺ işareti OCR'da çoğunlukla 1, 4, 6 ya da 8 sanılır ve fiyatı bozar. Bu yüzden her
// tutarın çevresindeki şekiller ayrı ayrı ₺ kalıbıyla karşılaştırılır, bulunan işaret
// silinir ve rakamlar tek başına yeniden okunur.
const EN = 16, BOY = 24;
let kaliplar = null;

function kucult(maske, w, x0, y0, x1, y1) {
  const v = new Float32Array(EN * BOY);
  const gx = (x1 - x0) / EN, gy = (y1 - y0) / BOY;
  for (let j = 0; j < BOY; j++) for (let i = 0; i < EN; i++) {
    let t = 0, n = 0;
    for (let y = Math.floor(y0 + j * gy); y < Math.max(y0 + (j + 1) * gy, Math.floor(y0 + j * gy) + 1); y++)
      for (let x = Math.floor(x0 + i * gx); x < Math.max(x0 + (i + 1) * gx, Math.floor(x0 + i * gx) + 1); x++) { t += maske[y * w + x]; n++; }
    v[j * EN + i] = t / n;
  }
  const ort = v.reduce((a, c) => a + c, 0) / v.length;
  let boy = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= ort; boy += v[i] * v[i]; }
  boy = Math.sqrt(boy) || 1;
  return v.map((x) => x / boy);
}

function parcalar(maske, w, h) {
  const gorulen = new Uint8Array(w * h);
  const sonuc = [];
  for (let b = 0; b < w * h; b++) {
    if (!maske[b] || gorulen[b]) continue;
    const yigin = [b], nokta = [];
    gorulen[b] = 1;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (yigin.length) {
      const n = yigin.pop(), x = n % w, y = (n / w) | 0;
      nokta.push(n);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, m = Y * w + X;
        if (X >= 0 && Y >= 0 && X < w && Y < h && maske[m] && !gorulen[m]) { gorulen[m] = 1; yigin.push(m); }
      }
    }
    sonuc.push({ x0, y0, x1, y1, nokta });
  }
  return sonuc.sort((a, c) => a.x0 - c.x0);
}

function kalipHazirla() {
  const t = document.createElement('canvas');
  t.width = 90; t.height = 100;
  const c = t.getContext('2d', { willReadFrequently: true });
  const liste = [];
  for (const yazi of ['system-ui', 'Roboto', 'Arial', 'Barlow Semi Condensed', 'sans-serif']) for (const kalin of [400, 700]) {
    for (const harf of '₺0123456789tTLlbdeEFfikP%') {
      c.fillStyle = '#fff'; c.fillRect(0, 0, 90, 100);
      c.fillStyle = '#000'; c.font = `${kalin} 64px "${yazi}", ${yazi}, sans-serif`;
      c.fillText(harf, 14, 74);
      const d = c.getImageData(0, 0, 90, 100).data;
      const m = new Uint8Array(9000);
      for (let i = 0; i < 9000; i++) m[i] = d[i * 4] < 128 ? 1 : 0;
      const p = parcalar(m, 90, 100).sort((a, b) => b.nokta.length - a.nokta.length)[0];
      if (p) liste.push({ harf, oran: (p.x1 - p.x0) / (p.y1 - p.y0), v: kucult(m, 90, p.x0, p.y0, p.x1, p.y1) });
    }
  }
  return liste;
}

function liraMi(maske, w, p) {
  kaliplar ??= kalipHazirla();
  const v = kucult(maske, w, p.x0, p.y0, p.x1, p.y1);
  const oran = (p.x1 - p.x0) / (p.y1 - p.y0);
  let lira = 0, diger = 0;
  for (const k of kaliplar) {
    if (Math.abs(k.oran - oran) > 0.35) continue;
    let b = 0;
    for (let i = 0; i < v.length; i++) b += v[i] * k.v[i];
    if (k.harf === '₺') lira = Math.max(lira, b); else diger = Math.max(diger, b);
  }
  return lira > 0.6 && lira > diger;
}

const SAYI = /\d/g;
async function tutarlariDuzelt(w, tuval, kelimeler) {
  const c = tuval.getContext('2d', { willReadFrequently: true });
  const tutarGibi = (k) => {
    const rakam = (k.metin.match(SAYI) || []).length;
    return rakam >= 2 && rakam >= k.metin.replace(/[.,\s]|TL/gi, '').length * 0.5;
  };
  const kalan = kelimeler.filter((k) => !tutarGibi(k));
  const okunacak = [];
  for (const k of kelimeler.filter(tutarGibi)) {
    const boy = k.y1 - k.y0;
    const X = Math.max(0, Math.floor(k.x0 - 1.7 * boy)), Y = Math.max(0, Math.floor(k.y0 - 0.3 * boy));
    const W = Math.min(tuval.width - X, Math.ceil(k.x1 - k.x0 + 3.4 * boy)), H = Math.min(tuval.height - Y, Math.ceil(1.6 * boy));
    const g = c.getImageData(X, Y, W, H);
    const maske = new Uint8Array(W * H);
    let enAz = 255, enCok = 0;
    for (let i = 0; i < maske.length; i++) { enAz = Math.min(enAz, g.data[i * 4]); enCok = Math.max(enCok, g.data[i * 4]); }
    const esik = (enAz + enCok) / 2;
    for (let i = 0; i < maske.length; i++) maske[i] = g.data[i * 4] < esik ? 1 : 0;
    let lira = false;
    for (const p of parcalar(maske, W, H)) {
      if (p.y1 - p.y0 < 0.5 * boy || !liraMi(maske, W, p)) continue;
      lira = true;
      const cx = X + p.x0 - 2, cy = Y + p.y0 - 2, cw = p.x1 - p.x0 + 4;
      c.fillStyle = '#fff';
      c.fillRect(cx, cy, cw, p.y1 - p.y0 + 4);
      for (let i = kalan.length - 1; i >= 0; i--) {
        const o = kalan[i], ox = (o.x0 + o.x1) / 2, oy = (o.y0 + o.y1) / 2;
        if (o.metin.length <= 2 && ox > cx && ox < cx + cw && oy > cy && oy < cy + p.y1 - p.y0 + 4) kalan.splice(i, 1);
      }
      if (cx + cw / 2 < (k.x0 + k.x1) / 2) k.x0 = Math.max(k.x0, cx + cw); else k.x1 = Math.min(k.x1, cx);
    }
    okunacak.push({ k, lira, boy });
  }
  await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789.,-xX' });
  for (const { k, lira, boy } of okunacak) {
    if (lira) {
      const pay = Math.round(boy * 0.35);
      const rectangle = { left: Math.max(0, Math.round(k.x0 - 4)), top: Math.max(0, Math.round(k.y0 - pay)), width: Math.round(k.x1 - k.x0 + 8), height: Math.round(boy + 2 * pay) };
      const { data } = await w.recognize(tuval, { rectangle });
      const yeni = data.text.replace(/\s/g, '');
      if ((yeni.match(SAYI) || []).length) k.metin = yeni.startsWith('-') ? `-₺${yeni.slice(1)}` : `₺${yeni}`;
    }
    kalan.push(k);
  }
  await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
  return kalan;
}

/** bilinen: daha önce sipariş verilen yerler; görselde geçiyorsa ilk sırada önerilir. */
export async function fisOku(dosya, ilerleme = () => {}, bilinen = []) {
  const [w, tuval] = await Promise.all([isci(), hazirla(dosya)]);
  dinleyici = ilerleme;
  const { data } = await w.recognize(tuval);
  dinleyici = () => {};
  const kelimeler = data.words.filter((k) => k.text.trim() && (k.confidence > 20 || /\d.*\d|^TL$/.test(k.text)))
    .map((k) => ({ metin: k.text.trim(), ...k.bbox }));
  const liste = satirlar(await tutarlariDuzelt(w, tuval, kelimeler));
  return { ...ayristir(liste, bilinen), satirlar: liste.map((s) => s.metin) };
}

/** Kelimeleri konumlarına göre satırlara dizer. */
export function satirlar(kelimeler) {
  const liste = [];
  for (const k of [...kelimeler].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const orta = (k.y0 + k.y1) / 2;
    const son = liste.at(-1);
    if (son && orta - son.orta < 0.55 * Math.max(son.boy, k.y1 - k.y0)) {
      son.k.push(k);
      son.orta = son.k.reduce((t, x) => t + (x.y0 + x.y1) / 2, 0) / son.k.length;
      son.boy = Math.max(son.boy, k.y1 - k.y0);
    } else liste.push({ k: [k], orta, boy: k.y1 - k.y0 });
  }
  return liste.map((s) => {
    s.k.sort((a, b) => a.x0 - b.x0);
    // Satırın sol sütunu: büyük bir boşluktan sonra gelen (ör. ürün fotoğrafından okunan) parçalar girmez.
    let n = 1;
    while (n < s.k.length && s.k[n].x0 - s.k[n - 1].x1 < 2.2 * s.boy) n++;
    const birlestir = (d) => d.map((x) => x.metin).join(' ').replace(/(\d\s?)(?:17L|7L|TI|T1|Tl)(?=\s|$)/g, '$1TL').replace(/(\d[.,]) (\d{2})(?![\d:.,])/g, '$1$2');
    return { metin: birlestir(s.k), sol: birlestir(s.k.slice(0, n)), y: s.orta, boy: s.boy, x: s.k[0].x0 };
  });
}

const kucuk = (s) => s.toLocaleLowerCase('tr');
const TUTAR = /([-−–]\s?)?(?:₺\s?)?(?<![\d.,])(\d{1,3}(?:[.\s]\d{3})+[.,]\d{2}|\d+[.,]\d{2})(?![.,:]?\d)(?:\s?(?:₺|TL)(?!\p{L}))?/giu;
const TAM_TUTAR = /([-−–]\s?)?(?:₺\s?(\d{1,3}(?:\.\d{3})+|\d+)|(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+)\s?(?:₺|TL)(?!\p{L}))/giu;

const TOPLAM = [
  /genel toplam|grand total|order total|amount paid|ödenecek|ödenen|toplam tutar|sipariş tutarı|sipariş toplamı/,
  /^\W*(?:toplam|total|top\b)(?!.*(indirim|kazanç|ürün))/,
];
const ARA = /ara toplam|subtotal|sub total|sepet tutarı|sepet toplamı|ürün(ler)? toplamı|ürün tutarı/;
const EK = /teslimat|delivery|service fee|discount|\btip\b|taşıma|kurye|gönderim|getirme|servis|hizmet bedeli|poşet|paketleme|bahşiş|indirim|kupon|kampanya|promosyon|kazan(ç|c|dı)|puan/;
const GURULTU = /siparişiniz|\bvkn\b|vergi|\btarih\b|\bsaat\b|\bfiş no|teşekkür|sipariş (no|numara|detay|özet|bilgi|durum|tarih)|siparişi?m\b|siparişlerim|teslim edil|edilmiştir|teslim sür|^\W*teslimat( no)?\s*:|adres|min(imum)?\.? (sepet|tutar)|kredi kart|banka kart|ödeme|\*{2,}|tekrarla|tekrar sipariş|değerlendir|yardım|destek|fatura|not:|sepetim|sepete|kdv|telefon|mahallesi|\bmah\b|\bsok\b|\bcad\b/;

const AYLAR = /\d{1,2} (ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)/;

const BASLIK = /^(geçmiş sipariş(ler)?|your order|order details|ürün(ler)?( adı)?|adet|tutar|fiyat|miktar|açıklama|birim fiyat|item|price|sepet|sipariş detay\w*|(ürün|adet|tutar|fiyat|birim|miktar|açıklama|\s)+)$/;
const harfSayisi = (s) => (s.match(/\p{L}/gu) || []).length;

const TARIH_SAAT = /\b\d{1,2}[:]\d{2}\b|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b|\b20[2-4]\d,?(?=\s|$)/g;
const tarihsiz = (s) => s.replace(TARIH_SAAT, (m) => ' '.repeat(m.length));

function tutarlar(ham) {
  const metin = tarihsiz(ham);
  const bul = (re, al) => [...metin.matchAll(re)].map((m) => {
    const temiz = al(m).replace(/\s/g, '');
    const o = temiz.match(/^(.*?)[.,](\d{2})$/);
    const k = o ? Number(o[1].replace(/[.,]/g, '')) * 100 + Number(o[2]) : Number(temiz.replace(/\./g, '')) * 100;
    return { kurus: m[1] ? -k : k, bas: m.index, son: m.index + m[0].length };
  });
  const kuruslu = bul(TUTAR, (m) => m[2]);
  return kuruslu.length ? kuruslu : bul(TAM_TUTAR, (m) => m[2] || m[3]);
}

/** Baştaki/sondaki işaretleri atar, adedi "2x Lahmacun" biçimine getirir. */
export function adDuzelt(ham) {
  let s = ham.replace(/[|_~«»"“”<>{}[\]\\=]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[^\p{L}\d(]+|[^\p{L}\d)%.]+$/gu, '');
  let adet = null;
  s = s.replace(/^(\d{1,2})\s?(?:[xX×]|adet)\s?(?=\S)/u, (_, n) => { adet = Number(n); return ''; });
  if (adet === null) s = s.replace(/\s\(?(?:[xX×]\s?(\d{1,2})|(\d{1,2})\s?(?:[xX×]|adet))\)?$/u, (_, a, b) => { adet = Number(a || b); return ''; });
  if (adet === null) s = s.replace(/^(\d{1,2})\s(?=\p{L}{3})/u, (_, n) => { adet = Number(n); return ''; });
  s = s.trim();
  return adet > 1 ? `${adet}x ${s}` : s;
}

/** Bir fiyatın adı olabilecek yazılar, en olasısı başta. Ekran düzeni varsaymaz; yakınlık, hiza, boy ve biçime bakar. */
function adAdaylari(s, oncesi, satirlar_) {
  const sonuc = [];
  const ekle = (ham, y, puan) => {
    let p = puan;
    const ad = adDuzelt(ham);
    const harf = harfSayisi(ad);
    if (harf < 3 || GURULTU.test(kucuk(ad)) || BASLIK.test(kucuk(ad)) || AYLAR.test(kucuk(ham))) return;
    if (harf < ad.replace(/\s/g, '').length * 0.6) p -= 25;
    if (/^\p{Ll}/u.test(ad)) p -= 15;
    if (/[.!?]$/.test(ham.trim()) || ad.split(' ').length > 7) p -= 25;
    if (/,/.test(ad) || /^(ekstra|seçim|içecek|sos|not|\+)/i.test(ad)) p -= 14;
    if (/^\W*\d{1,2}\s?[xX×]?\s/.test(ham)) p += 12;
    if (harf < 4) p -= 15;
    sonuc.push({ ad, y, puan: p });
  };
  if (harfSayisi(oncesi) >= 3) ekle(oncesi, s.y, 110);
  const yalnizAdet = harfSayisi(oncesi) < 3 && oncesi.match(/^\W*(\d{1,2})\s?[xX×]?\W*$/);
  const yakin = satirlar_.filter((b) => Math.abs(s.y - b.y) < 13 * Math.max(b.boy, s.boy));
  const enBoy = Math.max(1, ...yakin.map((b) => b.boy));
  yakin.forEach((b, n) => {
    const ust = n === 0 || b.y - yakin[n - 1].y > 3.2 * b.boy;
    ekle(`${yalnizAdet ? `${yalnizAdet[1]}x ` : ''}${b.sol ?? b.metin}`, b.y,
      38 + 16 * (b.boy / enBoy) + (ust ? 14 : 0) + (Math.abs(b.x - s.x) < 1.3 * s.boy ? 8 : 0) - (Math.abs(s.y - b.y) / Math.max(b.boy, s.boy)) * 3);
  });
  return sonuc.sort((a, b) => b.puan - a.puan);
}

export function ayristir(liste, bilinen = []) {
  const kalemler = [];
  let bekleyen = [];
  let toplam = null, toplamGucu = 9, araToplam = null, ekler = 0;
  let bekleyenEtiket = null;
  let ilkKalemY = Infinity;
  let toplamdanOnce = 0;

  for (const s of liste) {
    const k = kucuk(s.metin);
    const t = tutarlar(s.metin);
    const guc = TOPLAM.findIndex((r) => r.test(k));
    const ara = ARA.test(k);
    const ek = EK.test(k);
    const etiketli = ara || guc >= 0 || ek;

    if (!t.length) {
      // Tarih satırı başlık bölümünü ürünlerden ayırır.
      if (AYLAR.test(k) || /\b\d{1,2}[./]\d{1,2}[./]20\d{2}\b/.test(k)) { bekleyen = []; continue; }
      if (etiketli) { bekleyenEtiket = { ara, guc, ek, eksi: /indirim|discount|kupon|kampanya|promosyon|kazan|puan/.test(k), y: s.y, boy: s.boy }; bekleyen = []; }
      else if (harfSayisi(s.metin) >= 2 && !GURULTU.test(k)) bekleyen.push(s);
      continue;
    }

    const tutar = t.at(-1).kurus;
    let etiket = etiketli ? { ara, guc, ek } : null;
    const oncesi = s.metin.slice(0, t[0].bas);
    if (!etiket && harfSayisi(oncesi) < 3 && bekleyenEtiket && s.y - bekleyenEtiket.y < 2.5 * Math.max(s.boy, bekleyenEtiket.boy)) etiket = bekleyenEtiket;
    bekleyenEtiket = null;

    if (etiket) {
      if (etiket.ara) araToplam = tutar;
      else if (etiket.ek && etiket.guc < 0) ekler += /indirim|discount|kupon|kampanya|promosyon|kazan|puan/.test(kucuk(s.metin)) || etiket.eksi ? -Math.abs(tutar) : tutar;
      else if (etiket.guc >= 0 && !etiket.ek && tutar > 0 && etiket.guc <= toplamGucu) { toplam = tutar; toplamGucu = etiket.guc; toplamdanOnce = kalemler.length; }
      bekleyen = [];
      continue;
    }
    if (GURULTU.test(k) || tutar <= 0) { bekleyen = []; continue; }

    const adetli = oncesi.match(/(?:adet|miktar|qty)\s*[:.]?\s*(\d{1,2})\b/i);
    const adet = adetli ? Number(adetli[1]) : 0;
    const adaylar = adAdaylari(s, adetli ? '' : oncesi, bekleyen);
    bekleyen = [];
    // Toplam ürünlerin altındaysa sonrası ürün değildir; üstündeyse (sipariş özeti) ürünler sonra gelir.
    if (toplam !== null && toplamdanOnce) continue;
    ilkKalemY = Math.min(ilkKalemY, adaylar[0]?.y ?? s.y);
    kalemler.push({ adaylar, fiyat: tutar, adet, y: s.y, boy: s.boy });
  }

  // Ad fiyatın altında da yazabilir: her fiyatın altındaki yazı üstündekinden belirgin yakınsa düzen öyledir.
  const yazi = (s) => { const k = kucuk(s.metin); return !tutarlar(s.metin).length && harfSayisi(s.metin) >= 3 && ![...TOPLAM, ARA, EK, GURULTU, AYLAR].some((r) => r.test(k)); };
  kalemler.forEach((k, n) => {
    const son = kalemler[n + 1]?.y ?? k.y + 7 * k.boy;
    const alt = liste.filter((s) => s.y > k.y && s.y < son && yazi(s));
    const ust = liste.filter((s) => s.y < k.y && yazi(s)).at(-1);
    k.altAday = adAdaylari(k, '', alt);
    k.altYakin = k.altAday.length > 0 && !k.adet && !(k.adaylar[0]?.y === k.y) && alt[0].y - k.y < 0.75 * (ust ? k.y - ust.y : Infinity);
  });
  const altta = kalemler.length > 0 && kalemler.every((k) => k.altYakin);
  for (const k of kalemler) {
    if (altta || !k.adaylar.length) k.adaylar = k.altAday || [];
    const adlar = [...new Set(k.adaylar.map((a) => a.ad))].map((ad) => (k.adet > 1 && !/^\d+x /.test(ad) ? `${k.adet}x ${ad}` : ad));
    k.ad = adlar[0] || 'Ürün';
    k.adaylar = adlar.slice(1, 4);
    delete k.altAday; delete k.altYakin; delete k.y; delete k.boy;
  }

  // Bazı uygulamalar "Adet: 2" yanında tek ürünün fiyatını yazar. Yazılanlar toplama yetmiyor,
  // adetle çarpınca yetiyorsa fiyatlar adet başınadır.
  const carpimli = kalemler.reduce((a, b) => a + b.fiyat * Math.max(1, b.adet), 0);
  const birim = toplam !== null && !ekler && araToplam === null && carpimli >= toplam && kalemler.reduce((a, b) => a + b.fiyat, 0) < toplam;
  for (const k of kalemler) { if (birim) k.fiyat *= Math.max(1, k.adet); delete k.adet; }

  const urunToplami = kalemler.reduce((a, b) => a + b.fiyat, 0);
  // Sağlama: ürünler ara toplamı, ürünler ile ek ücretler de fişin toplamını vermeli.
  const tutarsiz = araToplam !== null ? araToplam !== urunToplami : toplam !== null && toplam !== urunToplami + ekler;
  const yerler = yerAdaylari(liste, ilkKalemY, kalemler, bilinen);
  return { yer: yerler[0] || '', yerler, kalemler, toplam: toplam ?? araToplam ?? urunToplami, toplamOkundu: toplam !== null, tutarsiz: tutarsiz && !birim, birim, tarih: tarihBul(liste) };
}

const AY_ADLARI = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
function tarihBul(liste) {
  for (const s of liste) {
    const a = kucuk(s.metin).match(new RegExp(`\\b(\\d{1,2}) (${AY_ADLARI.join('|')}) (20\\d{2})`));
    const b = s.metin.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/);
    const [g, ay, y] = a ? [a[1], AY_ADLARI.indexOf(a[2]) + 1, a[3]] : b ? [b[1], Number(b[2]), b[3]] : [];
    if (ay >= 1 && ay <= 12 && g >= 1 && g <= 31) return `${y}-${String(ay).padStart(2, '0')}-${String(g).padStart(2, '0')}`;
  }
  return '';
}

const ZINCIRLER = ['Burger King', "McDonald's", 'KFC', 'Popeyes', "Domino's Pizza", 'Pizza Hut', 'Little Caesars', 'Sbarro', 'Papa Johns', "Arby's", 'Subway',
  'Usta Dönerci', 'Usta Pideci', 'Bereket Döner', 'Baydöner', 'Köfteci Yusuf', 'Köfteci Ramiz', 'Çiğköftem', 'Komagene', 'Oses Çiğköfte', 'Tavuk Dünyası', 'Maydonoz Döner',
  'Pidem', 'HD İskender', 'Simit Sarayı', 'Starbucks', 'Kahve Dünyası', 'Espresso Lab', 'Mado', 'Terra Pizza', 'Pasaport Pizza', 'Zula', 'Migros', 'CarrefourSA', 'A101', 'BİM', 'ŞOK'];
const UYGULAMALAR = [['yemeksepeti', 'Yemeksepeti'], ['getir', 'Getir'], ['trendyol', 'Trendyol']];
const YER_SOZU = /döner|dürüm|pizza|burger|kebap|kebab|cafe|kafe|coffee|kahve|restoran|restaurant|lokanta|market|pide|lahmacun|fırın|mutfa|köfte|büfe|pasta(ne|cı)|tatlı|ocakbaşı|çiğ ?köfte|sushi|tavuk|balık|börek|usta|şef|sofra|steak|grill/;
const YER_DEGIL = /^(geçmiş sipariş(ler)?|your order|order details|geri|kapat|sipariş(im|ler)?|ürünler|ürün|sepet|detay(lar)?|özet|ev|iş|tümü|kaydet|paylaş|harita|bugün|dün|teslimat|restoran|market|iptal|durum|onay(landı)?|toplam|not|menü|ara)$|hazırlan|yolda|yola çık|ulaş|tamamlan|onaylan|alındı|tahmini|dakika|\bdk\b|\bkm\b|afiyet|teşekkür|değerlendir|puanla|yorum|favori|takip|iletişim|canlı|sipariş(i|in)?\b|turkcell|vodafone|telekom|\blte\b|\b[45]g\b|https?|www\.|\.com|\bno\b ?:|\bkat\b|daire|apt|sitesi/;
const sade = (s) => kucuk(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '');

/** Siparişin verildiği yer için en olası dört ad, en güçlüsü başta. */
function yerAdaylari(liste, ilkKalemY, kalemler, bilinen) {
  const urunler = new Set(kalemler.map((k) => sade(k.ad.replace(/^\d+x /, ''))));
  const puanlar = new Map();
  const ekle = (ad, puan) => {
    const s = sade(ad);
    if (s.length < 2) return;
    const v = puanlar.get(s);
    if (!v || v.puan < puan) puanlar.set(s, { ad, puan });
  };
  const ust = liste.filter((s) => s.y < ilkKalemY);
  const enBoy = Math.max(1, ...ust.filter((s) => harfSayisi(s.metin) >= 3).map((s) => s.boy));
  for (const s of liste) {
    const etiketli = s.metin.match(/^\W*(?:restoran|mağaza|satıcı|işletme|market|şube)(?: adı)?\s*:\s*(.+)$/i);
    if (etiketli && harfSayisi(etiketli[1]) >= 2) return [temizYer(etiketli[1])];
  }
  for (const s of liste) {
    const duz = sade(s.metin);
    const yukarida = s.y < ilkKalemY;
    const urunMu = tutarlar(s.metin).length > 0 || urunler.has(sade(adDuzelt(s.metin).replace(/^\d+x /, '')));
    if (!urunMu) {
      for (const b of bilinen) if (sade(b).length >= 3 && duz.includes(sade(b))) ekle(b, 100);
      for (const z of ZINCIRLER) if (sade(z).length >= 4 ? duz.includes(sade(z)) : duz === sade(z)) ekle(yukarida && duz.length < sade(z).length + 22 && !YER_DEGIL.test(kucuk(s.metin)) ? temizYer(s.metin) : z, 80);
      for (const [u, ad] of UYGULAMALAR) if (duz.includes(u)) ekle(ad, 5);
    }
    const ad = temizYer(s.metin);
    const k = kucuk(ad);
    if (urunMu || harfSayisi(ad) < 3 || ad.length > 48 || GURULTU.test(k) || EK.test(k) || YER_DEGIL.test(k) || AYLAR.test(kucuk(s.metin)) || TOPLAM.some((r) => r.test(k)) || ARA.test(k)) continue;
    if (UYGULAMALAR.some(([u]) => sade(ad).startsWith(u) && sade(ad).length < u.length + 8)) continue;
    if (!yukarida) { if (YER_SOZU.test(k) && kalemler.length && s.boy >= 0.9 * enBoy) ekle(ad, 12); continue; }
    const uzaklik = ilkKalemY === Infinity ? 0 : (ilkKalemY - s.y) / ilkKalemY;
    ekle(ad, 20 + 25 * (s.boy / enBoy) + (YER_SOZU.test(k) ? 22 : 0) + 6 * (1 - uzaklik) - (ad.split(' ').length > 5 ? 12 : 0) - (/[,;]/.test(ad) ? 14 : 0));
  }
  return [...puanlar.values()].sort((a, b) => b.puan - a.puan).slice(0, 4).map((v) => v.ad);
}

/** Baştaki geri oku, sondaki puan ve ok gibi ekleri atar. */
function temizYer(metin) {
  return adDuzelt(tarihsiz(metin).replace(/^\s*[<‹←>xX×]\s+/, '').replace(/\s*[(]?\b\d[.,]\d\b.*$/, '').replace(/\s+[>›»→]\s*$/, '')).slice(0, 60);
}
