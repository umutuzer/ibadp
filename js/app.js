import { Ortak, ErisimHatasi, erisimOku, erisimYaz, yeniAnahtar, yeniId, bosDurum, bosSohbet } from './veri.js?v=12';
import { para, kurusOku, kalemToplami, paylar, odendiMi, hepsiOdendi, borclar, acikPaylar, sadelestir, ibanTemizle, ibanYaz, ibanHatasi, banka, kime, kimin } from './para.js?v=12';
import qrcode from '../vendor/qrcode.js';

const RENKLER = ['pembe', 'sari', 'mavi', 'yesil', 'turuncu', 'lila', 'beyaz'];
const OTURUM = 'ibadp';
const kok = document.getElementById('uygulama');
const azHareket = matchMedia('(prefers-reduced-motion: reduce)').matches;

let ortak = null;
let sohbet = null;
let gorunum = 'aski';
let depoKisi = null;
let form = null;
const yeniCizgi = new Set();   // az önce ödenenler: kalem çizgisi bir kez canlanır
const kopan = new Set();       // az önce tamamlananlar: askıdan düşerken görünür
let onceki = null;

// ---------- küçük yardımcılar ----------
function h(etiket, ozellik, ...cocuk) {
  const e = document.createElement(etiket);
  for (const [a, d] of Object.entries(ozellik || {})) {
    if (d === undefined || d === null || d === false) continue;
    if (a.startsWith('on')) e.addEventListener(a.slice(2), d);
    else if (a === 'class') e.className = d;
    else if (a in e && a !== 'list' && a !== 'form') e[a] = d;
    else e.setAttribute(a, d === true ? '' : d);
  }
  e.append(...cocuk.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}
const svg = (etiket, ozellik, ...cocuk) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', etiket);
  for (const [a, d] of Object.entries(ozellik)) e.setAttribute(a, d);
  e.append(...cocuk);
  return e;
};
const sakla = { oku: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, yaz: (k, d) => { try { localStorage.setItem(k, d); } catch { /* gizli sekme */ } } };
const oturum = { oku: () => { try { return sessionStorage.getItem(OTURUM); } catch { return null; } }, yaz: (d) => { try { sessionStorage.setItem(OTURUM, d); } catch { /* gizli sekme */ } } };

let bildirimSaati;
function bildir(metin, hata = false) {
  const b = document.getElementById('bildirim');
  b.textContent = metin;
  b.className = hata ? 'acik hata' : 'acik';
  // Üst katmana alınır ki açık pencerenin arkasında kalmasın.
  if (b.showPopover) { b.popover = 'manual'; if (b.matches(':popover-open')) b.hidePopover(); b.showPopover(); }
  clearTimeout(bildirimSaati);
  bildirimSaati = setTimeout(() => { b.className = ''; if (b.hidePopover && b.matches(':popover-open')) b.hidePopover(); }, hata ? 6000 : 3200);
}
async function kopyala(metin, ne) {
  try { await navigator.clipboard.writeText(metin); bildir(`${ne} kopyalandı`); }
  catch { bildir('Kopyalanamadı, basılı tutup elle kopyala.', true); }
}
const hataMetni = (e, kurarken) => (kurarken && e.message === 'token' ? 'GitHub bu token\'ı kabul etmedi. Tamamını kopyaladığından emin ol.' : {
  token: 'Bu QR artık geçerli değil. GitHub token\'ının süresi dolmuş ya da silinmiş.',
  yetki: 'Token bu depoya yazamıyor. "Contents: Read and write" iznini kontrol et.',
  repo: 'Kayıt deposu bulunamadı. Adını ve token\'ın bu depoyu gördüğünü kontrol et.',
  'eski-qr': 'Bu QR değiştirilmiş. Yenisini iste.',
}[e.message] || (e instanceof TypeError ? 'İnternete bağlanılamadı.' : e.message));

const kaydet = (fn, tamam) => ortak.degistir(fn).then(() => tamam && bildir(tamam), (e) => {
  bildir(`Kaydedilmedi. ${hataMetni(e)}`, true);
  throw e;
});

function pencere(baslik, ...icerik) {
  const d = h('dialog', { class: 'pencere', 'aria-label': baslik, onclose: () => d.remove(), onclick: (e) => { if (e.target === d) d.close(); } },
    h('div', { class: 'pencere-ic' },
      h('header', {}, h('h2', {}, baslik), h('button', { class: 'kapat', type: 'button', 'aria-label': 'Kapat', onclick: () => d.close() }, '✕')),
      ...icerik));
  document.body.append(d);
  d.showModal();
  return d;
}

const tarihYaz = (t) => new Date(`${t}T12:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
const kisaTarih = (t) => new Date(`${t}T12:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
const bugun = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

const durum = () => ortak.durum;
const kisiBul = (d, id) => d.kisiler.find((k) => k.id === id) || { id, ad: 'Silinmiş kişi', iban: '', renk: 'beyaz' };
const aktifKisiler = (d) => d.kisiler.filter((k) => !k.silindi);
const benId = () => { const id = sakla.oku('ibadp-ben'); return id && ortak?.durum?.kisiler.some((k) => k.id === id && !k.silindi) ? id : null; };

// ---------- fiş ----------
function odemeCizgisi(canli) {
  return h('span', { class: canli && !azHareket ? 'cizgi canli' : 'cizgi', 'aria-hidden': 'true' });
}

function fisKagidi(d, fis) {
  const sahip = kisiBul(d, fis.sahip);
  const ben = benId();
  const pay = paylar(fis).sort((a, b) => (b.id === ben) - (a.id === ben) || (a.id === fis.sahip) - (b.id === fis.sahip));
  const fark = fis.toplam - kalemToplami(fis.kalemler);
  return h('article', { class: `fis ${sahip.renk}`, 'aria-label': `${fis.yer}, ${para(fis.toplam)} TL` },
    h('div', { class: 'kagit' },
      h('h3', {}, fis.yer),
      h('p', { class: 'ust-bilgi' }, tarihYaz(fis.tarih)),
      h('p', { class: 'ust-bilgi' }, 'Ödeyen: ', h('b', {}, sahip.ad)),
      sahip.iban && h('div', { class: 'fis-iban' },
        h('p', { class: 'iban' }, ibanYaz(sahip.iban)),
        h('p', {}, [sahip.hesapAdi, banka(sahip.iban)].filter(Boolean).join(', ')),
        h('button', { type: 'button', class: 'ikincil', onclick: () => kopyala(ibanTemizle(sahip.iban), 'IBAN') }, 'IBAN\'ı kopyala')),
      h('ul', { class: 'kalemler' }, fis.kalemler.map((k) => h('li', {},
        h('span', { class: 'satir' }, h('span', { class: 'ad' }, k.ad), h('span', { class: 'nokta' }), h('span', { class: 'tutar' }, para(k.fiyat))),
        h('span', { class: 'kimler' }, k.kisiler.length === pay.length && pay.length > 2 ? 'herkes' : k.kisiler.map((id) => kisiBul(d, id).ad).join(', ')))),
      fark !== 0 && h('li', {}, h('span', { class: 'satir' }, h('span', { class: 'ad' }, fark > 0 ? 'Teslimat ve servis' : 'İndirim ve teslimat'), h('span', { class: 'nokta' }), h('span', { class: 'tutar' }, para(fark))))),
      h('p', { class: 'satir toplam' }, h('span', { class: 'ad' }, 'Toplam'), h('span', { class: 'nokta' }), h('span', { class: 'tutar' }, `${para(fis.toplam)} TL`)),
      h('p', { class: 'odenecek' }, `${kime(sahip.ad)} ödenecek`),
      h('ul', { class: 'paylar' }, pay.map((p) => {
        const tamam = odendiMi(fis, p);
        const kendi = p.id === fis.sahip;
        const kisi = kisiBul(d, p.id);
        const canli = yeniCizgi.delete(`${fis.id}/${p.id}`);
        return h('li', {}, h('button', {
          type: 'button', class: `pay${tamam ? ' odendi' : ''}${p.id === ben && !tamam ? ' benim' : ''}`, disabled: kendi,
          'aria-label': `${kisi.ad}, ${para(p.tutar)} TL, ${kendi ? 'kendi payı' : tamam ? 'ödendi' : 'ödenmedi'}`,
          onclick: () => odemePenceresi(fis.id, p.id),
        }, h('span', { class: 'ad' }, p.id === ben ? `${kisi.ad} (sen)` : kisi.ad), h('span', { class: 'tutar' }, para(p.tutar)), tamam && odemeCizgisi(canli)));
      })),
      h('button', { type: 'button', class: 'duzenle', onclick: () => formuAc(fis) }, 'Düzenle')));
}

/** Askıdaki küçük fiş: kim ödedi, toplam ve kimin ne borcu var. Dokununca tamamı açılır. */
function kucukFis(d, fis) {
  const sahip = kisiBul(d, fis.sahip), ben = benId();
  const pay = paylar(fis).filter((p) => p.id !== fis.sahip).sort((a, b) => (b.id === ben) - (a.id === ben));
  return h('button', { type: 'button', class: `fis kucuk ${sahip.renk}`, 'aria-label': `${fis.yer}, ${para(fis.toplam)} TL, fişi aç`, onclick: () => buyukFis(fis.id) },
    h('span', { class: 'kagit' },
      h('strong', { class: 'yer' }, fis.yer),
      h('span', { class: 'ust-bilgi' }, `${sahip.ad} ödedi`),
      h('span', { class: 'kucuk-toplam' }, `${para(fis.toplam)} TL`),
      h('span', { class: 'paylar' }, pay.map((p) => {
        const tamam = odendiMi(fis, p);
        return h('span', { class: `kucuk-pay${tamam ? ' odendi' : ''}${p.id === ben && !tamam ? ' benim' : ''}` },
          h('span', { class: 'ad' }, kisiBul(d, p.id).ad), h('span', { class: 'tutar' }, para(p.tutar)), tamam && odemeCizgisi(yeniCizgi.delete(`${fis.id}/${p.id}`)));
      }))));
}

function buyukFis(id) {
  const d = durum();
  const f = d.fisler.find((x) => x.id === id);
  if (!f) return;
  const p = pencere(f.yer, fisKagidi(d, f));
  p.classList.add('buyuk');
  p.addEventListener('click', (e) => { if (e.target.closest('.pay:not(:disabled), .duzenle') || !e.target.closest('.fis')) p.close(); }, true);
}

function ibanKutusu(sahip, tutar) {
  if (!sahip.iban) return h('p', { class: 'uyari' }, `${kimin(sahip.ad)} IBAN'ı kayıtlı değil. IBAN'lar sayfasından ekleyebilirsiniz.`);
  return h('div', { class: 'iban-kutu' },
    h('p', { class: 'iban' }, ibanYaz(sahip.iban)),
    h('p', {}, [sahip.hesapAdi, banka(sahip.iban)].filter(Boolean).join(', ')),
    h('div', { class: 'dugmeler' },
      h('button', { type: 'button', class: 'ikincil', onclick: () => kopyala(ibanTemizle(sahip.iban), 'IBAN') }, 'IBAN\'ı kopyala'),
      h('button', { type: 'button', class: 'ikincil', onclick: () => kopyala(para(tutar).replace(/\./g, ''), 'Tutar') }, 'Tutarı kopyala'),
      sahip.hesapAdi && h('button', { type: 'button', class: 'ikincil', onclick: () => kopyala(sahip.hesapAdi, 'Ad soyad') }, 'Ad soyadı kopyala')));
}

function odemePenceresi(fisId, kisiId) {
  const d = durum();
  const fis = d.fisler.find((f) => f.id === fisId);
  const pay = paylar(fis).find((p) => p.id === kisiId);
  const kisi = kisiBul(d, kisiId), sahip = kisiBul(d, fis.sahip);
  if (plandakiler(d).has(`${fisId}/${kisiId}`)) {
    planUyarisi();
    return;
  }
  const isaretle = (odendi) => {
    p.close();
    kaydet((s) => {
      const f = s.fisler.find((x) => x.id === fisId);
      if (!f) return;
      if (odendi) f.odendi[kisiId] = Date.now(); else delete f.odendi[kisiId];
      f.bitti = hepsiOdendi(f) ? f.bitti || Date.now() : null;
    }).catch(() => {});
  };
  let p;
  if (fis.odendi[kisiId]) {
    p = pencere(`${kisi.ad} ödedi`,
      h('p', {}, `${para(pay.tutar)} TL, ${new Date(fis.odendi[kisiId]).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} günü ödendi olarak işaretlendi.`),
      h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'ikincil', onclick: () => isaretle(false) }, 'Ödenmedi, çizgiyi kaldır')));
    return;
  }
  p = pencere(`${kime(sahip.ad)} ${para(pay.tutar)} TL`,
    h('p', {}, `${fis.yer} fişinden ${kimin(kisi.ad)} payı.`),
    ibanKutusu(sahip, pay.tutar),
    h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'birincil kirmizi', onclick: () => isaretle(true) }, 'Ödendi, üstünü çiz')));
}

// ---------- askı ----------
function askiGorunumu(d) {
  const asili = d.fisler.filter((f) => !f.bitti || kopan.has(f.id)).sort((a, b) => b.olusturma - a.olusturma);
  const ben = benId();
  let borc = 0, borcFis = 0, alacak = 0;
  for (const f of asili) for (const p of paylar(f)) {
    if (odendiMi(f, p)) continue;
    if (p.id === ben) { borc += p.tutar; borcFis++; }
    if (f.sahip === ben) alacak += p.tutar;
  }
  const ozet = !asili.length || !ben ? null
    : [borc ? `Ödemen gereken ${borcFis === 1 ? 'bir fiş' : `${borcFis} fiş`} var, ${borcFis === 1 ? 'payın' : 'payların toplam'} ${para(borc)} TL.` : 'Ödemen gereken fiş yok.',
      alacak ? `Sana gelecek ${para(alacak)} TL var.` : ''].join(' ');
  return h('section', { class: 'aski-sayfa' },
    ozet && h('p', { class: 'ozet' }, ozet),
    h('div', { class: 'ray', tabIndex: asili.length > 1 ? 0 : -1, role: 'group', 'aria-label': 'Askıdaki fişler' },
      asili.map((f) => h('div', { class: `goz${kopan.has(f.id) ? ' kopuyor' : ''}`, 'data-fis': f.id }, kucukFis(d, f))),
      !asili.length && h('div', { class: 'goz' }, h('article', { class: 'fis beyaz' }, h('div', { class: 'kagit bos' },
        h('h3', {}, 'Askı boş'),
        h('p', {}, !aktifKisiler(d).length ? 'Önce kendini IBAN\'ınla ekle.' : 'Siparişin ekran görüntüsünü yükle, kimin ne yediğini seç, fiş buraya asılsın.'),
        h('button', { type: 'button', class: 'birincil', onclick: () => (!aktifKisiler(d).length ? gec('ibanlar') : formuAc()) }, !aktifKisiler(d).length ? 'Kendini ekle' : 'Fiş as')))),
      h('div', { class: 'ray-sonu' })));
}

// ---------- IBAN'lar ----------
function ibanGorunumu(d) {
  const liste = aktifKisiler(d);
  return h('section', { class: 'sayfa' },
    h('div', { class: 'sayfa-ust' }, h('h2', {}, 'IBAN\'lar'), h('button', { type: 'button', class: 'birincil', onclick: () => kisiPenceresi() }, 'Kişi ekle')),
    !liste.length && h('p', {}, 'Henüz kimse yok. Önce kendini ekle, sonra arkadaşların QR\'ı okutup kendilerini eklesin.'),
    h('ul', { class: 'kisiler' }, liste.map((k) => h('li', { class: `kisi ${k.renk}` },
      h('div', { class: 'kisi-ust' }, h('h3', {}, k.id === benId() ? `${k.ad} (sen)` : k.ad), h('button', { type: 'button', class: 'baglanti', onclick: () => kisiPenceresi(k) }, 'Düzenle')),
      k.iban
        ? [h('p', { class: 'iban' }, ibanYaz(k.iban)), h('p', { class: 'hesap' }, [k.hesapAdi, banka(k.iban)].filter(Boolean).join(', ')),
          h('button', { type: 'button', class: 'ikincil', onclick: () => kopyala(ibanTemizle(k.iban), `${kimin(k.ad)} IBAN'ı`) }, 'IBAN\'ı kopyala')]
        : h('p', { class: 'hesap' }, 'IBAN eklenmemiş.')))));
}

const alan = (etiket, girdi, not) => h('label', { class: 'alan' }, h('span', {}, etiket), girdi, not && h('small', {}, not));

function kisiYaz(s, kisi) {
  const sayi = (r) => s.kisiler.filter((x) => x.renk === r && !x.silindi).length;
  s.kisiler.push({ ...kisi, renk: RENKLER.reduce((a, b) => (sayi(b) < sayi(a) ? b : a)) });
}

function kisiPenceresi(k, sonra) {
  const ad = h('input', { value: k?.ad || '', maxLength: 24, required: true, autocomplete: 'off', placeholder: 'Ayşe' });
  const hesap = h('input', { value: k?.hesapAdi || '', maxLength: 60, autocomplete: 'off', placeholder: 'Ayşe Yılmaz' });
  const iban = h('input', { value: k?.iban ? ibanYaz(k.iban) : '', class: 'mono', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'TR00 0000 0000 0000 0000 0000 00', onblur: () => { if (iban.value) iban.value = ibanYaz(iban.value); } });
  const hata = h('p', { class: 'hata', role: 'alert' });
  const benim = h('input', { type: 'checkbox', checked: k ? k.id === benId() : !benId() });
  const p = pencere(k ? `${k.ad}` : 'Kişi ekle',
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      const isim = ad.value.trim();
      const no = ibanTemizle(iban.value);
      if (!isim) { hata.textContent = 'Bir ad yaz.'; return; }
      if (aktifKisiler(durum()).some((x) => x.id !== k?.id && x.ad.toLocaleLowerCase('tr') === isim.toLocaleLowerCase('tr'))) { hata.textContent = `Listede zaten bir ${isim} var, ayırt edecek bir ad yaz.`; return; }
      if (no && ibanHatasi(no)) { hata.textContent = ibanHatasi(no); return; }
      const id = k?.id || yeniId();
      const yeni = { ad: isim, hesapAdi: hesap.value.trim(), iban: no };
      if (benim.checked) sakla.yaz('ibadp-ben', id); else if (k?.id === benId()) sakla.yaz('ibadp-ben', '');
      p.close();
      kaydet((s) => {
        const var_ = s.kisiler.find((x) => x.id === id);
        if (var_) { Object.assign(var_, yeni); return; }
        kisiYaz(s, { id, ...yeni });
      }, `${isim} kaydedildi`).then(() => sonra?.(id), () => {});
    } },
      alan('Fişlerde görünecek ad', ad), alan('Hesaptaki ad soyad', hesap, 'Havale yaparken bankanın sorduğu ad.'), alan('IBAN', iban, 'Boş bırakırsan bu kişi fişlere eklenir ama ona ödeme yapılamaz.'),
      h('label', { class: 'secenek' }, benim, 'Bu benim, payımı fişlerde öne çıkar'), hata,
      h('div', { class: 'dugmeler' }, h('button', { class: 'birincil' }, 'Kaydet'),
        k && h('button', { type: 'button', class: 'baglanti kirmizi-yazi', onclick: () => {
          if (durum().fisler.some((f) => !f.bitti && (f.sahip === k.id || f.kalemler.some((x) => x.kisiler.includes(k.id))))) { hata.textContent = `${kimin(k.ad)} askıda fişi var. Önce o fişler kapansın.`; return; }
          if (!confirm(`${k.ad} listeden silinsin mi?`)) return;
          p.close();
          kaydet((s) => { const x = s.kisiler.find((y) => y.id === k.id); if (x) { x.silindi = true; x.iban = ''; x.hesapAdi = ''; } }, `${k.ad} silindi`).catch(() => {});
        } }, 'Listeden sil'))));
  if (!k) ad.focus();
}

function benPenceresi() {
  const d = durum();
  const p = pencere('Sen kimsin?',
    h('p', {}, 'Payın fişlerde öne çıksın. Bu seçim yalnızca bu cihazda kalır.'),
    h('div', { class: 'secim' }, aktifKisiler(d).map((k) => h('button', { type: 'button', class: `kisi-cip ${k.renk} secili`, onclick: () => { sakla.yaz('ibadp-ben', k.id); p.close(); ciz(); } }, k.ad))),
    h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'ikincil', onclick: () => { p.close(); kisiPenceresi(); } }, 'Listede yokum, ekle')));
}

// ---------- depo ----------
function depoGorunumu(d) {
  const biten = d.fisler.filter((f) => f.bitti && !kopan.has(f.id)).sort((a, b) => b.bitti - a.bitti);
  const say = (id) => biten.filter((f) => f.sahip === id).length;
  const sahipler = d.kisiler.filter((k) => !k.silindi || say(k.id));
  if (!sahipler.some((k) => k.id === depoKisi)) depoKisi = (say(benId()) && benId()) || sahipler.find((k) => say(k.id))?.id || benId() || sahipler[0]?.id;
  const kisi = depoKisi && kisiBul(d, depoKisi);
  const liste = biten.filter((f) => f.sahip === depoKisi);
  return h('section', { class: 'sayfa' },
    h('div', { class: 'sayfa-ust' }, h('h2', {}, kisi ? `${kimin(kisi.ad)} deposu` : 'Depo')),
    h('div', { class: 'secim', role: 'group', 'aria-label': 'Kimin deposu' }, sahipler.map((k) => h('button', { type: 'button', class: `kisi-cip ${k.renk}${k.id === depoKisi ? ' secili' : ''}`, 'aria-pressed': String(k.id === depoKisi), onclick: () => { depoKisi = k.id; ciz(); } }, `${k.ad} ${say(k.id)}`))),
    liste.length
      ? h('div', { class: 'sis' }, liste.map((f) => h('button', { type: 'button', class: `sis-fis ${kisi.renk}`, onclick: () => depoFisi(f.id) },
        h('span', {}, h('b', {}, f.yer), h('span', {}, kisaTarih(f.tarih))), h('span', { class: 'delik' }), h('span', { class: 'tutar' }, `${para(f.toplam)} TL`))))
      : h('p', {}, kisi ? `Burada henüz fiş yok. ${kimin(kisi.ad)} fişlerinde herkes ödeyince fiş askıdan buraya iner.` : 'Henüz kişi eklenmemiş.'));
}
function depoFisi(id) {
  const d = durum();
  const f = d.fisler.find((x) => x.id === id);
  const p = pencere(f.yer, h('p', {}, `Hesap ${new Date(f.bitti).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} günü kapandı. Yanlış çizilen bir ad varsa üstüne dokun, fiş askıya geri döner.`), fisKagidi(d, f));
  p.classList.add('fisli');
  p.addEventListener('click', (e) => { if (e.target.closest('.pay, .duzenle')) p.close(); }, true);
}

// ---------- borç haritası ----------
const EN = 360, KUTU = [104, 40];
function borcHaritasi(d, liste, ac, herkes) {
  const oklar = liste.filter((b) => b.tutar > 0);
  const ben = benId();
  // Sıra kişi listesinden gelir: sadeleştirme açılıp kapanınca kimse yerinden oynamaz.
  const kisiler = d.kisiler.map((k) => k.id).filter((id) => herkes.has(id));
  const n = kisiler.length, boy = n > 5 ? 420 : n > 2 ? 340 : 170;
  const yer = new Map(kisiler.map((id, i) => {
    const aci = (n === 2 ? Math.PI : -Math.PI / 2) + (i * 2 * Math.PI) / n;
    return [id, { x: EN / 2 + 122 * Math.cos(aci), y: boy / 2 + (boy / 2 - 30) * Math.sin(aci) }];
  }));
  const dolu = [...yer.values()].map((p) => ({ ...p, w: KUTU[0], h: KUTU[1] }));
  const kenar = (p, dx, dy) => Math.min(dx ? (KUTU[0] / 2 + 5) / Math.abs(dx) : Infinity, dy ? (KUTU[1] / 2 + 5) / Math.abs(dy) : Infinity);
  const cizgiler = [], etiketler = [];
  // Kısa okların etiketi için yer az: önce onlar yerleşir, uzunlar kenara kayar.
  const uzunluk = (b) => Math.hypot(yer.get(b.borclu).x - yer.get(b.alacakli).x, yer.get(b.borclu).y - yer.get(b.alacakli).y);
  for (const b of [...oklar].sort((x, y) => uzunluk(x) - uzunluk(y))) {
    const p = yer.get(b.borclu), q = yer.get(b.alacakli);
    const u = Math.hypot(q.x - p.x, q.y - p.y), dx = (q.x - p.x) / u, dy = (q.y - p.y) / u;
    const s = { x: p.x + dx * kenar(p, dx, dy), y: p.y + dy * kenar(p, dx, dy) }, e = { x: q.x - dx * kenar(q, dx, dy), y: q.y - dy * kenar(q, dx, dy) };
    const taban = { x: e.x - dx * 13, y: e.y - dy * 13 };
    const sinif = b.borclu === ben ? 'ok borcum' : b.alacakli === ben ? 'ok alacagim' : 'ok';
    cizgiler.push(svg('g', { class: sinif }, svg('line', { x1: s.x, y1: s.y, x2: taban.x, y2: taban.y }),
      svg('polygon', { points: `${e.x},${e.y} ${taban.x - dy * 9},${taban.y + dx * 9} ${taban.x + dy * 9},${taban.y - dx * 9}` })));
    const yazi = para(b.tutar), w = yazi.length * 9.5 + 14, h_ = 26;
    const secenek = [0.46, 0.54, 0.4, 0.6, 0.34, 0.66, 0.28, 0.72, 0.22, 0.78].map((t) => ({ x: s.x + (e.x - s.x) * t, y: s.y + (e.y - s.y) * t, w, h: h_ }));
    const cakisma = (c) => dolu.reduce((t, o) => t + Math.max(0, (c.w + o.w) / 2 - Math.abs(c.x - o.x)) * Math.max(0, (c.h + o.h) / 2 - Math.abs(c.y - o.y)), 0);
    const c = secenek.reduce((x, y) => (cakisma(y) < cakisma(x) ? y : x));
    dolu.push(c);
    const metin = svg('text', { x: c.x, y: c.y + 7 }, yazi);
    const g = svg('g', { class: `${sinif} etiket`, role: 'button', tabindex: 0, 'aria-label': `${kisiBul(d, b.borclu).ad}, ${kime(kisiBul(d, b.alacakli).ad)} ${yazi} TL borçlu` }, svg('rect', { x: c.x - w / 2, y: c.y - h_ / 2, width: w, height: h_ }), metin);
    g.addEventListener('click', () => ac(b));
    g.addEventListener('keydown', (o) => { if (o.key === 'Enter' || o.key === ' ') { o.preventDefault(); ac(b); } });
    etiketler.push(g);
  }
  const kutular = kisiler.map((id) => {
    const k = kisiBul(d, id), p = yer.get(id);
    const ad = k.ad.length > 10 ? `${k.ad.slice(0, 9)}…` : k.ad;
    return svg('g', { class: `dugum ${k.renk}${id === ben ? ' ben' : ''}` }, svg('rect', { x: p.x - KUTU[0] / 2, y: p.y - KUTU[1] / 2, width: KUTU[0], height: KUTU[1] }), svg('text', { x: p.x, y: p.y + 8 }, ad));
  });
  return svg('svg', { class: 'harita', viewBox: `0 0 ${EN} ${boy}`, role: 'group', 'aria-label': 'Kim kime borçlu haritası' }, ...cizgiler, ...kutular, ...etiketler);
}

/** Başlamış planın kapsadığı paylar; plan bitene kadar tek tek ödenmez, fişleri değiştirilmez. */
const plandakiler = (d) => new Set((d.plan?.paylar || []).map((p) => `${p.fis}/${p.borclu}`));
const plandaMi = (d, fisId) => Boolean(d.plan?.paylar.some((p) => p.fis === fisId));

function borcSatiri(d, b, ac) {
  const ben = benId();
  const [borclu, alacakli] = [kisiBul(d, b.borclu).ad, kisiBul(d, b.alacakli).ad];
  return h('li', {}, h('button', { type: 'button', class: `borc${b.borclu === ben && !b.odendi ? ' benim' : ''}${b.odendi ? ' odendi' : ''}`, onclick: () => ac(b) },
    h('span', {}, h('b', {}, b.tutar ? `${borclu}, ${kime(alacakli)}` : `${borclu} ve ${alacakli} denk`), h('small', {}, b.fisler ? `${b.fisler.length} fişten` : b.odendi ? 'gönderildi' : 'bekliyor')),
    h('span', { class: 'tutar' }, `${para(b.tutar)} TL`), b.odendi && odemeCizgisi(false)));
}

function borcGorunumu(d) {
  const ben = benId();
  const benOnce = (l) => [...l].sort((x, y) => ([y.borclu, y.alacakli].includes(ben) - [x.borclu, x.alacakli].includes(ben)) || y.tutar - x.tutar);
  const sade = sakla.oku('ibadp-sade') === '1';
  const normal = borclar(d.fisler, sade ? plandakiler(d) : undefined);
  const acik = acikPaylar(d.fisler);
  const havaleler = d.plan ? d.plan.havaleler : sadelestir(acik);
  const anahtar = h('button', { type: 'button', class: 'anahtar', role: 'switch', 'aria-checked': String(sade), onclick: () => { sakla.yaz('ibadp-sade', sade ? '' : '1'); ciz(); document.querySelector('.anahtar')?.focus({ preventScroll: true }); } }, 'Sadeleştir', h('span', { class: 'kizak' }));
  const ust = h('div', { class: 'sayfa-ust' }, h('h2', {}, 'Borçlar'), (d.plan || normal.length > 0) && anahtar);
  if (!d.plan && !normal.length) return h('section', { class: 'sayfa' }, ust, h('div', { class: 'birak' }, h('p', {}, 'Kimsenin kimseye borcu yok. Askıya fiş asılınca borçlar burada görünür.')));
  const herkes = new Set([...borclar(d.fisler).filter((b) => b.tutar), ...havaleler].flatMap((b) => [b.borclu, b.alacakli]));
  const tahta = (l, ac) => l.some((b) => b.tutar > 0) && h('div', { class: 'tahta' }, borcHaritasi(d, l, ac, herkes), h('p', {}, 'Ok, parayı alacak kişiyi gösterir. Tutara dokun.'));

  if (!sade) return h('section', { class: 'sayfa' }, ust,
    tahta(normal, borcPenceresi),
    d.plan && h('p', { class: 'sade-bilgi' }, `Sadeleştirilmiş ödeme sürüyor, ${d.plan.havaleler.length} havaleden ${d.plan.havaleler.filter((x) => x.odendi).length} tanesi gönderildi. Burada fişlerin ilk hali görünüyor.`),
    h('ul', { class: 'borc-liste' }, benOnce(normal).map((b) => borcSatiri(d, b, borcPenceresi))),
    h('p', {}, 'Karşılıklı borçlar birbirinden düşüldü. Yalnızca askıdaki ödenmemiş paylar sayılır.'));

  const kac = normal.filter((b) => b.tutar > 0).length, biten = havaleler.filter((x) => x.odendi).length;
  const ac = (b) => havalePenceresi(b, acik, havaleler);
  return h('section', { class: 'sayfa' }, ust,
    tahta(havaleler.filter((x) => !x.odendi), ac),
    h('p', { class: 'sade-bilgi' }, d.plan ? `${havaleler.length} havaleden ${biten} tanesi gönderildi. Hepsi bitince fişler kendiliğinden kapanır.`
      : !havaleler.length ? 'Herkesin alacağı borcuna eşit, kimsenin para göndermesine gerek yok.'
        : havaleler.length < kac ? `${kac} yerine ${havaleler.length} havale yetiyor. Herkesin net borcu ve alacağı aynı kalır.` : 'Zaten en az havale bu, sadeleşecek bir şey yok.'),
    havaleler.length > 0 && h('ul', { class: 'borc-liste' }, benOnce(havaleler).map((b) => borcSatiri(d, b, ac))),
    !havaleler.length && h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'birincil kirmizi', onclick: () => planKaydet(acik, [], null) }, 'Fişleri kapat')),
    d.plan && normal.length > 0 && [h('h3', { class: 'ara-baslik' }, 'Sonradan asılan fişler'), h('ul', { class: 'borc-liste' }, benOnce(normal).map((b) => borcSatiri(d, b, borcPenceresi)))]);
}

/**
 * Bir havaleyi gönderildi / gönderilmedi yapar. İlk havalede plan sabitlenir ki sonradan asılan
 * fişler tutarları değiştirmesin. Son havale de gidince planın kapsadığı bütün paylar ödenmiş olur.
 */
function planKaydet(acik, havaleler, havale) {
  const planId = durum().plan?.id || yeniId();
  let sonuc = '';
  kaydet((s) => {
    sonuc = '';
    if (!s.plan) {
      const simdi = new Map(acikPaylar(s.fisler).map((p) => [`${p.fis}/${p.borclu}`, p.tutar]));
      if ((havale && havale.odendi) || acik.some((p) => simdi.get(`${p.fis}/${p.borclu}`) !== p.tutar)) { sonuc = 'eski'; return; }
      s.plan = { id: planId, paylar: acik.map(({ fis, borclu, tutar }) => ({ fis, borclu, tutar })), havaleler: havaleler.map((x) => ({ ...x })) };
    }
    const x = havale && s.plan.havaleler.find((y) => y.borclu === havale.borclu && y.alacakli === havale.alacakli && y.tutar === havale.tutar);
    if (havale && !x) { sonuc = 'eski'; return; }
    if (x) { if (havale.odendi) delete x.odendi; else x.odendi ||= Date.now(); }
    if (s.plan.havaleler.every((y) => y.odendi)) {
      for (const p of s.plan.paylar) {
        const f = s.fisler.find((y) => y.id === p.fis);
        if (!f) continue;
        f.odendi[p.borclu] ||= Date.now();
        f.bitti = hepsiOdendi(f) ? f.bitti || Date.now() : null;
      }
      delete s.plan;
      sonuc = 'bitti';
    } else if (!s.plan.havaleler.some((y) => y.odendi)) delete s.plan;
  }).then(() => bildir(sonuc === 'eski' ? 'Borçlar bu arada değişti, listeye yeniden bak.' : sonuc === 'bitti' ? 'Bütün hesaplar kapandı' : havale.odendi ? 'Geri alındı' : 'Gönderildi olarak işaretlendi', sonuc === 'eski'), () => {});
}

function planUyarisi() {
  const q = pencere('Sadeleştirilmiş ödemede', h('p', {}, 'Bu borç, başlamış ödeme planının içinde. Ayrıca ödersen iki kez para gidebilir.'),
    h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'birincil', onclick: () => { q.close(); sakla.yaz('ibadp-sade', '1'); gec('borc'); } }, 'Plana git')));
}

function havalePenceresi(b, acik, havaleler) {
  const d = durum();
  const borclu = kisiBul(d, b.borclu), alacakli = kisiBul(d, b.alacakli);
  const p = pencere(`${kime(alacakli.ad)} ${para(b.tutar)} TL`,
    h('p', {}, b.odendi ? `${borclu.ad} bu parayı gönderdi.` : `${borclu.ad} gönderecek. Aradaki ödemeler kalktığı için bu tutar tek bir fişe denk gelmeyebilir.`),
    !b.odendi && ibanKutusu(alacakli, b.tutar),
    !b.odendi && !d.plan && h('p', {}, 'İlk havaleyi işaretleyince bu plan sabitlenir. Hepsi bitene kadar plandaki fişler tek tek ödenemez ve değiştirilemez.'),
    h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: b.odendi ? 'ikincil' : 'birincil kirmizi', onclick: () => { p.close(); planKaydet(acik, havaleler, b); } }, b.odendi ? 'Gönderilmedi, geri al' : 'Gönderildi')));
}

function borcPenceresi(b) {
  const d = durum();
  const planli = plandakiler(d);
  if (b.fisler.some((x) => planli.has(`${x.id}/${x.borclu}`))) { planUyarisi(); return; }
  const borclu = kisiBul(d, b.borclu), alacakli = kisiBul(d, b.alacakli);
  const karsilikli = b.fisler.some((x) => x.borclu !== b.borclu);
  const p = pencere(b.tutar ? `${kime(alacakli.ad)} ${para(b.tutar)} TL` : `${borclu.ad} ve ${alacakli.ad} denk`,
    h('p', {}, b.tutar ? `${kimin(borclu.ad)} toplam borcu${karsilikli ? ', karşılıklı borçlar düşülünce' : ''}.` : 'Birbirlerine borçları eşit, para göndermeye gerek yok.'),
    h('ul', { class: 'bulunan' }, b.fisler.map((x) => h('li', { class: 'satir' }, h('span', { class: 'ad' }, karsilikli ? `${x.yer} (${kisiBul(d, x.borclu).ad})` : x.yer), h('span', { class: 'nokta' }), h('span', { class: 'tutar' }, `${x.borclu === b.borclu ? '' : '-'}${para(x.tutar)}`)))),
    b.tutar > 0 && ibanKutusu(alacakli, b.tutar),
    h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'birincil kirmizi', onclick: () => {
      p.close();
      kaydet((s) => {
        for (const x of b.fisler) {
          const f = s.fisler.find((y) => y.id === x.id);
          if (!f) continue;
          // Pencere açıkken fiş değiştiyse yeni tutar ödenmiş sayılmaz.
          if (!paylar(f).some((y) => y.id === x.borclu && y.tutar === x.tutar)) continue;
          f.odendi[x.borclu] ||= Date.now();
          f.bitti = hepsiOdendi(f) ? f.bitti || Date.now() : null;
        }
      }, b.fisler.length > 1 ? `${b.fisler.length} payın üstü çizildi` : 'Üstü çizildi').catch(() => {});
    } }, b.tutar ? 'Ödendi, hepsinin üstünü çiz' : 'Hepsinin üstünü çiz')));
}

// ---------- sohbet ----------
const EN_COK_MESAJ = 200;
let taslak = '';
const mesajlar = () => sohbet?.durum?.mesajlar || [];
const okunmamis = () => { const son = Number(sakla.oku('ibadp-okundu')) || 0; return mesajlar().filter((m) => m.t > son && m.kim !== benId()).length; };
function okunduYaz() { const son = mesajlar().at(-1); if (son && !document.hidden) sakla.yaz('ibadp-okundu', String(son.t)); }

function mesajListesi(d) {
  const liste = mesajlar(), ben = benId();
  if (!liste.length) return [h('p', { class: 'sohbet-bos' }, 'Henüz mesaj yok. İlkini sen yaz.')];
  let gun = '', onceki_ = null;
  return liste.flatMap((m) => {
    const t = new Date(m.t), g = t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
    const k = kisiBul(d, m.kim), yeniGun = g !== gun;
    const ad = m.kim !== ben && (yeniGun || onceki_ !== m.kim);
    gun = g; onceki_ = m.kim;
    return [yeniGun && h('p', { class: 'gun' }, g),
      h('div', { class: `mesaj ${k.renk}${m.kim === ben ? ' benden' : ''}` }, ad && h('b', {}, k.ad), h('p', {}, m.m),
        h('span', { class: 'mesaj-alt' }, t.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
          m.kim === ben && h('button', { type: 'button', 'aria-label': 'Mesajı sil', onclick: () => {
            if (!confirm('Mesaj herkes için silinsin mi?')) return;
            sohbet.degistir((s) => { s.mesajlar = s.mesajlar.filter((x) => x.id !== m.id); }).catch((e) => bildir(`Silinemedi. ${hataMetni(e)}`, true));
          } }, 'Sil')))].filter(Boolean);
  });
}

function sohbetTazele(alta) {
  const el = document.querySelector('.mesajlar');
  if (gorunum !== 'sohbet' || !el || !ortak?.durum) { rozetCiz(); return; }
  const dipte = scrollY + innerHeight > document.documentElement.scrollHeight - 140;
  el.replaceChildren(...mesajListesi(ortak.durum));
  okunduYaz();
  rozetCiz();
  if (alta || dipte) scrollTo(0, document.documentElement.scrollHeight);
}
function rozetCiz() {
  const n = okunmamis();
  for (const r of document.querySelectorAll('.rozet')) { r.textContent = n > 99 ? '99+' : String(n); r.hidden = !n; }
}

function sohbetGorunumu(d) {
  const kutu = h('input', { value: taslak, maxLength: 500, placeholder: 'Mesaj yaz', 'aria-label': 'Mesaj', autocomplete: 'off', enterKeyHint: 'send', oninput: () => { taslak = kutu.value; } });
  const gonder = async (e) => {
    e.preventDefault();
    const m = kutu.value.trim();
    if (!m) return;
    if (!benId()) { benPenceresi(); return; }
    if (!sohbet?.sunucu) await sohbetYokla();
    if (!sohbet?.sunucu) { bildir('Sohbete bağlanılamadı, birazdan tekrar dene.', true); return; }
    const mesaj = { id: yeniId(), kim: benId(), m, t: Date.now() };
    kutu.value = taslak = '';
    sohbet.degistir((s) => { if (!s.mesajlar.some((x) => x.id === mesaj.id)) s.mesajlar = [...s.mesajlar, mesaj].slice(-EN_COK_MESAJ); }).catch((x) => {
      if (!taslak) { taslak = m; const k = document.querySelector('.yaz input'); if (k) k.value = m; }
      bildir(`Gönderilemedi. ${hataMetni(x)}`, true);
    });
    sohbetTazele(true);
    kutu.focus();
  };
  setTimeout(() => sohbetTazele(true));
  sohbetYokla();
  return h('section', { class: 'sayfa sohbet' }, h('div', { class: 'mesajlar', role: 'log', 'aria-live': 'polite' }, mesajListesi(d)),
    h('form', { class: 'yaz', onsubmit: gonder }, kutu, h('button', { class: 'birincil' }, 'Gönder')));
}

async function sohbetYokla() {
  if (!sohbet || document.hidden || sohbet.bekleyen.length) return;
  const o = sohbet;
  try { if (await o.tazele() && o === sohbet) sohbetTazele(); } catch (e) {
    // Askı baştan kurulduysa eski sohbet açılamaz: boş başlar, ilk mesaj üstüne yazar.
    if (e.message === 'eski-qr' && !o.sunucu) { o.sha = e.sha; o.sunucu = bosSohbet(); }
  }
}
let sohbetSayaci = 0;
setInterval(() => { if (gorunum === 'sohbet' || ++sohbetSayaci % 3 === 0) sohbetYokla(); }, 3500);
if (window.visualViewport) {
  // iPhone'da klavye açılınca yazma kutusu klavyenin üstünde kalsın.
  const klavye = () => {
    const y = Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop));
    document.documentElement.style.setProperty('--klavye', `${y}px`);
    document.body.classList.toggle('klavye', y > 120);
  };
  visualViewport.addEventListener('resize', klavye);
  visualViewport.addEventListener('scroll', klavye);
}

// ---------- fiş formu ----------
function formuAc(fis) {
  const d = durum();
  if (fis && plandaMi(d, fis.id)) { bildir('Bu fiş başlamış ödeme planında. Plan bitince ya da havaleler geri alınınca değiştirebilirsin.', true); return; }
  if (!fis && !aktifKisiler(d).length) { gec('ibanlar'); bildir('Önce kendini ekle.', true); return; }
  form = fis
    ? { id: fis.id, yer: fis.yer, tarih: fis.tarih, sahip: fis.sahip, kalemler: structuredClone(fis.kalemler), toplam: fis.toplam, bolme: fis.bolme, eski: fis, gorseller: [] }
    : { id: yeniId(), yer: '', tarih: bugun(), sahip: benId() || aktifKisiler(d)[0].id, kalemler: [], toplam: null, bolme: 'oran', gorseller: [], bos: true };
  gorunum = 'form';
  ciz();
  scrollTo(0, 0);
}

async function gorselleriOku(dosyalar) {
  const liste = [...dosyalar].filter((f) => f.type.startsWith('image/'));
  if (!liste.length) { bildir('Bir ekran görüntüsü seç.', true); return; }
  const f = form;
  f.bos = false;
  f.gorseller.push(...liste.map((x) => URL.createObjectURL(x)));
  f.okunuyor = 0;
  ciz();
  try {
    const { fisOku } = await import('./fis-oku.js?v=12');
    let okunanToplam = null, yedek = 0, sonTutarsiz = false;
    for (const [i, dosya] of liste.entries()) {
      const s = await fisOku(dosya, (o) => { f.okunuyor = (i + o) / liste.length; const c = document.querySelector('.okuma progress'); if (c && form === f) c.value = f.okunuyor; }, [...new Set(durum().fisler.map((x) => x.yer))].filter((x) => x !== 'Sipariş'));
      for (const k of s.kalemler) if (i === 0 || !f.kalemler.some((x) => x.ad === k.ad && x.fiyat === k.fiyat)) f.kalemler.push({ ...k, kisiler: [] });
      f.yerler = [...new Set([...(f.yerler || []), ...s.yerler])].slice(0, 4);
      f.yer ||= s.yer;
      if (s.tarih && s.tarih <= bugun()) f.tarih = s.tarih;
      f.birim ||= s.birim;
      if (s.toplamOkundu) okunanToplam = s.toplam;
      yedek += s.toplam;
      sonTutarsiz = s.tutarsiz;
    }
    f.toplam = okunanToplam ?? (f.toplam || yedek || null);
    f.toplamBelirsiz = okunanToplam === null;
    f.tutarsiz = liste.length === 1 && sonTutarsiz;
    if (!f.kalemler.length) { f.kalemler.push({ ad: '', fiyat: 0, kisiler: [] }); bildir('Ürünler okunamadı, elle yazabilirsin.', true); }
    else f.adim = f.kalemler.some((k) => k.kisiler.length) ? Math.max(0, f.kalemler.findIndex((k) => !k.kisiler.length)) : -1;
  } catch (e) {
    console.error(e);
    if (!f.kalemler.length) f.kalemler.push({ ad: '', fiyat: 0, kisiler: [] });
    bildir('Görsel okunamadı, ürünleri elle yazabilirsin.', true);
  } finally {
    delete f.okunuyor;
    if (form === f) ciz();
  }
}

/** IBAN'ı olmayan ya da siteye girmeyen biri de adı yazılarak fişe katılır. */
function katilimciAlani(f, kalem) {
  const yeniAd = h('input', { maxLength: 24, autocomplete: 'off', placeholder: 'Adı', 'aria-label': 'Eklenecek kişinin adı', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); ekle(); } } });
  function ekle() {
    const ad = yeniAd.value.trim();
    if (!ad) { yeniAd.focus(); return; }
    if (aktifKisiler(durum()).some((x) => x.ad.toLocaleLowerCase('tr') === ad.toLocaleLowerCase('tr'))) { bildir(`${ad} zaten listede.`, true); return; }
    const id = yeniId();
    kaydet((s) => { if (!s.kisiler.some((x) => x.id === id)) kisiYaz(s, { id, ad, hesapAdi: '', iban: '' }); }, `${ad} eklendi`).catch(() => {
      for (const k of f.kalemler) k.kisiler = k.kisiler.filter((x) => x !== id);
      if (f.sahip === id) f.sahip = aktifKisiler(durum())[0]?.id;
      if (form === f) ciz();
    });
    kalem?.kisiler.push(id);
    ciz();
  }
  return h('div', { class: 'katilimci' }, yeniAd, h('button', { type: 'button', class: 'ikincil', onclick: ekle }, 'Kişi ekle'), h('small', {}, 'IBAN gerekmez, adını yazman yeter.'));
}

/** Ekran görüntüsü okununca sırayla sorar: nereden, kim ödedi, sonra her ürünü kim yedi. */
function soruGorunumu(d, f) {
  const kisiler = aktifKisiler(d);
  const git = (n) => { f.adim = n < f.kalemler.length ? n : null; ciz(); scrollTo(0, 0); };
  const cip = (secili, metin, sec, renk = 'sari') => h('button', { type: 'button', class: `kisi-cip ${renk}${secili ? ' secili' : ''}`, 'aria-pressed': String(secili), onclick: () => { sec(); ciz(); } }, metin);
  const ust = h('div', { class: 'sayfa-ust' }, h('h2', {}, 'Fiş as'), h('button', { type: 'button', class: 'baglanti', onclick: () => { form = null; gec('aski'); } }, 'Vazgeç'));
  const atla = h('button', { type: 'button', class: 'baglanti', onclick: () => git(Infinity) }, 'Hepsini tek listede göster');

  if (f.adim < 0) {
    const yer = h('input', { value: f.yer, maxLength: 60, placeholder: 'Restoran ya da market', 'aria-label': 'Nereden', oninput: () => { f.yer = yer.value; } });
    return h('section', { class: 'sayfa form soru' }, ust, h('div', { class: 'soru-kart' },
      h('h3', {}, `${f.kalemler.length} ürün buldum`),
      h('ul', { class: 'bulunan' }, f.kalemler.map((k) => h('li', { class: 'satir' }, h('span', { class: 'ad' }, k.ad), h('span', { class: 'nokta' }), h('span', { class: 'tutar' }, para(k.fiyat))))),
      f.tutarsiz && h('p', { class: 'uyari kontrol' }, 'Fiyatlar toplamla tutmuyor. Yanlış olanı sırası gelince düzelt.'),
      f.birim && h('p', { class: 'uyari kontrol' }, `Fiyatları adet başına sayıp çarptım.${kalemToplami(f.kalemler) > f.toplam ? ` Toplamla aradaki ${para(kalemToplami(f.kalemler) - f.toplam)} TL indirim olarak bölünecek.` : ''} Yanlışsa sırası gelince düzelt.`),
      h('h3', {}, 'Nereden söylediniz?'),
      f.yerler?.length > 0 && h('div', { class: 'cipler' }, f.yerler.map((y) => cip(f.yer === y, y, () => { f.yer = y; }))),
      yer,
      h('h3', {}, 'Parayı kim ödedi?'),
      h('div', { class: 'cipler' }, kisiler.map((k) => cip(f.sahip === k.id, k.ad, () => { f.sahip = k.id; }, k.renk)))),
      h('div', { class: 'form-alt' }, atla, h('button', { type: 'button', class: 'birincil', onclick: () => git(0) }, 'Başla')));
  }

  const k = f.kalemler[f.adim];
  const ad = h('input', { value: k.ad, maxLength: 80, 'aria-label': 'Ürün', oninput: () => { k.ad = ad.value; } });
  const fiyat = h('input', { class: 'mono fiyat', inputMode: 'decimal', 'aria-label': 'Fiyat', value: k.fiyat ? para(k.fiyat) : '', placeholder: '0,00', oninput: () => { k.fiyat = Math.max(0, kurusOku(fiyat.value) || 0); }, onblur: () => { fiyat.value = k.fiyat ? para(k.fiyat) : ''; } });
  const hepsi = kisiler.length > 0 && kisiler.every((p) => k.kisiler.includes(p.id));
  return h('section', { class: 'sayfa form soru' }, ust, h('div', { class: 'soru-kart' },
    h('p', { class: 'sira' }, `${f.kalemler.length} üründen ${f.adim + 1}.`),
    h('div', { class: 'kalem-ust' }, ad, fiyat),
    k.adaylar?.length > 0 && h('div', { class: 'cipler adaylar' }, h('span', {}, 'Adı yanlışsa:'), k.adaylar.map((y) => h('button', { type: 'button', class: 'kisi-cip sari', onclick: () => { const eski = k.ad; k.ad = y; k.adaylar = [eski, ...k.adaylar.filter((z) => z !== y)]; ciz(); } }, y))),
    h('h3', {}, 'Bunu kim yedi?'),
    h('div', { class: 'cipler siklar' }, kisiler.map((p) => cip(k.kisiler.includes(p.id), p.ad, () => { k.kisiler = k.kisiler.includes(p.id) ? k.kisiler.filter((x) => x !== p.id) : [...k.kisiler, p.id]; }, p.renk)),
      cip(hepsi, 'Herkes', () => { k.kisiler = hepsi ? [] : kisiler.map((p) => p.id); }, 'beyaz')),
    k.kisiler.length > 1 && h('p', {}, `Kişi başı ${para(Math.round(k.fiyat / k.kisiler.length))} TL.`),
    katilimciAlani(f, k),
    h('button', { type: 'button', class: 'baglanti kirmizi-yazi', onclick: () => { f.kalemler.splice(f.adim, 1); if (!f.kalemler.length) f.kalemler.push({ ad: '', fiyat: 0, kisiler: [] }), f.adim = null, ciz(); else git(f.adim); } }, 'Bu bir ürün değil, çıkar')),
    h('div', { class: 'form-alt' }, h('button', { type: 'button', class: 'ikincil', onclick: () => git(f.adim - 1) }, 'Geri'), atla,
      h('button', { type: 'button', class: 'birincil', onclick: () => { if (!k.kisiler.length) { bildir('Önce kimin yediğini seç.', true); return; } git(f.adim + 1); } }, f.adim + 1 < f.kalemler.length ? 'Sonraki' : 'Bitti')));
}

function formGorunumu(d) {
  const f = form;
  if (f.okunuyor === undefined && f.adim !== undefined && f.adim !== null) return soruGorunumu(d, f);
  const dosya = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { if (dosya.files.length) gorselleriOku(dosya.files); } });
  const vazgec = h('button', { type: 'button', class: 'baglanti', onclick: () => { form = null; gec('aski'); } }, 'Vazgeç');

  if (f.bos) {
    const alanEl = h('div', { class: 'birak',
      ondragover: (e) => { e.preventDefault(); alanEl.classList.add('ustunde'); }, ondragleave: () => alanEl.classList.remove('ustunde'),
      ondrop: (e) => { e.preventDefault(); gorselleriOku(e.dataTransfer.files); } },
      h('p', {}, 'Siparişin ürünlerini ve toplamını gösteren ekran görüntüsünü seç. Sığmadıysa birkaç tane seçebilirsin.'),
      h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'birincil', onclick: () => dosya.click() }, 'Ekran görüntüsü seç'),
        h('button', { type: 'button', class: 'ikincil', onclick: () => { f.bos = false; f.kalemler.push({ ad: '', fiyat: 0, kisiler: [] }); ciz(); } }, 'Elle yaz')),
      h('small', {}, 'Görsel bu cihazda okunur, hiçbir yere yüklenmez.'));
    return h('section', { class: 'sayfa' }, h('div', { class: 'sayfa-ust' }, h('h2', {}, 'Fiş as'), vazgec), dosya, alanEl);
  }
  if (f.okunuyor !== undefined) {
    return h('section', { class: 'sayfa' }, h('div', { class: 'sayfa-ust' }, h('h2', {}, 'Fiş as'), vazgec),
      h('div', { class: 'okuma' }, h('img', { src: f.gorseller.at(-1), alt: 'Yüklenen ekran görüntüsü' }), h('p', {}, 'Ekran görüntüsü okunuyor. İlk seferde birkaç saniye sürebilir.'), h('progress', { max: 1, value: f.okunuyor })));
  }

  const kisiler = d.kisiler.filter((k) => !k.silindi || f.sahip === k.id || f.kalemler.some((x) => x.kisiler.includes(k.id)));
  const ozet = h('div', { class: 'form-ozet' });
  const farkYeri = h('div', {});
  const toplamGirdi = h('input', { class: 'mono', inputMode: 'decimal', value: f.toplam ? para(f.toplam) : '', placeholder: '0,00', oninput: () => { f.toplam = kurusOku(toplamGirdi.value); f.toplamElle = true; hesapla(); } });
  const kalemListesi = h('ul', { class: 'form-kalemler' });

  function hesapla() {
    const urun = kalemToplami(f.kalemler);
    if (f.toplam === null && !f.toplamElle) { /* toplam boşsa ürünlerin toplamı kullanılır */ }
    const toplam = f.toplam || urun;
    const fark = toplam - urun;
    farkYeri.replaceChildren(...[
      h('p', { class: f.toplamBelirsiz && !f.toplamElle ? 'uyari' : '' },
        f.toplamBelirsiz && !f.toplamElle ? 'Toplam görselde bulunamadı, kontrol et. ' : '',
        fark === 0 ? 'Ürünlerin toplamı fişle tutuyor.' : fark > 0 ? `Fişin toplamı ürünlerden ${para(fark)} TL fazla. Teslimat ve servis olarak bölünecek; eksik ürün varsa ekle.` : `Fişin toplamı ürünlerden ${para(-fark)} TL az. İndirim olarak herkesin payından düşülecek.`),
      fark > 0 && h('div', { class: 'ikili', role: 'group', 'aria-label': 'Fark nasıl bölünsün' }, [['oran', 'Sipariş tutarına göre böl'], ['esit', 'Eşit böl']].map(([d2, ad]) => h('button', { type: 'button', 'aria-pressed': String(f.bolme === d2), onclick: () => { f.bolme = d2; hesapla(); } }, ad))),
    ].filter(Boolean));
    const pay = paylar({ ...f, toplam });
    ozet.replaceChildren(...(pay.length ? pay.map((p) => h('span', { class: `kisi-cip secili ${kisiBul(d, p.id).renk}` }, `${kisiBul(d, p.id).ad} ${para(p.tutar)}`)) : [h('span', {}, 'Her ürünün altından kimin yediğini seç.')]));
  }
  function kalemEl(k) {
    const cipler = h('div', { class: 'cipler' });
    const cipCiz = () => cipler.replaceChildren(
      ...kisiler.map((p) => h('button', { type: 'button', class: `kisi-cip ${p.renk}${k.kisiler.includes(p.id) ? ' secili' : ''}`, 'aria-pressed': String(k.kisiler.includes(p.id)), onclick: () => { k.kisiler = k.kisiler.includes(p.id) ? k.kisiler.filter((x) => x !== p.id) : [...k.kisiler, p.id]; li.classList.remove('eksik'); cipCiz(); hesapla(); } }, p.ad)),
      h('button', { type: 'button', class: 'baglanti', onclick: () => { k.kisiler = k.kisiler.length === kisiler.length ? [] : kisiler.map((p) => p.id); li.classList.remove('eksik'); cipCiz(); hesapla(); } }, k.kisiler.length === kisiler.length ? 'Hiçbiri' : 'Herkes'));
    const fiyat = h('input', { class: 'mono fiyat', inputMode: 'decimal', 'aria-label': 'Fiyat', value: k.fiyat ? para(k.fiyat) : '', placeholder: '0,00', oninput: () => { k.fiyat = Math.max(0, kurusOku(fiyat.value) || 0); hesapla(); }, onblur: () => { fiyat.value = k.fiyat ? para(k.fiyat) : ''; } });
    const li = h('li', {}, h('div', { class: 'kalem-ust' },
      h('input', { 'aria-label': 'Ürün', value: k.ad, placeholder: 'Ürün adı', maxLength: 80, oninput: (e) => { k.ad = e.target.value; } }), fiyat,
      h('button', { type: 'button', class: 'kapat', 'aria-label': `${k.ad || 'Ürünü'} sil`, onclick: () => { f.kalemler.splice(f.kalemler.indexOf(k), 1); li.remove(); hesapla(); } }, '✕')), cipler);
    cipCiz();
    k.el = li;
    return li;
  }
  kalemListesi.append(...f.kalemler.map(kalemEl));
  const ekle = () => { const k = { ad: '', fiyat: 0, kisiler: [] }; f.kalemler.push(k); const li = kalemEl(k); kalemListesi.append(li); li.querySelector('input').focus(); };

  const yer = h('input', { value: f.yer, maxLength: 60, placeholder: 'Restoran ya da market', oninput: () => { f.yer = yer.value; } });
  const gonder = () => {
    const kalemler = f.kalemler.filter((k) => k.ad.trim() || k.fiyat || k.kisiler.length);
    const eksik = kalemler.filter((k) => !k.fiyat || !k.kisiler.length);
    const hata = !kalemler.length ? 'En az bir ürün ekle.' : eksik.length ? (eksik.some((k) => !k.fiyat) ? 'Fiyatı boş ürün var.' : 'Kimin yediği seçilmemiş ürün var.')
      : !kalemler.some((k) => k.kisiler.some((id) => id !== f.sahip)) ? `Bütün ürünler ${kimin(kisiBul(d, f.sahip).ad)}, ödeyecek başka kimse yok.` : '';
    if (hata) { bildir(hata, true); for (const k of eksik) k.el.classList.add('eksik'); eksik[0]?.el.scrollIntoView({ block: 'center', behavior: azHareket ? 'auto' : 'smooth' }); return; }
    const fis = { id: f.id, yer: f.yer.trim() || 'Sipariş', tarih: f.tarih || bugun(), sahip: f.sahip, bolme: f.bolme,
      kalemler: kalemler.map((k) => ({ ad: k.ad.trim() || 'Ürün', fiyat: k.fiyat, kisiler: k.kisiler })), toplam: f.toplam || kalemToplami(kalemler) };
    const duzenleme = Boolean(f.eski);
    kaydet((s) => {
      const eski = s.fisler.find((x) => x.id === fis.id);
      const eskiPay = eski ? new Map(paylar(eski).map((p) => [p.id, p.tutar])) : new Map();
      const odendi = {};
      // Payı değişmeyenlerin ödemesi geçerli kalır, değişenlerinki yeniden açılır.
      for (const p of paylar(fis)) if (eski?.sahip === fis.sahip && eski.odendi[p.id] && eskiPay.get(p.id) === p.tutar) odendi[p.id] = eski.odendi[p.id];
      const yeni = { ...fis, odendi, olusturma: eski?.olusturma || Date.now(), bitti: null };
      if (hepsiOdendi(yeni)) yeni.bitti = eski?.bitti || Date.now();
      if (eski) s.fisler[s.fisler.indexOf(eski)] = yeni; else if (!duzenleme) s.fisler.push(yeni);
    }, duzenleme ? 'Fiş güncellendi' : 'Fiş asıldı').catch(() => {});
    form = null;
    gec('aski');
  };
  hesapla();
  return h('section', { class: `sayfa form${f.gorseller.length ? ' gorselli' : ''}` },
    h('div', { class: 'sayfa-ust' }, h('h2', {}, f.eski ? 'Fişi düzenle' : 'Fiş as'), vazgec), dosya,
    f.gorseller.length > 0 && h('details', { class: 'gorsel', open: matchMedia('(min-width: 900px)').matches }, h('summary', {}, 'Ekran görüntüsü'), f.gorseller.map((g) => h('img', { src: g, alt: 'Yüklenen ekran görüntüsü' }))),
    h('div', { class: 'form-alan' },
      h('div', { class: 'ust-alanlar' }, alan('Nereden', yer),
        alan('Tarih', h('input', { type: 'date', value: f.tarih, max: bugun(), onchange: (e) => { f.tarih = e.target.value; } })),
        alan('Parayı kim ödedi', h('select', { onchange: (e) => { f.sahip = e.target.value; hesapla(); } }, kisiler.map((k) => h('option', { value: k.id, selected: k.id === f.sahip }, k.ad))))),
      h('div', { class: 'kim-ne' }, h('h3', {}, 'Kim ne yedi?'), h('button', { type: 'button', class: 'baglanti', onclick: () => { for (const k of f.kalemler) k.kisiler = kisiler.map((p) => p.id); kalemListesi.replaceChildren(...f.kalemler.map(kalemEl)); hesapla(); } }, 'Hepsini herkese böl')),
      katilimciAlani(f),
      f.tutarsiz && h('p', { class: 'uyari kontrol' }, 'Okunan fiyatlar fişteki toplamla tutmuyor. Yanlış okunan ya da eksik kalan bir ürün olabilir, ekran görüntüsüyle karşılaştır.'),
      kalemListesi,
      h('div', { class: 'dugmeler' }, h('button', { type: 'button', class: 'ikincil', onclick: ekle }, 'Ürün ekle'), h('button', { type: 'button', class: 'ikincil', onclick: () => dosya.click() }, 'Görsel ekle')),
      h('div', { class: 'toplam-alan' }, alan('Fişin toplamı (TL)', toplamGirdi), farkYeri),
      f.eski && h('button', { type: 'button', class: 'baglanti kirmizi-yazi', onclick: () => {
        if (!confirm(`${f.eski.yer} fişi herkes için silinsin mi?`)) return;
        const id = f.id;
        kaydet((s) => { s.fisler = s.fisler.filter((x) => x.id !== id); }, 'Fiş silindi').catch(() => {});
        form = null; gec('aski');
      } }, 'Fişi sil')),
    h('div', { class: 'form-alt' }, ozet, h('button', { type: 'button', class: 'birincil', onclick: gonder }, f.eski ? 'Kaydet' : 'Fişi as')));
}

// ---------- QR ----------
const qrAdresi = (erisim) => `${location.origin}${location.pathname}#${erisimYaz(erisim)}`;
function qrTuvali(metin) {
  const q = qrcode(0, 'M');
  q.addData(metin);
  q.make();
  const n = q.getModuleCount(), b = 12, t = h('canvas', { class: 'qr', role: 'img', 'aria-label': 'ibADP QR kodu' });
  t.width = t.height = (n + 8) * b;
  const c = t.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, t.width, t.height);
  c.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) c.fillRect((x + 4) * b, (y + 4) * b, b, b);
  return t;
}
function qrIcerigi(erisim) {
  const t = qrTuvali(qrAdresi(erisim));
  return [t, h('div', { class: 'dugmeler' },
    h('button', { type: 'button', class: 'birincil', onclick: () => t.toBlob((b) => { const u = URL.createObjectURL(b); h('a', { href: u, download: 'ibadp-qr.png' }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }) }, 'QR\'ı indir'),
    h('button', { type: 'button', class: 'ikincil', onclick: () => kopyala(qrAdresi(erisim), 'Bağlantı') }, 'Bağlantıyı kopyala'))];
}
async function qrYenile(token) {
  const e = await ortak.yenile(token);
  // Sohbet taşınamazsa QR yine de değişir; yeni sohbet boş başlar.
  try { await sohbet.yenile(token, e.anahtar); } catch (x) { console.error(x); sohbet.sunucu = null; }
  return e;
}
function qrPenceresi() {
  const kutu = h('div', {});
  const goster = (e) => kutu.replaceChildren(...qrIcerigi(e));
  goster(ortak.erisim);
  pencere('QR kodu', h('p', {}, 'Bunu okutan herkes IBAN\'ları görür ve fişleri değiştirebilir. Yalnızca arkadaşlarınla paylaş.'), kutu,
    h('details', {}, h('summary', {}, 'QR yanlış birinin eline geçtiyse'), tokenFormu('QR\'ı değiştir', async (token) => {
      const e = await qrYenile(token);
      baglan(e);
      goster(e);
      bildir('QR değişti, yenisini paylaş');
    })));
}
const tokenAdresi = (repo) => `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: 'ibadp', description: `${repo} deposuna fiş kayıtlarını yazar`, expires_in: 'none', contents: 'write' })}`;
function tokenFormu(dugme, yap, repo = ortak?.erisim.repo) {
  const token = h('input', { type: 'password', class: 'mono', autocomplete: 'off', placeholder: 'github_pat_…', required: true });
  const hata = h('p', { class: 'hata', role: 'alert' });
  const b = h('button', { class: 'birincil' }, dugme);
  return h('form', { onsubmit: async (e) => {
    e.preventDefault();
    hata.textContent = '';
    b.disabled = true;
    try { await yap(token.value.trim()); token.value = ''; } catch (x) { hata.textContent = hataMetni(x, true); } finally { b.disabled = false; }
  } },
    h('p', {}, h('a', { href: tokenAdresi(repo), target: '_blank', rel: 'noopener' }, 'Yeni bir token oluştur'), `, yalnızca ${repo} deposunu seç ve buraya yapıştır. Eski token'ı GitHub'dan sil; silmezsen eski QR eski kayıtları görmeye devam eder.`),
    alan('Yeni token', token), hata, h('div', { class: 'dugmeler' }, b));
}

// ---------- kilit ve kurulum ----------
function kilitGorunumu(hata) {
  const eskiErisim = hata?.message === 'token' ? ortak?.erisim : null;
  return h('main', { class: 'aski-sayfa kilit' }, h('div', { class: 'ray' }, h('div', { class: 'goz' }, h('article', { class: 'fis beyaz' }, h('div', { class: 'kagit bos' },
    h('h1', {}, 'ibADP'),
    h('p', {}, hata ? hataMetni(hata) : 'Fişler ve IBAN\'lar yalnızca QR kodu okutunca açılır. Telefonunun kamerasını QR koda tut.'),
    hata && hata.message !== 'token' && hata.message !== 'eski-qr' && h('button', { type: 'button', class: 'birincil', onclick: () => location.reload() }, 'Tekrar dene'),
    eskiErisim && h('details', {}, h('summary', {}, 'Askıyı sen kurduysan'), tokenFormu('Yeni QR oluştur', async (token) => {
      const e = await qrYenile(token);
      await baslat(e);
      qrPenceresi();
    })),
    (!hata || hata.message === 'eski-qr') && h('button', { type: 'button', class: 'baglanti', onclick: () => { oturum.yaz(''); ortak = null; sohbet = null; kok.replaceChildren(kurulumGorunumu()); scrollTo(0, 0); } }, hata ? 'Askıyı ben kurdum, QR kayboldu' : 'İlk kez kuruyorum')))), h('div', { class: 'ray-sonu' })));
}

function kurulumGorunumu() {
  const tahmin = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const sahip = h('input', { value: tahmin, required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: false });
  const repo = h('input', { value: 'ibadp-kayit', required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, oninput: () => baglantilar() });
  const token = h('input', { type: 'password', class: 'mono', required: true, autocomplete: 'off', placeholder: 'github_pat_…' });
  const hata = h('p', { class: 'hata', role: 'alert' });
  const depoBag = h('a', { target: '_blank', rel: 'noopener' }, 'Gizli depoyu oluştur');
  const tokenBag = h('a', { target: '_blank', rel: 'noopener' }, 'Token\'ı oluştur');
  const baglantilar = () => {
    depoBag.href = `https://github.com/new?${new URLSearchParams({ name: repo.value.trim(), visibility: 'private', description: 'ibadp kayıtları (şifreli)' })}`;
    tokenBag.href = tokenAdresi(repo.value.trim());
  };
  baglantilar();
  // Yarıda kalan kurulum aynı anahtarla sürdürülebilsin.
  const anahtar = yeniAnahtar();
  let bastan = false;
  const dugme = h('button', { class: 'birincil' }, 'Askıyı kur');
  return h('main', { class: 'sayfa kurulum' }, h('div', { class: 'sayfa-ust' }, h('h1', {}, 'Askıyı kur'), h('button', { type: 'button', class: 'baglanti', onclick: () => kok.replaceChildren(kilitGorunumu()) }, 'Vazgeç')),
    h('p', {}, 'Bunu bir kez yapacaksın. Sonunda arkadaşlarına okutacağın QR çıkacak.'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      hata.textContent = '';
      dugme.disabled = true;
      const erisim = { anahtar, sahip: sahip.value.trim(), repo: repo.value.trim(), token: token.value.trim() };
      try {
        const o = new Ortak(erisim);
        const y = await o.istek('');
        if (y.status === 404) throw new ErisimHatasi('repo');
        if (!(await y.json()).private) throw new Error('Bu depo herkese açık. Ayarlarından gizli yap.');
        try { await o.tazele(); } catch (x) {
          if (x.message !== 'eski-qr') throw x;
          if (!bastan) {
            bastan = true;
            dugme.textContent = 'Baştan kur';
            throw new Error('Bu depoda daha önce kurulmuş bir askı var. QR\'ı sendeyse onu okut. Yoksa "Baştan kur"a bas: eski QR çalışmaz, içindeki fişler ve IBAN\'lar silinir.');
          }
          o.sha = x.sha;
          o.sunucu = bosDurum();
        }
        await o.degistir(() => {});
        await baslat(erisim);
        qrPenceresi();
      } catch (x) { hata.textContent = hataMetni(x, true); } finally { dugme.disabled = false; }
    } },
      h('ol', {},
        h('li', {}, h('p', {}, depoBag, '. Kayıtlar şifreli olarak burada duracak. Adını değiştirme, "Private" seçili kalsın.')),
        h('li', {}, h('p', {}, tokenBag, '. "Only select repositories" altında yalnızca bu depoyu seç. İzin hazır gelir: "Contents: Read and write".')),
        h('li', {}, h('p', {}, 'Oluşan token\'ı buraya yapıştır.'), alan('GitHub kullanıcı adın', sahip), alan('Depo adı', repo), alan('Token', token), hata, h('div', { class: 'dugmeler' }, dugme)))));
}

// ---------- çerçeve ----------
function gec(nereye) { gorunum = nereye; ciz(); scrollTo(0, 0); }

function ciz() {
  const d = ortak?.durum;
  if (!d) return;
  const kaydirma = document.querySelector('.ray')?.scrollLeft || 0;
  const eskiGorunum = document.body.dataset.gorunum;
  document.body.dataset.gorunum = gorunum;
  const ben = benId() && kisiBul(d, benId());
  const sekme = (ad, metin) => h('button', { type: 'button', 'aria-current': gorunum === ad ? 'page' : null, onclick: () => { form = null; gec(ad); } }, metin);
  kok.replaceChildren(
    h('header', { class: 'tepe' }, h('h1', {}, 'ibADP'),
      h('nav', { 'aria-label': 'Sayfalar' }, sekme('aski', 'Askı'), sekme('borc', 'Borçlar'), h('button', { type: 'button', class: 'genis', 'aria-current': gorunum === 'ibanlar' ? 'page' : null, onclick: () => { form = null; gec('ibanlar'); } }, 'IBAN\'lar'), sekme('sohbet', ['Sohbet', h('span', { class: 'rozet', hidden: true })]), sekme('depo', 'Depo'), h('button', { type: 'button', class: 'as', onclick: () => formuAc() }, 'Fiş as')),
      h('div', { class: 'tepe-sag' }, h('button', { type: 'button', class: 'baglanti dar', onclick: () => { form = null; gec('ibanlar'); } }, 'IBAN\'lar'), h('button', { type: 'button', class: 'baglanti', onclick: benPenceresi }, ben ? ben.ad : 'Sen kimsin?'), h('button', { type: 'button', class: 'baglanti', onclick: qrPenceresi }, 'QR'))),
    h('main', {}, gorunum === 'form' ? formGorunumu(d) : gorunum === 'ibanlar' ? ibanGorunumu(d) : gorunum === 'borc' ? borcGorunumu(d) : gorunum === 'sohbet' ? sohbetGorunumu(d) : gorunum === 'depo' ? depoGorunumu(d) : askiGorunumu(d)));
  rozetCiz();
  if (eskiGorunum === gorunum) { const r = document.querySelector('.ray'); if (r) r.scrollLeft = kaydirma; }
}

/** Yeni ödemeleri ve tamamlanan fişleri bulur; canlandırma için işaretler. */
function degisti() {
  const d = ortak.durum;
  if (onceki) {
    const eski = new Map(onceki.fisler.map((f) => [f.id, f]));
    for (const f of d.fisler) {
      const e = eski.get(f.id);
      if (!e) continue;
      for (const id of Object.keys(f.odendi)) if (!e.odendi[id]) yeniCizgi.add(`${f.id}/${id}`);
      if (f.bitti && !e.bitti && gorunum === 'aski') {
        kopan.add(f.id);
        setTimeout(() => { kopan.delete(f.id); bildir(`${f.yer} fişi kapandı, ${kimin(kisiBul(d, f.sahip).ad)} deposuna gitti`); if (gorunum !== 'form' && gorunum !== 'sohbet') ciz(); }, azHareket ? 0 : 1700);
      }
    }
  }
  const ayni = onceki && JSON.stringify(onceki) === JSON.stringify(d);
  onceki = d;
  if (!ayni && gorunum === 'sohbet') sohbetTazele(); else if (!ayni && gorunum !== 'form') ciz();
}

function baglan(erisim) {
  const eskiDurum = ortak?.sunucu;
  ortak = new Ortak(erisim);
  ortak.degisince = degisti;
  if (eskiDurum) ortak.sunucu = eskiDurum;
  const eskiSohbet = sohbet?.sunucu;
  sohbet = new Ortak(erisim, 'sohbet.bin', bosSohbet);
  sohbet.degisince = () => sohbetTazele();
  if (eskiSohbet) sohbet.sunucu = eskiSohbet;
  sohbetYokla();
  oturum.yaz(erisimYaz(erisim));
}

async function baslat(erisim) {
  baglan(erisim);
  onceki = null;
  await ortak.tazele();
  gorunum = 'aski';
  onceki = ortak.durum;
  ciz();
  if (!benId() && aktifKisiler(ortak.durum).length) benPenceresi();
}

async function yokla() {
  if (!ortak?.sunucu || document.hidden || ortak.bekleyen.length) return;
  try { if (await ortak.tazele()) degisti(); } catch (e) { if (e instanceof ErisimHatasi) kok.replaceChildren(kilitGorunumu(e)); }
}
setInterval(yokla, 7000);
document.addEventListener('visibilitychange', () => { yokla(); sohbetYokla(); });
document.addEventListener('paste', (e) => {
  const g = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (g.length && ortak?.sunucu) { if (gorunum !== 'form') formuAc(); if (form) gorselleriOku(g); }
});
addEventListener('beforeunload', (e) => { if (ortak?.bekleyen.length || sohbet?.bekleyen.length || (form && form.kalemler.length)) e.preventDefault(); });
addEventListener('hashchange', () => { if (erisimOku(location.hash)) ac(); });

async function ac() {
  // Anahtar adres çubuğunda ve geçmişte kalmasın; yalnızca bu sekme açıkken hatırlanır.
  const erisim = erisimOku(location.hash) || erisimOku(oturum.oku());
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (!erisim) { kok.replaceChildren(kilitGorunumu()); return; }
  kok.replaceChildren(h('main', { class: 'aski-sayfa kilit' }, h('div', { class: 'ray' }, h('div', { class: 'goz' }, h('article', { class: 'fis beyaz' }, h('div', { class: 'kagit bos' }, h('h1', {}, 'ibADP'), h('p', {}, 'Fişler getiriliyor.')))), h('div', { class: 'ray-sonu' }))));
  try { await baslat(erisim); } catch (e) { console.error(e); kok.replaceChildren(kilitGorunumu(e)); }
}
ac();
