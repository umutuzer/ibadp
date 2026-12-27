// Para, pay ve IBAN hesapları. Tutarlar her yerde kuruş cinsinden tam sayıdır.

const bicim = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const para = (kurus) => bicim.format(kurus / 100);

/** "1.234,50", "1234.5", "₺250" gibi yazımları kuruşa çevirir; anlaşılmazsa null. */
export function kurusOku(metin) {
  let s = String(metin ?? '').replace(/[^\d.,-]/g, '');
  const eksi = s.startsWith('-');
  s = s.replace(/-/g, '');
  if (!/\d/.test(s)) return null;
  const m = s.match(/^(.*?)[.,](\d{1,2})$/);
  const tam = (m ? m[1] : s).replace(/[.,]/g, '') || '0';
  const kesir = m ? m[2].padEnd(2, '0') : '00';
  const k = Number(tam) * 100 + Number(kesir);
  return eksi ? -k : k;
}

export const kalemToplami = (kalemler) => kalemler.reduce((t, k) => t + (k.fiyat || 0), 0);

/**
 * Kişi başı payları hesaplar. Ürünler, seçilen kişilere eşit bölünür. Fişin toplamı ile
 * ürünlerin toplamı arasındaki fark (teslimat, servis, indirim) herkesin sipariş tutarına
 * göre ya da eşit dağıtılır. Kuruşlar toplam tam tutacak biçimde yuvarlanır.
 */
export function paylar(fis) {
  const ham = new Map();
  for (const k of fis.kalemler) {
    for (const id of k.kisiler) ham.set(id, (ham.get(id) || 0) + k.fiyat / k.kisiler.length);
  }
  const kisiler = [...ham.keys()];
  if (!kisiler.length) return [];
  const bolunen = [...ham.values()].reduce((a, b) => a + b, 0);
  const atanan = fis.kalemler.filter((k) => k.kisiler.length).length === fis.kalemler.length;
  const hedef = atanan ? fis.toplam : Math.round(bolunen);
  const fark = hedef - bolunen;
  const esit = (fis.bolme === 'esit' && fark > 0) || bolunen <= 0;
  const kesin = kisiler.map((id) => ham.get(id) + (esit ? fark / kisiler.length : (fark * ham.get(id)) / bolunen));
  const tam = kesin.map((x) => Math.floor(x + 1e-6));
  let kalan = hedef - tam.reduce((a, b) => a + b, 0);
  const sira = kesin.map((x, i) => [x - tam[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let i = 0; kalan > 0; i = (i + 1) % sira.length, kalan--) tam[sira[i][1]]++;
  return kisiler.map((id, i) => ({ id, tutar: tam[i] }));
}

/** Fişin sahibi kendi payını ödemiş sayılır; sıfır tutarlı paylar da kapalıdır. */
export const odendiMi = (fis, pay) => pay.id === fis.sahip || pay.tutar === 0 || Boolean(fis.odendi[pay.id]);
export const hepsiOdendi = (fis) => paylar(fis).every((p) => odendiMi(fis, p));

/** Askıdaki ödenmemiş paylar. haric: başlamış bir ödeme planının kapsadığı "fiş/kişi" anahtarları. */
export function acikPaylar(fisler, haric = new Set()) {
  return fisler.filter((f) => !f.bitti).flatMap((f) => paylar(f).filter((p) => !odendiMi(f, p) && !haric.has(`${f.id}/${p.id}`))
    .map((p) => ({ fis: f.id, borclu: p.id, alacakli: f.sahip, tutar: p.tutar })));
}

/**
 * Borçları en az sayıda havaleye indirir. Herkesin net durumu değişmez, yalnızca aradaki
 * ödemeler kalkar. Kendi içinde kapanan gruplar ne kadar çoksa havale o kadar azdır.
 */
export function sadelestir(acik) {
  const net = new Map();
  for (const p of acik) { net.set(p.borclu, (net.get(p.borclu) || 0) - p.tutar); net.set(p.alacakli, (net.get(p.alacakli) || 0) + p.tutar); }
  const k = [...net].filter(([, t]) => t).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const n = k.length;
  let gruplar = n ? [k] : [];
  if (n > 2 && n <= 12) {
    const top = new Array(1 << n).fill(0), en = new Array(1 << n).fill(0), once = new Array(1 << n).fill(-1);
    for (let m = 1; m < 1 << n; m++) {
      const b = 31 - Math.clz32(m & -m);
      top[m] = top[m & (m - 1)] + k[b][1];
      for (let j = 0; j < n; j++) if (m >> j & 1 && (once[m] < 0 || en[m ^ (1 << j)] > en[once[m]])) once[m] = m ^ (1 << j);
      en[m] = en[once[m]] + (top[m] === 0 ? 1 : 0);
    }
    gruplar = [];
    let grup = [];
    for (let m = (1 << n) - 1; m; m = once[m]) {
      if (top[m] === 0 && grup.length) { gruplar.push(grup); grup = []; }
      grup.push(k[Math.log2(m ^ once[m])]);
    }
    if (grup.length) gruplar.push(grup);
  }
  const sonuc = [];
  for (const g of gruplar) {
    const v = g.filter((x) => x[1] < 0).map(([id, t]) => ({ id, t: -t })), a = g.filter((x) => x[1] > 0).map(([id, t]) => ({ id, t }));
    while (v.length && a.length) {
      v.sort((x, y) => y.t - x.t); a.sort((x, y) => y.t - x.t);
      // Tutarı birebir tutan çift varsa önce o kapanır.
      let [x, y] = [v[0], a[0]];
      for (const q of v) { const e = a.find((z) => z.t === q.t); if (e) { [x, y] = [q, e]; break; } }
      const t = Math.min(x.t, y.t);
      sonuc.push({ borclu: x.id, alacakli: y.id, tutar: t });
      x.t -= t; y.t -= t;
      if (!x.t) v.splice(v.indexOf(x), 1);
      if (!y.t) a.splice(a.indexOf(y), 1);
    }
  }
  return sonuc.sort((x, y) => y.tutar - x.tutar);
}

/**
 * Askıdaki fişlerden kimin kime borçlu olduğu. Karşılıklı borçlar birbirinden düşülür:
 * her ikili için tek satır kalır. fisler, hesabı oluşturan payları işaretleriyle taşır.
 */
export function borclar(fisler, haric = new Set()) {
  const ikili = new Map();
  for (const f of fisler) {
    if (f.bitti) continue;
    for (const p of paylar(f)) {
      if (odendiMi(f, p) || haric.has(`${f.id}/${p.id}`)) continue;
      const [a, b] = [p.id, f.sahip].sort();
      const k = `${a}|${b}`;
      if (!ikili.has(k)) ikili.set(k, { a, b, net: 0, fisler: [] });
      const x = ikili.get(k);
      x.net += p.id === a ? p.tutar : -p.tutar;
      x.fisler.push({ id: f.id, yer: f.yer, borclu: p.id, tutar: p.tutar });
    }
  }
  return [...ikili.values()].map(({ a, b, net, fisler: l }) => ({ borclu: net >= 0 ? a : b, alacakli: net >= 0 ? b : a, tutar: Math.abs(net), fisler: l }))
    .sort((x, y) => y.tutar - x.tutar);
}

export const ibanTemizle = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const ibanYaz = (s) => ibanTemizle(s).replace(/(.{4})(?=.)/g, '$1 ');

/** Hata varsa açıklamasını, yoksa boş metin döndürür. */
export function ibanHatasi(s) {
  const i = ibanTemizle(s);
  if (!/^[A-Z]{2}\d{2}/.test(i)) return 'IBAN, TR ile başlamalı.';
  if (i.startsWith('TR') && i.length !== 26) return `TR IBAN'ı 26 karakter olur, bunda ${i.length} var.`;
  if (i.length < 15 || i.length > 34) return 'Bu uzunlukta bir IBAN yok.';
  let kalan = 0;
  for (const c of i.slice(4) + i.slice(0, 4)) {
    for (const r of parseInt(c, 36).toString()) kalan = (kalan * 10 + Number(r)) % 97;
  }
  return kalan === 1 ? '' : 'Bu IBAN doğrulanmıyor, bir hanesi yanlış olabilir.';
}

const BANKALAR = {
  '00010': 'Ziraat Bankası', '00012': 'Halkbank', '00015': 'VakıfBank', '00032': 'TEB', '00046': 'Akbank',
  '00059': 'Şekerbank', '00062': 'Garanti BBVA', '00064': 'İş Bankası', '00067': 'Yapı Kredi', '00099': 'ING',
  '00103': 'Fibabanka', '00111': 'QNB', '00123': 'HSBC', '00134': 'DenizBank', '00135': 'Anadolubank',
  '00146': 'Odeabank', '00203': 'Albaraka Türk', '00205': 'Kuveyt Türk', '00206': 'Türkiye Finans',
  '00209': 'Ziraat Katılım', '00210': 'Vakıf Katılım', '00211': 'Emlak Katılım',
};
export const banka = (iban) => (ibanTemizle(iban).startsWith('TR') ? BANKALAR[ibanTemizle(iban).slice(4, 9)] || '' : '');

// Türkçe ekler: Umut'a, Ayşe'ye, Umut'un, Ayşe'nin
function sonUnlu(ad) {
  const unluler = ad.toLocaleLowerCase('tr').match(/[aıoueiöü]/g);
  return unluler ? unluler.at(-1) : 'e';
}
const unluyleBiter = (ad) => /[aıoueiöü]$/.test(ad.toLocaleLowerCase('tr'));
export const kime = (ad) => `${ad}'${unluyleBiter(ad) ? 'y' : ''}${'aıou'.includes(sonUnlu(ad)) ? 'a' : 'e'}`;
export const kimin = (ad) =>
  `${ad}'${unluyleBiter(ad) ? 'n' : ''}${{ a: 'ın', ı: 'ın', o: 'un', u: 'un', e: 'in', i: 'in', ö: 'ün', ü: 'ün' }[sonUnlu(ad)]}`;
