#!/usr/bin/env node
'use strict';
/*
 * Tek Kasa - yerel sunucu (Node.js 20+, bağımlılık yok)
 * Yalnız 127.0.0.1 dinler. Defter ve API anahtarları parolayla (scrypt + AES-256-GCM) şifrelenip veri/ klasöründe durur.
 */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), C = require('node:crypto'), B = require('./src/baglanti.js');
const KOK = __dirname, DOSYA = { '/': 'index.html', '/index.html': 'index.html', '/src/style.css': 0, '/src/cekirdek.js': 0, '/src/baglanti.js': 0, '/src/ornek.js': 0, '/src/app.js': 0 }, TUR = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms)), hata = (kod, m) => Object.assign(new Error(m), { kod });

function kasa(dizin) {
  const yol = path.join(dizin, 'kasa.json'); let anahtar = null, tuz = null, ic = null;
  const turet = (p, t) => C.scryptSync(p.normalize('NFC'), t, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 1 << 26 });
  function yaz() {
    const iv = C.randomBytes(12), s = C.createCipheriv('aes-256-gcm', anahtar, iv), veri = Buffer.concat([s.update(JSON.stringify(ic), 'utf8'), s.final()]);
    fs.mkdirSync(dizin, { recursive: true, mode: 0o700 }); if (fs.existsSync(yol)) { const g = path.join(dizin, `yedek-${new Date().toISOString().slice(0, 10)}.json`); if (!fs.existsSync(g)) fs.copyFileSync(yol, g); fs.readdirSync(dizin).filter((f) => /^yedek-.*\.json$/.test(f)).sort().slice(0, -30).forEach((f) => fs.unlinkSync(path.join(dizin, f))); }
    fs.writeFileSync(yol + '.yeni', JSON.stringify({ v: 1, tuz: tuz.toString('base64'), iv: iv.toString('base64'), mac: s.getAuthTag().toString('base64'), veri: veri.toString('base64') }), { mode: 0o600 }); fs.renameSync(yol + '.yeni', yol); // yarım yazılmış dosya kalmaz
  }
  return {
    varMi: () => fs.existsSync(yol), acik: () => !!ic, ic: () => ic, yaz, kapat() { anahtar = ic = null; },
    ac(parola) {
      if (typeof parola !== 'string' || parola.length < 10) throw hata(400, 'Parola en az 10 karakter olmalı.');
      if (!fs.existsSync(yol)) { tuz = C.randomBytes(16); anahtar = turet(parola, tuz); ic = { surum: 0, defter: null, sir: {} }; yaz(); return; }
      const j = JSON.parse(fs.readFileSync(yol, 'utf8')), b = (x) => Buffer.from(x, 'base64'), t = b(j.tuz), a = turet(parola, t); try { const s = C.createDecipheriv('aes-256-gcm', a, b(j.iv)); s.setAuthTag(b(j.mac)); ic = JSON.parse(Buffer.concat([s.update(b(j.veri)), s.final()]).toString('utf8')); } catch { throw hata(403, 'Parola yanlış ya da dosya bozulmuş.'); } tuz = t; anahtar = a;
    },
  };
}

/** 429 ve 5xx'te bekleyip yeniden dener; hata metnine anahtar sızdırmaz */
async function iste(url, o = {}, dene = 4, ara = 1500) {
  for (let i = 1; ; i++) {
    let r; try { r = await fetch(url, { ...o, redirect: 'error', signal: AbortSignal.timeout(30000) }); } catch (e) { if (i < dene) { await bekle(ara * i); continue; } throw hata(502, `${new URL(url).host} adresine ulaşılamadı.`); }
    if ((r.status === 429 || r.status >= 500) && i < dene) { await bekle(ara * i); continue; } if (!r.ok) throw hata(502, `${new URL(url).host} ${r.status} döndürdü${r.status === 401 || r.status === 403 ? ': API bilgilerini denetle' : ''}.`); return r;
  }
}
async function trendyolCek(sir, gun, adres, ara) {
  const h = { Authorization: 'Basic ' + Buffer.from(`${sir.anahtar}:${sir.gizli}`).toString('base64'), 'User-Agent': `${sir.satici} - SelfIntegration`, storeFrontCode: sir.magaza || 'TR' }, kok = `${adres}/integration/order/sellers/${encodeURIComponent(sir.satici)}`, son = Date.now(), paket = [], talep = [];
  for (let b = son - gun * 864e5; b < son; b += 14 * 864e5) for (const [yol, dizi] of [['v2/orders', paket], ['claims', talep]]) for (let s = 0; ; s++) { // en çok iki haftalık aralık
    const j = await (await iste(`${kok}/${yol}?${new URLSearchParams({ startDate: Math.floor(b), endDate: Math.floor(Math.min(son, b + 14 * 864e5)), page: s, size: 200, ...(yol === 'claims' ? {} : { orderByField: 'PackageLastModifiedDate', orderByDirection: 'ASC' }) })}`, { headers: h }, 4, ara)).json();
    if (j.totalElements > 10000) throw hata(502, 'Trendyol bu aralıkta 10.000 kayıttan fazlasını vermiyor; gün sayısını azalt.'); dizi.push(...(j.content || [])); if (s + 1 >= (j.totalPages || 1)) break;
  }
  const siparis = paket.map(B.trendyol).filter(Boolean); return { siparis, iade: talep.map((c) => B.trendyolIade(c, siparis)).filter(Boolean), atlanan: paket.length - siparis.length };
}
async function amazonCek(sir, gun, adres, ara, urun) {
  const t = await (await iste(adres.giris, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: sir.yenileme, client_id: sir.anahtar, client_secret: sir.gizli }) }, 4, ara)).json(), out = []; let tok = '', top = 0;
  do { const q = new URLSearchParams({ marketplaceIds: sir.pazar || 'A33AVAJ2PDY3EV', includedData: 'BUYER,RECIPIENT,PROCEEDS,FULFILLMENT,PACKAGES', maxResultsPerPage: 100, ...(tok ? { paginationToken: tok } : {}), lastUpdatedAfter: new Date(Math.floor(Date.now() / 6e4) * 6e4 - gun * 864e5).toISOString() }), j = await (await iste(`${adres.kok}/orders/2026-01-01/orders?${q}`, { headers: { 'x-amz-access-token': t.access_token, 'User-Agent': 'TekKasa/1.0 (Language=JavaScript)' } }, 5, ara)).json(); top += (j.orders || []).length; out.push(...(j.orders || []).map((o) => B.amazon(o, urun)).filter(Boolean)); tok = (j.pagination || {}).nextToken || ''; } while (tok);
  return { siparis: out, iade: [], atlanan: top - out.length };
}

function kur({ dizin = path.join(KOK, 'veri'), giden = path.join(KOK, 'giden'), adres = {}, ara = 1500 } = {}) {
  const K = kasa(dizin), A = { trendyol: 'https://apigw.trendyol.com', amazon: { giris: 'https://api.amazon.com/auth/o2/token', kok: 'https://sellingpartnerapi-eu.amazon.com' }, ...adres }; let oturum = null, yanlis = 0;
  const ALAN = { trendyol: ['satici', 'anahtar', 'gizli', 'magaza'], amazon: ['anahtar', 'gizli', 'yenileme', 'pazar'], entegrator: ['adres', 'yetki'] };
  const api = {
    async durum() { return { kurulu: K.varMi() }; },
    async ac(g) { if (yanlis) await bekle(Math.min(8000, 250 * 2 ** yanlis)); try { K.ac(g.parola); yanlis = 0; } catch (e) { yanlis++; throw e; } oturum = C.randomBytes(32).toString('hex'); return { oturum }; },
    async kilitle() { K.kapat(); oturum = null; return {}; },
    async oku() { const i = K.ic(); return { surum: i.surum, defter: i.defter, bagli: Object.fromEntries(Object.keys(ALAN).map((k) => [k, !!i.sir[k]])) }; }, // anahtarlar tarayıcıya hiç dönmez
    async kaydet(g) { const i = K.ic(); if (!g.defter || g.defter.surum !== 1) throw hata(400, 'Defter biçimi tanınmadı.'); if (g.surum !== i.surum) throw hata(409, 'Defter başka bir sekmede değişmiş. Sayfayı yenile.'); i.defter = g.defter; i.surum++; K.yaz(); return { surum: i.surum }; },
    async bagla(g) { const a = ALAN[g.kanal]; if (!a) throw hata(400, 'Kanal tanınmadı.'); const o = {}; a.forEach((k) => { o[k] = String((g.bilgi || {})[k] || '').trim().slice(0, 2000); if (/[\r\n]/.test(o[k])) throw hata(400, 'Bilgide satır sonu olamaz.'); }); const bos = Object.values(o).every((x) => !x); if (g.kanal === 'entegrator' && !bos && !/^https:\/\//.test(o.adres) && !/^http:\/\/127\.0\.0\.1[:/]/.test(o.adres)) throw hata(400, 'Entegratör adresi https:// ile başlamalı.'); if (bos) delete K.ic().sir[g.kanal]; else K.ic().sir[g.kanal] = o; K.yaz(); return {}; },
    async cek(g) { const s = K.ic().sir[g.kanal], gun = Math.min(30, Math.max(1, Number(g.gun) || 7)); if (!s) throw hata(400, 'Bu kanal bağlı değil.'); if (g.kanal === 'trendyol') return trendyolCek(s, gun, A.trendyol, ara); if (g.kanal === 'amazon') return amazonCek(s, gun, A.amazon, ara, (K.ic().defter || {}).urun); throw hata(400, 'Bu kanal çekilemez.'); },
    /** Belgeyi giden/ klasörüne yazar; entegratör adresi tanımlıysa oraya da gönderir */
    async gonder(g) { if (!/^[A-Z0-9]{3}20\d{11}$/.test(g.no || '') || typeof g.xml !== 'string' || !g.xml.startsWith('<?xml')) throw hata(400, 'Belge geçersiz.'); fs.mkdirSync(giden, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(giden, g.no + '.xml'), g.xml, { mode: 0o600 }); const e = K.ic().sir.entegrator; if (!e) return { durum: 'klasor' }; await iste(e.adres, { method: 'POST', headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Idempotency-Key': g.no, ...(e.yetki ? { Authorization: e.yetki } : {}) }, body: g.xml }, 1, ara); return { durum: 'gonderildi' }; }, // çift gönderim olmasın diye yeniden denenmez
  };
  const s = http.createServer(async (q, r) => {
    const yanit = (kod, tur, govde) => { r.writeHead(kod, { 'Content-Type': tur + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin' }); r.end(govde); }, js = (kod, o) => yanit(kod, 'application/json', JSON.stringify(o));
    try {
      const port = s.address().port; if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(q.headers.host)) return js(403, { hata: 'Adres kabul edilmedi.' }); // DNS yeniden bağlama
      const yol = q.url.split('?')[0]; if (q.method === 'GET' && yol in DOSYA) { const f = DOSYA[yol] || yol.slice(1); return yanit(200, TUR[f.split('.').pop()], fs.readFileSync(path.join(KOK, f))); }
      const ad = yol.replace(/^\/api\//, ''); if (q.method !== 'POST' || !yol.startsWith('/api/') || !Object.hasOwn(api, ad)) return js(404, { hata: 'Bulunamadı.' });
      if ((q.headers.origin && q.headers.origin !== `http://${q.headers.host}`) || !/^application\/json/.test(q.headers['content-type'] || '')) return js(403, { hata: 'İstek kabul edilmedi.' });
      const acik = ad === 'durum' || ad === 'ac', tok = Buffer.from(String(q.headers['x-oturum'] || '')), dog = Buffer.from(oturum || ''); if (!acik && (!oturum || tok.length !== dog.length || !C.timingSafeEqual(tok, dog))) return js(401, { hata: 'Kasa kilitli.' });
      let boy = 0; const par = []; for await (const p of q) { boy += p.length; if (boy > 64 * 1024 * 1024) return js(413, { hata: 'Çok büyük.' }); par.push(p); } let g; try { g = JSON.parse(Buffer.concat(par).toString('utf8') || '{}'); } catch { return js(400, { hata: 'JSON okunamadı.' }); }
      js(200, await api[ad](g));
    } catch (e) { if (!e.kod) console.error(e); js(e.kod || 500, { hata: e.kod ? e.message : 'Beklenmeyen hata; ayrıntı sunucu penceresinde.' }); }
  }); return s;
}
module.exports = { kur, kasa };
if (require.main === module) { const port = Number(process.env.PORT) || 4161; kur().listen(port, '127.0.0.1', () => console.log(`Tek Kasa hazır: http://127.0.0.1:${port}\nKapatmak için Ctrl+C.`)).on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `${port} kapısı dolu. PORT=4162 node sunucu.js dene.` : e.message); process.exit(1); }); }
