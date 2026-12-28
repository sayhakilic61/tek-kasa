/*
 * Tek Kasa - pazaryeri çeviricileri ve CSV okuma
 * Trendyol ve Amazon yanıtları tek sipariş biçimine çevrilir. Emin olunamayan tutar düzeltilmez, "beklenen" ile işaretlenir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cekirdek.js'));
  else root.Baglanti = factory(root.Kasa);
})(typeof self !== 'undefined' ? self : this, function (K) {
  'use strict';
  const k = K.kurus, bas = (...a) => a.map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
  const TD = { Awaiting: null, UnPacked: null, Verified: 'yeni', Created: 'yeni', Picking: 'yeni', Invoiced: 'yeni', Shipped: 'kargoda', AtCollectionPoint: 'kargoda', UnDelivered: 'kargoda', Delivered: 'teslim', Returned: 'teslim', Cancelled: 'iptal', UnSupplied: 'iptal' };

  /** developers.trendyol.com getShipmentPackages (v2): lineUnitPrice indirimler düşülmüş birim fiyat, packageTotalPrice faturalanacak tutar */
  function trendyol(p) {
    const durum = TD[p.shipmentPackageStatus || p.status]; if (!durum || !p.shipmentPackageId) return null; const a = p.invoiceAddress || {}, kurumsal = p.commercial === true, gecmis = (p.packageHistories || []).find((h) => h.status === 'Shipped'), yolda = durum === 'kargoda' || durum === 'teslim';
    return { id: 'trendyol:' + p.shipmentPackageId, kanal: 'trendyol', no: String(p.orderNumber), paket: p.shipmentPackageId, tarih: K.tarih(p.orderDate), durum, disFatura: !!p.invoiceLink, para: p.currencyCode || 'TRY', beklenen: p.packageTotalPrice === undefined ? null : k(p.packageTotalPrice),
      alici: { ad: kurumsal ? bas(a.company) : bas(a.fullName) || bas(p.customerFirstName, p.customerLastName), kurumsal, eFatura: kurumsal && a.eInvoiceAvailable === true, vkn: kurumsal ? bas(a.taxNumber || p.taxNumber) : '', vd: bas(a.taxOffice), tckn: kurumsal ? '' : bas(p.identityNumber), adres: bas(a.fullAddress) || bas(a.address1, a.address2), ilce: bas(a.district), il: bas(a.city) },
      kargo: { ad: bas(p.cargoProviderName), takip: bas(p.cargoTrackingNumber), tarih: yolda ? K.tarih((gecmis && gecmis.createdDate) || p.originShipmentDate || p.lastModifiedDate) : null },
      satir: (p.lines || []).filter((x) => x.orderLineItemStatusName !== 'Cancelled').map((x) => ({ sku: bas(x.stockCode || x.barcode), ad: bas(x.productName), adet: x.quantity, tutar: k(x.lineUnitPrice) * x.quantity, oran: x.vatRate === undefined ? null : Math.round(x.vatRate * 100), ...(x.commission === undefined || x.commission === null ? {} : { komisyon: Math.round(x.commission * 100) }) })) };
  }
  /** getClaims: kabul/ret pazaryerinde yapılır; burada yalnız belge ve hesap tarafı izlenir */
  function trendyolIade(c, siparisler) {
    const s = siparisler.find((x) => x.kanal === 'trendyol' && (c.orderShipmentPackageId ? x.paket === c.orderShipmentPackageId : x.no === String(c.orderNumber))); if (!s) return null; const say = new Map(); let neden = '';
    (c.items || []).forEach((it) => { const n = it.claimItems.filter((x) => x.claimItemStatus && x.claimItemStatus.name === 'Accepted').length, l = it.orderLine || {}, i = s.satir.findIndex((x) => x.sku === bas(l.merchantSku) || x.sku === bas(l.barcode)); if (n && i >= 0) { say.set(i, (say.get(i) || 0) + n); neden = neden || bas((it.claimItems[0].customerClaimItemReason || {}).name); } });
    return say.size ? { id: 'trendyol:' + (c.claimId || c.id), siparis: s.id, talep: K.tarih(c.claimDate), neden, satir: [...say].map(([x, adet]) => ({ k: x, adet })) } : null;
  }
  const AD = { PENDING_AVAILABILITY: null, PENDING: null, UNSHIPPED: 'yeni', PARTIALLY_SHIPPED: 'yeni', SHIPPED: 'kargoda', CANCELLED: 'iptal', UNFULFILLABLE: 'iptal' };
  /** SP-API Orders 2026-01-01. Fiyatın KDV'yi içerip içermediği belgede açık değil: genel toplamı hangisi tutuyorsa o seçilir */
  function amazon(o, urun) {
    const durum = AD[(o.fulfillment || {}).fulfillmentStatus]; if (!durum) return null; const al = (it, t) => K.kurus(((((it.proceeds || {}).breakdowns || []).find((b) => b.type === t) || {}).subtotal || {}).amount || 0) || 0;
    const ham = (o.orderItems || []).map((it) => ({ it, net: al(it, 'ITEM') + al(it, 'SHIPPING') + al(it, 'GIFT_WRAP') - Math.abs(al(it, 'DISCOUNT')), kdv: al(it, 'TAX') })), g = ((o.proceeds || {}).grandTotal || {}), beklenen = g.amount === undefined ? null : K.kurus(g.amount), top = (f) => ham.reduce((t, x) => t + f(x), 0), ustune = beklenen !== null && top((x) => x.net) !== beklenen && top((x) => x.net + x.kdv) === beklenen;
    const r = (o.recipient || {}).deliveryAddress || {}, b = o.buyer || {};
    return { id: 'amazon:' + o.orderId, kanal: 'amazon', no: o.orderId, tarih: K.tarih(o.createdTime), durum, para: g.currencyCode || 'TRY', beklenen, alici: { ad: bas(r.name) || bas(b.buyerName), kurumsal: false, eFatura: false, vkn: '', vd: '', tckn: '', adres: bas(r.addressLine1, r.addressLine2, r.addressLine3), ilce: bas(r.districtOrCounty || r.municipality), il: bas(r.city || r.stateOrRegion) }, kargo: { ad: bas(((o.packages || [])[0] || {}).carrier), takip: '', tarih: durum === 'kargoda' ? K.tarih(((o.packages || [])[0] || {}).shipTime || o.lastUpdatedTime) : null },
      satir: ham.map(({ it, net, kdv }) => { const sku = bas((it.product || {}).sellerSku), u = (urun || {})[sku]; return { sku, ad: bas((it.product || {}).title), adet: it.quantityOrdered, tutar: net + (ustune ? kdv : 0), oran: u ? u.oran : null }; }).filter((x) => x.adet > 0) };
  }

  /** RFC 4180 benzeri; ayırıcıyı başlıktan bulur */
  function csv(metin) {
    const s = String(metin).replace(/^\ufeff/, ''), ilk = s.split(/\r?\n/, 1)[0], ay = [';', '\t', ','].map((c) => [ilk.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1], out = []; let r = [''], t = false;
    for (let i = 0; i < s.length; i++) { const c = s[i]; if (t) { if (c === '"') { if (s[i + 1] === '"') { r[r.length - 1] += '"'; i++; } else t = false; } else r[r.length - 1] += c; } else if (c === '"' && !r[r.length - 1]) t = true; else if (c === ay) r.push(''); else if (c === '\n') { out.push(r); r = ['']; } else if (c !== '\r') r[r.length - 1] += c; }
    out.push(r); return out.map((x) => x.map((y) => y.trim())).filter((x) => x.some(Boolean));
  }
  /* alan: [görünen ad, zorunlu mu, başlık ipuçları] */
  const ALAN = { no: ['Sipariş no', 1, /sipari[sş].*(no|num)|order.*(id|no|num)/], tarih: ['Sipariş tarihi', 1, /sipari[sş].*tarih|order.*date|^tarih/], sku: ['Stok kodu', 1, /stok|sku|barkod/], ad: ['Ürün adı', 1, /[üu]r[üu]n.*(ad|isim)|product.*name|^[üu]r[üu]n$/], adet: ['Adet', 1, /adet|miktar|quantity/], tutar: ['Satır tutarı (KDV dahil, indirimli)', 1, /fatura.*tutar|sat[iı][sş] tutar|sat[iı]r.*tutar|toplam|tutar|total/], oran: ['KDV oranı (%)', 0, /kdv.*(oran|%)|vat.*rate/], alici: ['Alıcı', 0, /al[iı]c[iı]|m[üu][sş]teri|buyer/], vkn: ['VKN/TCKN', 0, /vkn|tckn|vergi.*no|kimlik/], vd: ['Vergi dairesi', 0, /vergi.*daire/], adres: ['Adres', 0, /adres|address/], ilce: ['İlçe', 0, /il[cç]e|district/], il: ['İl', 0, /^il$|[sş]ehir|city/], kargo: ['Kargo firması', 0, /kargo.*(firma|[sş]irket)|carrier/], sevk: ['Kargoya veriliş', 0, /kargo.*tarih|sevk|ship.*date/], durum: ['Durum', 0, /durum|status/] };
  function eslestir(baslik) { const kul = new Set(), o = {}; Object.entries(ALAN).forEach(([a, [, , re]]) => { const i = baslik.findIndex((b, j) => !kul.has(j) && re.test(b.toLocaleLowerCase('tr'))); o[a] = i; if (i >= 0) kul.add(i); }); return o; }
  /** Satırları siparişlere toplar; okunamayan satır atlanmaz, numarasıyla bildirilir */
  function csvSiparis(rows, es, kanal, urun) {
    const s = {}, hata = [], al = (r, a) => (es[a] >= 0 ? r[es[a]] || '' : ''); Object.entries(ALAN).forEach(([a, [ad, z]]) => { if (z && !(es[a] >= 0)) hata.push(`“${ad}” sütunu seçilmedi.`); }); if (hata.length) return { liste: [], hata };
    rows.slice(1).forEach((r, i) => {
      const no = al(r, 'no'), tarih = K.tarih(al(r, 'tarih')), adet = Number(al(r, 'adet').replace(',', '.')), tutar = K.kurus(al(r, 'tutar')), sku = al(r, 'sku'), ham = al(r, 'oran').replace(/[%\s]/g, '').replace(',', '.'), u = (urun || {})[sku], oran = ham === '' ? (u ? u.oran : null) : Math.round(Number(ham) * 100);
      const neden = !no ? 'sipariş no yok' : !tarih ? 'tarih okunamadı' : !(Number.isInteger(adet) && adet > 0) ? 'adet okunamadı' : tutar === null || tutar <= 0 ? 'tutar okunamadı' : Number.isNaN(oran) ? 'KDV oranı okunamadı' : !sku ? 'stok kodu yok' : ''; if (neden) { hata.push(`${i + 2}. satır alınmadı: ${neden}.`); return; }
      const v = al(r, 'vkn').replace(/\D/g, ''), dt = al(r, 'durum').toLocaleLowerCase('tr'), sevk = K.tarih(al(r, 'sevk')), kur = v.length === 10 || (v.length === 11 && !!al(r, 'vd'));
      const o = s[no] = s[no] || { id: kanal + ':' + no, kanal, no, tarih, durum: /iptal|cancel/.test(dt) ? 'iptal' : /teslim|deliver/.test(dt) && !/edilemedi/.test(dt) ? 'teslim' : sevk || /kargo|ship/.test(dt) ? 'kargoda' : 'yeni', para: 'TRY', alici: { ad: al(r, 'alici'), kurumsal: kur, eFatura: false, vkn: kur ? v : '', vd: al(r, 'vd'), tckn: kur ? '' : v, adres: al(r, 'adres'), ilce: al(r, 'ilce'), il: al(r, 'il') }, kargo: { ad: al(r, 'kargo'), takip: '', tarih: sevk }, satir: [] };
      o.satir.push({ sku, ad: al(r, 'ad') || sku, adet, tutar, oran });
    }); return { liste: Object.values(s), hata };
  }
  return { trendyol, trendyolIade, amazon, csv, ALAN, eslestir, csvSiparis };
});
