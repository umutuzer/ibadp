// Ortak kayıt. Kişiler ve fişler tek bir dosyada, şifreli olarak gizli bir GitHub deposunda durur.
// Şifre anahtarı ve erişim token'ı yalnızca QR koddaki bağlantının # sonrasında bulunur;
// tarayıcılar bu bölümü hiçbir sunucuya göndermez.

const API = 'https://api.github.com';
const DOSYA = 'aski.bin';

const b64 = (dizi) => { let s = ''; for (let i = 0; i < dizi.length; i += 8192) s += String.fromCharCode(...dizi.subarray(i, i + 8192)); return btoa(s); };
const b64ten = (s) => Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0));
const urlB64 = (dizi) => b64(dizi).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const urlB64ten = (s) => b64ten(s.replace(/-/g, '+').replace(/_/g, '/'));

export const yeniAnahtar = () => urlB64(crypto.getRandomValues(new Uint8Array(16)));
export const yeniId = () => urlB64(crypto.getRandomValues(new Uint8Array(6)));
export const bosSohbet = () => ({ s: 1, mesajlar: [] });
export const bosDurum = () => ({ s: 1, kisiler: [], fisler: [] });

export const erisimYaz = ({ anahtar, sahip, repo, token }) => [anahtar, sahip, repo, token].join('~');
export function erisimOku(parca) {
  const [anahtar, sahip, repo, token, fazla] = decodeURIComponent(String(parca || '').replace(/^#/, '')).split('~');
  if (!token || fazla !== undefined || !/^[\w-]{22}$/.test(anahtar)) return null;
  return { anahtar, sahip, repo, token };
}

async function akistanGecir(veri, akis) {
  return new Uint8Array(await new Response(new Blob([veri]).stream().pipeThrough(akis)).arrayBuffer());
}

// Üzerine yazdığımız sürümler: GitHub kısa süre bunları geri verebilir.
const eskiler = new Set();

export class ErisimHatasi extends Error {}
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

export class Ortak {
  constructor(erisim, dosya = DOSYA, bos = bosDurum) {
    this.erisim = erisim;
    this.dosya = dosya;
    this.bos = bos;
    this.sunucu = null;      // GitHub'daki son hal
    this.sha = null;
    this.etag = null;
    this.bekleyen = [];
    this.kuyruk = Promise.resolve();
    this.degisince = () => {};
  }

  /** Henüz kaydedilmemiş değişiklikler de uygulanmış hal. */
  get durum() {
    if (!this.sunucu) return null;
    const d = structuredClone(this.sunucu);
    for (const fn of this.bekleyen) fn(d);
    return d;
  }

  async #anahtar() {
    return this._k ??= await crypto.subtle.importKey('raw', urlB64ten(this.erisim.anahtar), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  async #sifrele(durum) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const duz = await akistanGecir(new TextEncoder().encode(JSON.stringify(durum)), new CompressionStream('gzip'));
    const gizli = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.#anahtar(), duz));
    const hepsi = new Uint8Array(12 + gizli.length);
    hepsi.set(iv);
    hepsi.set(gizli, 12);
    // GitHub, ikili dosyaları okurken bozuyor. Bu yüzden dosyaya düz metin (base64) yazılır.
    return btoa(b64(hepsi));
  }

  async #coz(metin) {
    let duz;
    try {
      const d = b64ten(atob(metin.replace(/\s/g, '')));
      duz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.subarray(0, 12) }, await this.#anahtar(), d.subarray(12));
    } catch { throw new ErisimHatasi('eski-qr'); }
    return JSON.parse(new TextDecoder().decode(await akistanGecir(duz, new DecompressionStream('gzip'))));
  }

  async istek(yol, secenek = {}) {
    const { sahip, repo, token } = this.erisim;
    const y = await fetch(`${API}/repos/${encodeURIComponent(sahip)}/${encodeURIComponent(repo)}${yol}`, {
      cache: 'no-store', ...secenek,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...secenek.headers },
    });
    if (y.status === 401) throw new ErisimHatasi('token');
    if ((y.status === 403 || y.status === 429) && y.headers.get('x-ratelimit-remaining') === '0') throw new Error('GitHub sınırı doldu, birkaç dakika sonra tekrar dene.');
    if (y.status === 403) throw new ErisimHatasi('yetki');
    return y;
  }

  /** Değişiklik varsa indirir. İlk kullanımda dosya yoksa boş başlar. */
  async tazele() {
    const y = await this.istek(`/contents/${this.dosya}`, this.etag ? { headers: { 'If-None-Match': this.etag } } : {});
    if (y.status === 304) return false;
    if (y.status === 404) {
      if (this.sunucu) return false;
      if ((await this.istek('')).status === 404) throw new ErisimHatasi('repo');
      this.sunucu ??= this.bos();
      return true;
    }
    if (!y.ok) throw new Error(`GitHub yanıt vermedi (${y.status}).`);
    const j = await y.json();
    if (j.sha === this.sha) return false;
    if (eskiler.has(j.sha)) {
      if (this.sunucu) return false;
      await bekle(1200);
      return this.tazele();
    }
    try { this.sunucu = await this.#coz(j.content); } catch (e) { e.sha = j.sha; throw e; }
    this.sha = j.sha;
    this.etag = y.headers.get('etag');
    return true;
  }

  async #gonder(durum) {
    const y = await this.istek(`/contents/${this.dosya}`, {
      method: 'PUT',
      body: JSON.stringify({ message: 'Askı güncellendi', content: await this.#sifrele(durum), ...(this.sha ? { sha: this.sha } : {}) }),
    });
    if (y.status === 409 || y.status === 422) return false;
    if (y.status === 404) throw new ErisimHatasi('yetki');
    if (!y.ok) throw new Error(`Kaydedilemedi (${y.status}).`);
    if (this.sha) eskiler.add(this.sha);
    this.sha = (await y.json()).content.sha;
    this.etag = null;
    this.sunucu = durum;
    return true;
  }

  /**
   * Değişikliği hemen ekranda gösterir, sonra kaydeder. Bu arada başka biri yazdıysa
   * onun son hali indirilip değişiklik onun üstüne yeniden uygulanır.
   */
  degistir(fn) {
    this.bekleyen.push(fn);
    this.degisince();
    const is = this.kuyruk.then(async () => {
      try {
        for (let deneme = 0; deneme < 7; deneme++) {
          const d = structuredClone(this.sunucu);
          fn(d);
          if (await this.#gonder(d)) return;
          await bekle(250 * 2 ** deneme * (0.6 + Math.random() * 0.8));
          await this.tazele();
        }
        throw new Error('Aynı anda çok değişiklik oldu, tekrar dene.');
      } finally {
        this.bekleyen.splice(this.bekleyen.indexOf(fn), 1);
        this.degisince();
      }
    });
    this.kuyruk = is.catch(() => {});
    return is;
  }

  /** Yeni token ve yeni şifreyle kaydeder; eski QR artık kayıtları açamaz. */
  async yenile(token, anahtar = yeniAnahtar()) {
    const yeni = new Ortak({ ...this.erisim, token, anahtar }, this.dosya, this.bos);
    const okur = new Ortak({ ...this.erisim, token }, this.dosya, this.bos);
    await this.kuyruk;
    await okur.tazele();
    if (!okur.sha) return yeni.erisim;
    yeni.sha = okur.sha;
    if (!(await yeni.#gonder(okur.sunucu))) throw new Error('Tam o sırada biri kayıt yaptı, tekrar dene.');
    return yeni.erisim;
  }
}
