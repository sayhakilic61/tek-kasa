/* Örnek defter: firma, kişiler, ürünler ve numaralar uydurmadır; her açılışta aynı veri, bugüne göre tarihlenir. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cekirdek.js'));
  else root.Ornek = factory(root.Kasa);
})(typeof self !== 'undefined' ? self : this, function (K) {
  'use strict';
  return function ornek(bugun) {
    let t = 20261228; const r = (n) => { t = (t * 48271) % 2147483647; return t % n; }, d = K.yeni(), sec = (a) => a[r(a.length)];
    d.ornek = true; d.ayar.firma = { unvan: 'Örnek Pamuk Ev Tekstili Ltd. Şti.', vkn: '1234567890', vd: 'Örnek', adres: 'Deneme Mah. Örnek Sok. No: 1', ilce: 'Merkez', il: 'Denizli', web: 'www.ornek-pamuk.example' }; d.ayar.kargoVkn = { 'Örnek Kargo': '9876543217', 'Deneme Lojistik': '5555555553' };
    const kan = { trendyol: [2100, 8900, 1019], hepsiburada: [1900, 9500, 1200], amazon: [1500, 9900, 0], n11: [1700, 9200, 900], site: [250, 8500, 0] }; Object.entries(kan).forEach(([k, [komisyon, kargo, hizmet]]) => Object.assign(d.ayar.kanal[k], { komisyon, kargo, hizmet, iadeKargo: kargo }));
    const U = [['HVL-01', 'Pamuk Banyo Havlusu 70x140', 1000, 34990, 14500], ['NVR-02', 'Çift Kişilik Nevresim Takımı', 1000, 129990, 61000], ['BRN-03', 'Waffle Bornoz', 1000, 89990, 41000], ['YST-04', 'Visco Boyun Yastığı', 2000, 74990, 33000], ['MUM-05', 'Soya Mumu Lavanta', 2000, 24990, 7800], ['PSP-06', 'Kaydırmaz Banyo Paspası', 1000, 27990, 13900], ['KTP-07', 'Masal Kitabı Seti', 0, 0, 0], ['KHV-08', 'Kavanoz Türk Kahvesi 250 g', 100, 32990, 17500]].filter((x) => x[3]);
    U.forEach(([sku, ad, oran, fiyat, maliyet]) => { d.urun[sku] = { sku, ad, oran, fiyat, maliyet }; });
    const AD = ['Elif', 'Mert', 'Zeynep', 'Hasan', 'Deniz', 'Ayşe', 'Kerem', 'Selin'], SOY = ['Örnek', 'Deneme', 'Uydurma', 'Kurgu'], IL = [['Kadıköy', 'İstanbul'], ['Çankaya', 'Ankara'], ['Bornova', 'İzmir'], ['Nilüfer', 'Bursa'], ['Ortahisar', 'Trabzon']], NEDEN = ['Beden uymadı', 'Vazgeçtim', 'Kusurlu ürün', 'Beklediğim gibi değil']; let no = 1000;
    for (let g = 75; g >= 0; g--) for (let i = 0, n = 2 + r(4) + (g % 7 < 2 ? 2 : 0); i < n; i++) {
      const tarih = K.gunEkle(bugun, -g), kanal = sec(['trendyol', 'trendyol', 'trendyol', 'hepsiburada', 'hepsiburada', 'amazon', 'n11', 'site']), kur = r(9) === 0, [ilce, il] = sec(IL), sevk = g > 1 ? K.gunEkle(tarih, 1) : null, satir = []; for (let k = 0, m = 1 + (r(4) === 0); k < m; k++) { const u = U[(r(U.length) + k) % U.length], adet = 1 + (r(5) === 0), tutar = Math.round((u[3] * adet * (100 - sec([0, 0, 5, 10, 25]))) / 100); if (!satir.some((x) => x.sku === u[0])) satir.push({ sku: u[0], ad: u[1], adet, tutar, oran: u[2] }); }
      K.siparisEkle(d, [{ id: `${kanal}:${++no}`, kanal, no: 'ORN-' + no, tarih, durum: r(40) === 0 ? 'iptal' : g > 4 ? 'teslim' : sevk ? 'kargoda' : 'yeni', para: 'TRY', alici: kur ? { ad: sec(['Deneme Otelcilik A.Ş.', 'Kurgu Cafe Ltd. Şti.']), kurumsal: true, eFatura: r(2) === 0, vkn: '9876543217', vd: 'Örnek', tckn: '', adres: 'Örnek Cad. No: ' + (1 + r(90)), ilce, il } : { ad: `${sec(AD)} ${sec(SOY)}`, kurumsal: false, eFatura: false, vkn: '', vd: '', tckn: '', adres: r(60) ? 'Deneme Sok. No: ' + (1 + r(90)) : '', ilce, il }, kargo: { ad: sec(['Örnek Kargo', 'Deneme Lojistik']), takip: 'ORN' + r(1e6), tarih: sevk }, satir }]);
    }
    /* Geçmişi gün gün yaşat: faturalar sırayla kesilir, bazı ürünler geri gelir */
    d.ayar.oto = { acik: true, an: 'kargoda', ust: 500000, bas: '' }; const hepsi = d.siparis, iade = []; let n = 0; Object.values(hepsi).forEach((s) => { if (s.durum === 'teslim' && r(11) === 0) iade.push([K.gunEkle(s.kargo.tarih, 4 + r(6)), s]); });
    for (let g = 74; g >= 3; g--) { const gun = K.gunEkle(bugun, -g); d.siparis = Object.fromEntries(Object.entries(hepsi).filter(([, s]) => s.kargo.tarih && s.kargo.tarih <= gun)); K.otomatik(d, gun); iade.filter((x) => x[0] === gun).forEach(([, s]) => { const id = 'orn-iade-' + ++n; K.iadeEkle(d, { id, siparis: s.id, talep: gun, neden: sec(NEDEN), satir: [{ k: 0, adet: 1 }] }); if (g > 8) K.iadeKabul(d, id, { saglam: r(5) > 0, aliciNo: s.alici.kurumsal ? 'ORN' + gun.slice(0, 4) + String(n).padStart(9, '0') : '' }, gun); }); }
    d.siparis = hepsi; return d;
  };
});
