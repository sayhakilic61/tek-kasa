/*
 * Tek Kasa - çekirdek
 * Tutarlar kuruş (tam sayı), oranlar onbinde birdir (%20 = 2000). Her satış bir vektördür:
 *   ciro = KDV + mal + komisyon + kargo + hizmet + kâr   (iadeler aynı vektörün eksilisi, tam iade tam sıfır)
 * Saf fonksiyonlar: DOM yok, ağ yok, bağımlılık yok.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Kasa = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /* TR varsayılan. Diğer ülkelerde yalnız vergi ve kâr hesabı yapılır, UBL-TR belgesi üretilmez. */
  const ULKE = {
    TR: { ad: 'Türkiye', para: 'TRY', oran: [2000, 1000, 100, 0], stopaj: 100, belge: true },
    DE: { ad: 'Almanya', para: 'EUR', oran: [1900, 700, 0], stopaj: 0 }, FR: { ad: 'Fransa', para: 'EUR', oran: [2000, 1000, 550, 210, 0], stopaj: 0 },
    NL: { ad: 'Hollanda', para: 'EUR', oran: [2100, 900, 0], stopaj: 0 }, OZEL: { ad: 'Kendi oranlarım', para: 'TRY', oran: [2000, 0], stopaj: 0 },
  };
  const KANAL = { trendyol: 'Trendyol', hepsiburada: 'Hepsiburada', amazon: 'Amazon', n11: 'N11', site: 'Kendi sitem' };
  const DURUM = { yeni: 'Hazırlanıyor', kargoda: 'Kargoda', teslim: 'Teslim edildi', iptal: 'İptal' }, SIRA = { yeni: 0, kargoda: 1, teslim: 2, iptal: 3 };
  const NIHAI = '11111111111';

  const yeni = () => ({ surum: 1, ayar: {
    ulke: 'TR', ozelOran: [2000, 0], ozelStopaj: 0, giderKdv: 2000, firma: { unvan: '', vkn: '', vd: '', adres: '', ilce: '', il: '', web: '' }, seri: { fatura: 'TKF', arsiv: 'TKA', gider: 'TKG' }, senaryo: 'TEMELFATURA',
    oto: { acik: false, an: 'kargoda', ust: 500000, bas: '' }, kargoVkn: {}, kanal: Object.fromEntries(Object.keys(KANAL).map((k) => [k, { komisyon: k === 'site' ? 0 : 1500, kargo: 0, hizmet: 0, iadeKargo: 0, stopaj: k !== 'site' }])) },
  urun: {}, siparis: {}, iade: {}, belge: {}, sayac: {}, gunluk: [] });
  const ulke = (d) => { const u = ULKE[d.ayar.ulke] || ULKE.TR; return d.ayar.ulke === 'OZEL' ? { ...u, oran: d.ayar.ozelOran, stopaj: d.ayar.ozelStopaj } : u; };

  /* --- sayı ve tarih --- */
  /** KDV dahil tutarı böler; matrah + kdv her zaman tutara eşittir */
  const ayir = (tutar, oran) => { const matrah = Math.round((tutar * 10000) / (10000 + oran)); return { matrah, kdv: tutar - matrah }; };
  /** Aynı orandaki satırların matrahı toplamdan bulunur, kuruşlar en büyük kalana göre satırlara dağıtılır */
  function dagit(satirlar) {
    const out = satirlar.map(() => 0), grup = new Map(); satirlar.forEach((s, i) => grup.set(s.oran, (grup.get(s.oran) || []).concat(i)));
    grup.forEach((ix, oran) => {
      const hedef = ayir(ix.reduce((t, i) => t + satirlar[i].tutar, 0), oran).matrah, ham = ix.map((i) => (satirlar[i].tutar * 10000) / (10000 + oran)); let kalan = hedef;
      ix.forEach((i, k) => { out[i] = Math.floor(ham[k]); kalan -= out[i]; }); ix.map((i, k) => [ham[k] - Math.floor(ham[k]), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, kalan).forEach(([, i]) => out[i]++);
    });
    return out;
  }
  /** n adetlik pay: önceki paylarla toplamı hiç kuruş kaybetmez */
  const pay = (x, adet, once, n) => Math.round((x * (once + n)) / adet) - Math.round((x * once) / adet);
  /** "1.234,56" "1,234.56" "₺1234,5" -> kuruş; anlaşılmazsa null */
  function kurus(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100 + Math.sign(v) * 1e-6) : null;
    let s = String(v ?? '').replace(/[^\d.,-]/g, ''); if (!/\d/.test(s) || /.-/.test(s)) return null;
    const son = Math.max(s.lastIndexOf(','), s.lastIndexOf('.')), tur = new Set(s.replace(/[^.,]/g, '')).size, tekrar = son >= 0 && s.split(s[son]).length > 2;
    if (son < 0 || (tur === 1 && (tekrar || s.length - son === 4))) s = s.replace(/[.,]/g, ''); else s = s.slice(0, son).replace(/[.,]/g, '') + '.' + s.slice(son + 1);
    const n = Number(s); return Number.isFinite(n) ? Math.round(n * 100 + Math.sign(n) * 1e-6) : null;
  }
  const iki = (x) => String(x).padStart(2, '0'), gunNo = (t) => Date.parse(t + 'T00:00:00Z') / 864e5, gunEkle = (t, n) => new Date((gunNo(t) + n) * 864e5).toISOString().slice(0, 10);
  /** GG.AA.YYYY, YYYY-AA-GG ya da epoch ms -> Türkiye takvim günü */
  function tarih(v) {
    if (typeof v === 'number' && v > 1e11) return new Date(v + 3 * 36e5).toISOString().slice(0, 10);
    const s = String(v ?? '').trim(); if (/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/.test(s)) return Number.isNaN(Date.parse(s)) ? null : tarih(Date.parse(s));
    const a = /^(\d{4})-(\d\d)-(\d\d)/.exec(s), b = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s), t = a ? `${a[1]}-${a[2]}-${a[3]}` : b ? `${b[3]}-${iki(b[2])}-${iki(b[1])}` : null;
    return t && !Number.isNaN(gunNo(t)) && gunEkle(t, 0) === t ? t : null;
  }
  const vknOk = (s) => { if (!/^\d{10}$/.test(s)) return false; let t = 0; for (let i = 0; i < 9; i++) { const x = (Number(s[i]) + 9 - i) % 10; t += x === 9 ? 9 : (x * 2 ** (9 - i)) % 9; } return (10 - (t % 10)) % 10 === Number(s[9]); };
  const tcknOk = (s) => { if (!/^[1-9]\d{10}$/.test(s)) return false; const h = [...s].map(Number), tek = h[0] + h[2] + h[4] + h[6] + h[8], cift = h[1] + h[3] + h[5] + h[7]; return (((tek * 7 - cift) % 10) + 10) % 10 === h[9] && h.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === h[10]; };

  /* --- defter --- */
  const not = (d, bugun, ne) => { d.gunluk.push([bugun, ne]); if (d.gunluk.length > 2000) d.gunluk.splice(0, d.gunluk.length - 2000); };
  const topla = (a, f) => a.reduce((t, x) => t + f(x), 0), sTutar = (s) => topla(s.satir, (x) => x.tutar);
  /** Aynı sipariş kaç kez gelirse gelsin bir kez yazılır; durum geri gitmez, faturası kesilenin tutarı değişmez */
  function siparisEkle(d, liste) {
    const r = { yeni: 0, guncel: 0, ayni: 0, uyari: [] };
    liste.forEach((s) => {
      const e = d.siparis[s.id]; if (!e) { d.siparis[s.id] = s; r.yeni++; return; }
      const once = JSON.stringify(e), fatura = faturasi(d, s.id);
      if (sTutar(e) !== sTutar(s)) { if (fatura) r.uyari.push(`${s.no}: faturası kesildikten sonra tutarı değişmiş, eski tutar korundu.`); else e.satir = s.satir; }
      if (SIRA[s.durum] > SIRA[e.durum]) e.durum = s.durum; if (s.kargo && s.kargo.tarih) e.kargo = { ...e.kargo, ...s.kargo }; if (s.disFatura) e.disFatura = true; if (!fatura) e.alici = s.alici;
      if (JSON.stringify(e) === once) r.ayni++; else r.guncel++;
    });
    return r;
  }
  /* Sipariş kendi belge ve iade numaralarını taşır: binlerce kayıtta her satır için bütün defter taranmaz */
  const iadeler = (d, sid) => ((d.siparis[sid] || {}).iade || []).map((x) => d.iade[x]).filter((i) => i && i.durum === 'kabul').sort((a, b) => a.sira - b.sira);
  /** Bir iadenin satır payları; önceki kabul edilen iadelerin üstünden hesaplanır */
  const onceki = (d, i, k) => topla(iadeler(d, i.siparis).filter((x) => i.durum !== 'kabul' || x.sira < i.sira), (x) => topla(x.satir.filter((y) => y.k === k), (y) => y.adet));

  /** Satırların taban sayıları: matrah, kdv, komisyon (KDV'li), mal maliyeti */
  function taban(d, s) {
    const m = dagit(s.satir), K = d.ayar.kanal[s.kanal];
    return s.satir.map((x, i) => { const u = d.urun[x.sku]; return { ...x, matrah: m[i], kdv: x.tutar - m[i], kom: Math.round((x.tutar * (x.komisyon ?? K.komisyon)) / 10000), mal: u && u.maliyet !== null ? u.maliyet * x.adet : 0, bilinmez: !u || u.maliyet === null }; });
  }
  const SIFIR = { ciro: 0, kdv: 0, mal: 0, komisyon: 0, kargo: 0, hizmet: 0, kar: 0, stopaj: 0, gider: 0, adet: 0 };
  const ekle = (a, b) => { const o = {}; Object.keys(SIFIR).forEach((k) => { o[k] = a[k] + b[k]; }); return o; };
  const net = (d, x) => ayir(x, d.ayar.giderKdv).matrah;
  const stopajV = (d, s, matrah) => (d.ayar.kanal[s.kanal].stopaj ? Math.round((matrah * ulke(d).stopaj) / 10000) : 0);
  function vektor(d, s, p) { // p: {ciro, matrah, kom, mal, kargo, hizmet, adet}, gider = pazaryerinin KDV'li kesintileri
    const v = { ciro: p.ciro, kdv: p.ciro - p.matrah, mal: p.mal, komisyon: net(d, p.kom), kargo: net(d, p.kargo), hizmet: net(d, p.hizmet), adet: p.adet, gider: p.kom + p.kargo + p.hizmet, stopaj: stopajV(d, s, p.matrah) };
    v.kar = p.matrah - v.mal - v.komisyon - v.kargo - v.hizmet; return v;
  }
  function satisV(d, s) {
    if (s.durum === 'iptal') return SIFIR; const t = taban(d, s), K = d.ayar.kanal[s.kanal];
    return vektor(d, s, { ciro: topla(t, (x) => x.tutar), matrah: topla(t, (x) => x.matrah), kom: topla(t, (x) => x.kom), mal: topla(t, (x) => x.mal), kargo: s.kargoGider ?? K.kargo, hizmet: K.hizmet, adet: topla(t, (x) => x.adet) });
  }
  const iadePay = (d, i) => { const s = d.siparis[i.siparis], t = taban(d, s); return i.satir.map((y) => { const x = t[y.k], o = onceki(d, i, y.k), f = (a) => pay(x[a], x.adet, o, y.adet); return { ...x, k: y.k, adet: y.adet, tutar: f('tutar'), matrah: f('matrah'), kom: f('kom'), mal: f('mal') }; }); };
  /** Kabul edilen iade: gelir, KDV, komisyon ve stopaj geri döner; giden kargo dönmez, iade kargosu eklenir, bozuk mal zarardır */
  function iadeV(d, i) {
    const s = d.siparis[i.siparis]; if (i.durum !== 'kabul' || !s || s.durum === 'iptal') return SIFIR; const p = iadePay(d, i), hep = taban(d, s), eski = iadeler(d, s.id).filter((x) => x.sira < i.sira).flatMap((x) => iadePay(d, x));
    const v = vektor(d, s, { ciro: -topla(p, (x) => x.tutar), matrah: -topla(p, (x) => x.matrah), kom: -topla(p, (x) => x.kom), mal: i.saglam ? -topla(p, (x) => x.mal) : 0, kargo: d.ayar.kanal[s.kanal].iadeKargo, hizmet: 0, adet: -topla(p, (x) => x.adet) });
    /* Yuvarlanan kalemler kalan tutarın farkından bulunur; böylece tam iadede kuruş artmaz */
    const fark = (a, f) => { const once = topla(hep, (x) => x[a]) - topla(eski, (x) => x[a]); return f(once - topla(p, (x) => x[a])) - f(once); }, k = fark('kom', (x) => net(d, x));
    if (v.stopaj) v.stopaj = fark('matrah', (x) => stopajV(d, s, x)); v.kar += v.komisyon - k; v.komisyon = k; return v;
  }
  const siparisNet = (d, s) => iadeler(d, s.id).reduce((v, i) => ekle(v, iadeV(d, i)), satisV(d, s));
  /** Pazaryerinden hesaba geçmesi beklenen tutar */
  const hakedis = (v) => v.ciro - v.gider - v.stopaj;

  /* --- belge --- */
  const faturasi = (d, sid) => ((d.siparis[sid] || {}).belge || []).map((x) => d.belge[x]).find((b) => b && b.tur !== 'GIDER' && b.durum !== 'iptal');
  const sonGun = (s) => (s.kargo && s.kargo.tarih ? gunEkle(s.kargo.tarih, 7) : null); // VUK 231/5: teslimden itibaren 7 gün, teslim günü sayılmaz
  function kontrol(d, s, bugun) {
    const h = [], u = [], f = d.ayar.firma, a = s.alici || {}, e = (x) => h.push(x), U = ulke(d);
    if (!U.belge) e('Belge üretimi yalnız Türkiye ayarında var.'); if (faturasi(d, s.id)) e('Faturası zaten kesilmiş.'); if (s.disFatura) e('Pazaryerinde başka bir fatura görünüyor; ikinci fatura kesilmez.'); if (s.durum === 'iptal') e('Sipariş iptal.');
    if (!f.unvan || !vknVarMi(f.vkn) || !f.vd || !f.adres || !f.il || !f.web) e('Firma bilgileri eksik (Ayarlar).');
    if (s.beklenen !== undefined && s.beklenen !== null && s.beklenen !== sTutar(s)) e('Satır toplamı pazaryerinin bildirdiği tutarla aynı değil.');
    if (s.para && s.para !== 'TRY') e(`Para birimi ${s.para}: döviz kuru gerektiren faturayı elle kes.`);
    s.satir.forEach((x) => { if (x.oran === null || x.oran === undefined) e(`${x.ad}: KDV oranı bilinmiyor (Ürünler).`); else if (!U.oran.includes(x.oran)) e(`${x.ad}: %${x.oran / 100} geçerli bir KDV oranı değil.`); else if (x.oran === 0) e(`${x.ad}: %0 KDV istisna kodu ister, elle kes.`); });
    if (a.kurumsal ? !vknVarMi(a.vkn) : a.tckn && a.tckn !== NIHAI && !tcknOk(a.tckn)) e(a.kurumsal ? 'Alıcının VKN/TCKN bilgisi yok ya da hatalı.' : 'Alıcının TCKN bilgisi hatalı.'); if (a.eFatura && !a.kurumsal) e('e-Fatura alıcısı işaretli ama kurumsal değil.');
    if (!a.ad || !a.adres || !a.il) e('Alıcının adı ya da adresi eksik.'); if (!a.kurumsal && (!a.tckn || a.tckn === NIHAI)) u.push('TCKN yok; nihai tüketici numarası (11111111111) yazılır.');
    if (!s.kargo || !s.kargo.tarih) e('Kargoya veriliş tarihi yok.'); else { if (!a.eFatura && !vknVarMi(d.ayar.kargoVkn[s.kargo.ad] || '')) e(`“${s.kargo.ad || 'Kargo'}” firmasının VKN’si yok (Ayarlar); internet satışında zorunlu.`); if (bugun > sonGun(s)) u.push(`7 günlük süre ${gunNo(bugun) - gunNo(sonGun(s))} gün geçmiş.`); if (s.kargo.tarih > bugun) e('Kargo tarihi gelecekte.'); }
    if (!h.length && !kalan(d, s).length) e('Ürünlerin tamamı iade edilmiş; fatura kesilmez.'); return { hata: h, uyari: u };
  }
  const vknVarMi = (x) => vknOk(x || '') || tcknOk(x || '');
  /** Faturaya girecek satırlar: önceden kabul edilmiş iadeler düşülür */
  function kalan(d, s) {
    const don = iadeler(d, s.id).flatMap((i) => iadePay(d, i)); return taban(d, s).map((x, k) => { const r = don.filter((y) => y.k === k), f = (a) => x[a] - topla(r, (y) => y[a]); return { sku: x.sku, ad: x.ad, oran: x.oran, adet: f('adet'), tutar: f('tutar'), matrah: f('matrah') }; }).filter((x) => x.adet > 0);
  }
  function numara(d, seri, bugun) { // boşluksuz sıra; sonraki numara öncekinden eski tarih taşıyamaz
    const k = seri + bugun.slice(0, 4), c = d.sayac[k] || { n: 0, son: '' }; if (bugun < c.son) throw new Error(`Son belge ${c.son} tarihli; daha eski tarihli belge kesilemez. Bilgisayarın saatini denetle.`); d.sayac[k] = { n: c.n + 1, son: bugun }; return k + String(c.n + 1).padStart(9, '0');
  }
  const uuid = () => globalThis.crypto.randomUUID();
  function faturaKes(d, sid, bugun) {
    const s = d.siparis[sid], k = kontrol(d, s, bugun); if (k.hata.length) throw new Error(k.hata.join(' '));
    const satir = kalan(d, s), tur = s.alici.eFatura ? 'EFATURA' : 'EARSIV', no = numara(d, tur === 'EFATURA' ? d.ayar.seri.fatura : d.ayar.seri.arsiv, bugun);
    d.belge[no] = { no, tur, ettn: uuid(), tarih: bugun, siparis: sid, siparisNo: s.no, durum: 'hazir', senaryo: tur === 'EFATURA' ? d.ayar.senaryo : 'EARSIVFATURA', firma: { ...d.ayar.firma }, alici: { ...s.alici }, odeme: { sekil: 'KREDIKARTI/BANKAKARTI', tarih: s.tarih, ...s.odeme }, kargo: { ...s.kargo, vkn: d.ayar.kargoVkn[s.kargo.ad] || '' }, kanal: s.kanal, satir };
    s.belge = (s.belge || []).concat(no); not(d, bugun, `${no} kesildi (${s.no})`); return d.belge[no];
  }
  /** Kurala uyanları keser, takılanları nedeniyle döndürür; hiçbir hatayı yutmaz */
  function otomatik(d, bugun) {
    const r = { kesilen: [], bekleyen: [] }; if (!d.ayar.oto.acik) return r;
    Object.values(d.siparis).filter((s) => s.durum !== 'iptal' && s.tarih >= (d.ayar.oto.bas || '') && SIRA[s.durum] >= SIRA[d.ayar.oto.an] && !s.disFatura && !faturasi(d, s.id) && s.satir.length).sort((a, b) => (a.kargo?.tarih || '9') < (b.kargo?.tarih || '9') ? -1 : 1).forEach((s) => {
      const k = kontrol(d, s, bugun); if (!k.hata.length && sTutar(s) > d.ayar.oto.ust) k.hata.push('Tutar otomatik kesim sınırının üstünde; sen onayla.');
      if (k.hata.length) r.bekleyen.push({ s, neden: k.hata }); else r.kesilen.push(faturaKes(d, s.id, bugun).no);
    }); return r;
  }
  function belgeIptal(d, no, neden, bugun) { const b = d.belge[no]; if (!b || b.durum === 'iptal') throw new Error('Belge bulunamadı ya da zaten iptal.'); if (!neden.trim()) throw new Error('İptal nedeni yaz.'); if (b.tur !== 'GIDER' && iadeler(d, b.siparis).some((i) => i.belge)) throw new Error('Bu faturaya bağlı iade var; önce onu geri al.'); b.durum = 'iptal'; b.neden = neden.slice(0, 200); not(d, bugun, `${no} iptal: ${b.neden}`); }

  /** İadede hangi belge gerekir? Alıcı mükellefse belgeyi alıcı düzenler; tüketicide gider pusulası ya da imzalı iade bölümü */
  function iadeKarar(d, i) {
    const s = d.siparis[i.siparis]; if (!ulke(d).belge) return { tur: 'YOK', ad: 'Belge üretilmez', aciklama: 'Belge kuralları yalnız Türkiye için tanımlı.' };
    if (!faturasi(d, s.id)) return s.disFatura ? { tur: 'DIS', ad: 'Dışarıda kesilmiş fatura', aciklama: 'Fatura başka programda kesilmiş; iade belgesini de orada düzenle.' } : { tur: 'YOK', ad: 'Belge gerekmez', aciklama: 'Fatura henüz kesilmemiş; iade edilen ürün faturaya hiç yazılmaz.' };
    if (s.alici.kurumsal) return { tur: 'ALICI', ad: 'Alıcının iade faturası', aciklama: 'Alıcı vergi mükellefi: iade faturasını o düzenler. Numarasını yazmadan iadeyi kapatma.' };
    return { tur: 'GIDER', ad: 'Gider pusulası', aciklama: 'Alıcı tüketici: gider pusulasını sen düzenlersin. Faturanın iade bölümü doldurulup imzalı geldiyse o belge yerine geçer.' };
  }
  function iadeEkle(d, i) {
    const s = d.siparis[i.siparis]; if (!s) throw new Error('İadenin siparişi bulunamadı.'); if (d.iade[i.id]) return false; if (!i.satir.length || i.satir.some((x) => !s.satir[x.k] || !Number.isInteger(x.adet) || x.adet < 1 || onceki(d, { siparis: s.id }, x.k) + x.adet > s.satir[x.k].adet)) throw new Error(`${s.no}: iade adedi satılandan fazla ya da geçersiz.`);
    d.iade[i.id] = { durum: 'bekliyor', saglam: true, neden: '', ...i }; s.iade = (s.iade || []).concat(i.id); return true;
  }
  function iadeKabul(d, id, sec, bugun) {
    const i = d.iade[id]; if (!i || i.durum !== 'bekliyor') throw new Error('Bu iade zaten sonuçlanmış.'); const s = d.siparis[i.siparis], k = iadeKarar(d, i);
    if (i.satir.some((x) => onceki(d, i, x.k) + x.adet > s.satir[x.k].adet)) throw new Error('İade adedi satılanı aşıyor.'); if (k.tur === 'ALICI' && !/^[A-Z0-9]{3}20\d{11}$/.test(sec.aliciNo || '')) throw new Error('Alıcının iade fatura numarası 16 hane olmalı (örnek: ABC2026000000001).');
    const satir = iadePay(d, i).map((x) => ({ sku: x.sku, ad: x.ad, oran: x.oran, adet: x.adet, tutar: x.tutar, matrah: x.matrah })), f = faturasi(d, s.id); let no = null;
    if (k.tur === 'GIDER' && !sec.imzali) { no = numara(d, d.ayar.seri.gider, bugun); d.belge[no] = { no, tur: 'GIDER', ettn: uuid(), tarih: bugun, siparis: s.id, siparisNo: s.no, durum: 'hazir', firma: { ...d.ayar.firma }, alici: { ...s.alici }, kanal: s.kanal, ilgili: f.no, satir }; s.belge = s.belge.concat(no); }
    Object.assign(i, { durum: 'kabul', sira: d.sira = (d.sira || 0) + 1, saglam: !!sec.saglam, tarih: bugun, belge: no || (k.tur === 'ALICI' ? sec.aliciNo : k.tur === 'GIDER' ? 'İmzalı iade bölümü' : null), belgeTur: k.tur, kdvSatir: satir });
    not(d, bugun, `${s.no} iadesi kabul edildi${i.belge ? ' (' + i.belge + ')' : ''}`); return i;
  }

  /* --- UBL-TR taslağı (imzasız; imzayı ve GİB'e iletimi entegratör yapar) --- */
  const X = (s) => String(s ?? '').replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD]/g, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
  const T = (k) => (k / 100).toFixed(2);
  function ubl(b) {
    if (b.tur === 'GIDER') throw new Error('Gider pusulası UBL faturası değildir.');
    const c = (n, v, a = '') => `<cbc:${n}${a}>${X(v)}</cbc:${n}>`, p = (n, k) => c(n, T(k), ' currencyID="TRY"'), g = (n, ...k) => `<cac:${n}>${k.join('')}</cac:${n}>`;
    const kimlik = (v) => g('PartyIdentification', c('ID', v, ` schemeID="${v.length === 10 ? 'VKN' : 'TCKN'}"`));
    const adres = (a) => g('PostalAddress', c('StreetName', a.adres), c('CitySubdivisionName', a.ilce || a.il), c('CityName', a.il), g('Country', c('Name', 'Türkiye')));
    const kisi = (ad) => { const w = ad.trim().split(/\s+/), soy = w.length > 1 ? w.pop() : '-'; return g('Person', c('FirstName', w.join(' ')), c('FamilyName', soy)); };
    const parti = (v, ad, a, vd, web) => g('Party', web ? c('WebsiteURI', web) : '', kimlik(v), v.length === 10 ? g('PartyName', c('Name', ad)) : '', adres(a), vd ? g('PartyTaxScheme', g('TaxScheme', c('Name', vd))) : '', v.length === 11 ? kisi(ad) : ''); // VKN varsa Person yazılmaz
    const vergi = (rows) => g('TaxTotal', p('TaxAmount', topla(rows, (r) => r.tutar - r.matrah)), ...[...new Set(rows.map((r) => r.oran))].sort((x, y) => y - x).map((o, n) => { const q = rows.filter((r) => r.oran === o); return g('TaxSubtotal', p('TaxableAmount', topla(q, (r) => r.matrah)), p('TaxAmount', topla(q, (r) => r.tutar - r.matrah)), c('CalculationSequenceNumeric', n + 1), c('Percent', o / 100), g('TaxCategory', g('TaxScheme', c('Name', 'KDV'), c('TaxTypeCode', '0015')))); }));
    const m = topla(b.satir, (r) => r.matrah), t = topla(b.satir, (r) => r.tutar), a = b.alici, av = a.kurumsal ? a.vkn : a.tckn || NIHAI;
    const notlar = b.tur === 'EARSIV' ? ['Bu satış internet üzerinden yapılmıştır.', `Web adresi: ${b.firma.web}`, `Ödeme şekli: ${b.odeme.sekil} - Ödeme tarihi: ${b.odeme.tarih}`, `Gönderiyi taşıyan: ${b.kargo.ad} VKN: ${b.kargo.vkn} - Gönderim tarihi: ${b.kargo.tarih}`] : [];
    return '<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">' + [
      c('UBLVersionID', '2.1'), c('CustomizationID', 'TR1.2'), c('ProfileID', b.senaryo), c('ID', b.no), c('CopyIndicator', 'false'), c('UUID', b.ettn), c('IssueDate', b.tarih), c('InvoiceTypeCode', 'SATIS'), ...notlar.map((n) => c('Note', n)), c('DocumentCurrencyCode', 'TRY'), c('LineCountNumeric', b.satir.length),
      g('OrderReference', c('ID', b.siparisNo), c('IssueDate', b.odeme.tarih)), g('AccountingSupplierParty', parti(b.firma.vkn, b.firma.unvan, b.firma, b.firma.vd, b.firma.web)), g('AccountingCustomerParty', parti(av, a.ad, a, a.vd)),
      b.kargo.vkn ? g('Delivery', c('ActualDeliveryDate', b.kargo.tarih), g('CarrierParty', kimlik(b.kargo.vkn), g('PartyName', c('Name', b.kargo.ad)), g('PostalAddress', c('CitySubdivisionName', '-'), c('CityName', '-'), g('Country', c('Name', 'Türkiye'))))) : '',
      vergi(b.satir), g('LegalMonetaryTotal', p('LineExtensionAmount', m), p('TaxExclusiveAmount', m), p('TaxInclusiveAmount', t), p('PayableAmount', t)),
      ...b.satir.map((r, i) => g('InvoiceLine', c('ID', i + 1), c('InvoicedQuantity', r.adet, ' unitCode="C62"'), p('LineExtensionAmount', r.matrah), vergi([r]), g('Item', c('Name', r.ad), g('SellersItemIdentification', c('ID', r.sku))), g('Price', c('PriceAmount', (r.matrah / r.adet / 100).toFixed(8).replace(/0{1,6}$/, ''), ' currencyID="TRY"')))),
    ].join('') + '</Invoice>\n';
  }

  /* --- rapor --- */
  const arada = (t, a, b) => t >= a && t <= b;
  function rapor(d, bas, son) {
    let top = SIFIR; const gun = {}, kanal = {}, urun = {}, eksik = new Set(); for (let t = bas; t <= son; t = gunEkle(t, 1)) gun[t] = { ciro: 0, kar: 0 };
    let sip = 0, iadeTutar = 0; const isle = (t, s, v) => { top = ekle(top, v); gun[t].ciro += v.ciro; gun[t].kar += v.kar; kanal[s.kanal] = ekle(kanal[s.kanal] || SIFIR, v); };
    const uisle = (d2, s, rows, isaret, v) => { const cir = topla(rows, (r) => r.tutar), sabit = v.kargo + v.hizmet; rows.forEach((r) => { const u = urun[r.sku] = urun[r.sku] || { sku: r.sku, ad: r.ad, satis: 0, iade: 0, ciro: 0, kar: 0 }; u[isaret > 0 ? 'satis' : 'iade'] += r.adet; u.ciro += isaret * r.tutar; u.kar += isaret * (r.matrah - net(d2, r.kom)) - (isaret > 0 ? r.mal : r.donmez ? 0 : -r.mal) - (cir ? (sabit * r.tutar) / cir : 0); }); };
    Object.values(d.siparis).forEach((s) => { if (s.durum === 'iptal' || !arada(s.tarih, bas, son)) return; const t = taban(d, s), v = satisV(d, s); t.forEach((x) => x.bilinmez && eksik.add(x.sku)); sip++; isle(s.tarih, s, v); uisle(d, s, t, 1, v); });
    Object.values(d.iade).forEach((i) => { if (i.durum !== 'kabul' || !arada(i.tarih, bas, son)) return; const s = d.siparis[i.siparis], v = iadeV(d, i); iadeTutar -= v.ciro; isle(i.tarih, s, v); uisle(d, s, iadePay(d, i).map((r) => ({ ...r, donmez: !i.saglam })), -1, v); });
    return { top, gun, kanal, sip, iadeTutar, brut: top.ciro + iadeTutar, hakedis: hakedis(top), maliyetsiz: [...eksik], urun: Object.values(urun).map((u) => ({ ...u, kar: Math.round(u.kar) })).sort((a, b) => a.kar - b.kar) };
  }
  /** Ayın KDV özeti: yalnız kesilmiş belgelerden, belge tarihine göre */
  function kdvAy(d, ay) {
    const o = {}, yaz = (r, k) => { const x = o[r.oran] = o[r.oran] || { oran: r.oran, matrah: 0, kdv: 0, iadeMatrah: 0, iadeKdv: 0 }; x[k ? 'iadeMatrah' : 'matrah'] += r.matrah; x[k ? 'iadeKdv' : 'kdv'] += r.tutar - r.matrah; };
    Object.values(d.belge).forEach((b) => { if (b.durum !== 'iptal' && b.tur !== 'GIDER' && b.tarih.startsWith(ay)) b.satir.forEach((r) => yaz(r, 0)); }); Object.values(d.iade).forEach((i) => { if (i.durum === 'kabul' && i.belge && i.tarih.startsWith(ay)) i.kdvSatir.forEach((r) => yaz(r, 1)); });
    return Object.values(o).sort((a, b) => b.oran - a.oran);
  }
  /** Tek ürünün verilen fiyattaki sonucu ve hedef kâr için en düşük fiyat */
  const deneme = (d, sku, kanal, fiyat) => satisV(d, { kanal, durum: 'yeni', satir: [{ sku, adet: 1, tutar: fiyat, oran: d.urun[sku].oran }] });
  function enAzFiyat(d, sku, kanal, hedef) { // hedef: cironun onbinde kaçı kâr kalsın
    const iyi = (f) => { const v = deneme(d, sku, kanal, f); return v.kar * 10000 >= hedef * v.ciro; }; let a = 1, b = 1; while (!iyi(b)) { b *= 2; if (b > 1e10) return null; } while (a < b) { const m = Math.floor((a + b) / 2); if (iyi(m)) b = m; else a = m + 1; } return b;
  }
  /** Pazaryerinin yatırdığıyla beklenen arasındaki fark */
  function mutabakat(d, satirlar) {
    const no = new Map(), gor = new Map(), r = { tamam: 0, fark: [], yok: [] }; Object.values(d.siparis).forEach((s) => no.set(s.no, (no.get(s.no) || []).concat(s))); satirlar.forEach((x) => gor.set(x.no, (gor.get(x.no) || 0) + x.tutar));
    gor.forEach((tutar, n) => { const s = no.get(n); if (!s) { r.yok.push(n); return; } const bek = topla(s, (x) => hakedis(siparisNet(d, x))); // bir sipariş birden çok pakete bölünmüş olabilir
      if (Math.abs(bek - tutar) <= 5) r.tamam++; else r.fark.push({ no: n, kanal: s[0].kanal, bek, tutar, fark: tutar - bek }); }); r.fark.sort((a, b) => a.fark - b.fark); return r;
  }
  return { ULKE, KANAL, DURUM, SIRA, NIHAI, SIFIR, yeni, ulke, ayir, dagit, pay, kurus, tarih, gunEkle, gunNo, vknOk, tcknOk, siparisEkle, taban, satisV, iadeV, iadeler, siparisNet, hakedis, sTutar, faturasi, sonGun, kontrol, faturaKes, otomatik, belgeIptal, iadeKarar, iadeEkle, iadeKabul, ubl, rapor, kdvAy, deneme, enAzFiyat, mutabakat, not };
});
