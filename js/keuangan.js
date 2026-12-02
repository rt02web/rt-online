/**
 * keuangan.js — Penerbitan tagihan, verifikasi, catat tunai, transaksi kas,
 * serah terima, jimpitan, bantuan sosial, laporan, keringanan, riwayat WA.
 */
let _rumahCache = null;
async function daftarRumah(paksa) { if (!_rumahCache || paksa) _rumahCache = await api('listRumah'); return _rumahCache; }
function opsiRumah(rumah, kosongLabel = 'Pilih rumah…') { return [['', kosongLabel]].concat(rumah.map(r => [r.id, `Blok ${r.blok} No. ${r.no}${r.kepala ? ' — ' + r.kepala : ''}`])); }
const isBend = () => BENDAHARA.includes(Sesi.user.peran);
/** v1.6: isi berkas Drive (bukti transfer) tidak pernah berubah → disimpan sementara di memori (maks 8 berkas) */
const _berkasMemo = new Map();
function ambilBerkasMemo(id) {
  if (_berkasMemo.has(id)) return _berkasMemo.get(id);
  const p = api('unduhFile', { id });
  _berkasMemo.set(id, p);
  p.catch(() => _berkasMemo.delete(id));
  if (_berkasMemo.size > 8) _berkasMemo.delete(_berkasMemo.keys().next().value);
  return p;
}

// ============================================================
// v1.5 — EDITOR PEMBAGIAN UANG KE TAGIHAN (IPL / pembangunan / lainnya)
// Dipakai di verifikasi, catat tunai, dan koreksi pembayaran. Sisa uang = saldo di muka (bulan berikutnya).
// ============================================================
/**
 * @param {HTMLElement} box wadah
 * @param {Array} tagihan [{id,label,kas,kasLabel,sisa,maks?}]
 * @param {{nominal:Function, awal?:Object, kasPenerima:string, onUbah?:Function}} opsi
 */
function editorAlokasi(box, tagihan, opsi = {}) {
  const maks = t => (t.maks !== undefined ? t.maks : t.sisa);
  const st = {};
  if (opsi.awal) Object.keys(opsi.awal).forEach(id => { const t = tagihan.find(x => x.id === id); if (t && opsi.awal[id] > 0) st[id] = Math.min(maks(t), Math.round(opsi.awal[id])); });
  const nominal = () => Math.round(Number(opsi.nominal ? opsi.nominal() : 0) || 0);
  const total = () => Object.keys(st).reduce((a, k) => a + (st[k] || 0), 0);
  const kasP = opsi.kasPenerima || Sesi.user.kas;
  const ringkas = () => {
    const per = {};
    tagihan.forEach(t => { if (st[t.id]) per[t.kas] = (per[t.kas] || 0) + st[t.id]; });
    const n = nominal(), tot = total(), lebih = n - tot;
    const lain = Object.keys(per).filter(k => k !== kasP);
    $('[data-sum]', box).innerHTML = Object.keys(per).map(k => `<div class="row"><span>${esc(LABEL_KAS[k])}</span><b class="mono">${rp(per[k])}</b></div>`).join('')
      + `<div class="row"><span>${kasP === 'pembangunan' ? 'Sumbangan (kelebihan uang)' : 'Saldo di muka (untuk bulan berikutnya)'}</span><b class="mono">${rp(Math.max(0, lebih))}</b></div>`
      + `<div class="row" style="border-top:1px solid var(--border);margin-top:6px;padding-top:6px"><span><b>Total uang diterima</b></span><b class="mono">${rp(n)}</b></div>`
      + (lebih < 0 ? `<div class="alert err mt-1">${ikon('alert')}<div>Pembagian melebihi uang yang diterima ${rp(-lebih)}.</div></div>` : '')
      + (lain.length ? `<div class="small muted mt-1">${ikon('swap', 'sm')} Bagian ${lain.map(k => esc(LABEL_KAS[k])).join(', ')} dicatat sebagai <b>titipan</b> dan bertambah di kas tersebut setelah bendaharanya mengonfirmasi serah terima.</div>` : '');
    if (opsi.onUbah) opsi.onUbah(tot);
  };
  const isiOtomatis = () => {
    const pilih = tagihan.filter(t => st[t.id] !== undefined);
    const daftar = pilih.length ? pilih : tagihan;
    let sisa = nominal();
    Object.keys(st).forEach(k => delete st[k]);
    daftar.forEach(t => { if (sisa <= 0) return; const b = Math.min(sisa, maks(t)); st[t.id] = b; sisa -= b; });
    gambar();
  };
  const gambar = () => {
    box.innerHTML = (tagihan.length ? `<div class="row between mb-1"><div class="lbl-f">Pembagian uang ke tagihan</div><button type="button" class="btn btn-ghost btn-sm" data-auto>${ikon('refresh', 'sm')} Isi otomatis</button></div>
      ${tagihan.map(t => `<div class="alok-row ${st[t.id] ? '' : 'off'}" data-id="${esc(t.id)}"><input type="checkbox" ${st[t.id] ? 'checked' : ''} aria-label="Bayar ${esc(t.label)}">
        <div class="grow"><div style="font-weight:600">${esc(t.label)}</div><div class="small muted">${esc(t.kasLabel)} · sisa ${rp(maks(t))}</div></div>
        <input type="number" class="input" min="0" step="1" inputmode="numeric" value="${st[t.id] || ''}" placeholder="0" aria-label="Nominal untuk ${esc(t.label)}"></div>`).join('')}`
      : `<div class="alert info">${ikon('info')}<div>Tidak ada tagihan terbuka untuk dibayar. Seluruh uang menjadi ${kasP === 'pembangunan' ? 'sumbangan Kas Pembangunan' : 'saldo di muka'}.</div></div>`) + `<div class="alok-sum" data-sum></div>`;
    $$('.alok-row', box).forEach(row => {
      const t = tagihan.find(x => x.id === row.dataset.id);
      const cb = $('input[type=checkbox]', row), inp = $('input[type=number]', row);
      cb.onchange = () => {
        if (cb.checked) { const sisaUang = Math.max(0, nominal() - total()); st[t.id] = Math.min(maks(t), sisaUang || maks(t)); inp.value = st[t.id]; }
        else { delete st[t.id]; inp.value = ''; }
        row.classList.toggle('off', !cb.checked); ringkas();
      };
      inp.oninput = () => {
        let v = Math.round(Number(inp.value) || 0);
        if (v > maks(t)) { v = maks(t); inp.value = v; }
        if (v > 0) st[t.id] = v; else delete st[t.id];
        cb.checked = v > 0; row.classList.toggle('off', !(v > 0)); ringkas();
      };
    });
    if ($('[data-auto]', box)) $('[data-auto]', box).onclick = isiOtomatis;
    ringkas();
  };
  gambar();
  return {
    rincian: () => { const o = {}; Object.keys(st).forEach(k => { if (st[k] > 0) o[k] = st[k]; }); return o; },
    total, segarkan: ringkas,
    valid: () => total() <= nominal()
  };
}
/** Pembagian awal: rincian tersimpan, atau tagihan pilihan warga dilunasi dari periode tertua (seperti sebelumnya) */
function awalAlokasi(p, tagihan) {
  if (p.rincian && Object.keys(p.rincian).length) return p.rincian;
  const o = {}; let sisa = p.nominal;
  const ids = (p.tagihan || []).map(t => t.id);
  tagihan.filter(t => ids.includes(t.id)).sort((a, b) => String(a.periode).localeCompare(String(b.periode))).forEach(t => { if (sisa <= 0) return; const b = Math.min(sisa, t.maks !== undefined ? t.maks : t.sisa); o[t.id] = b; sisa -= b; });
  return o;
}

// ============================================================
// PENERBITAN TAGIHAN
// ============================================================
daftarHalaman('penerbitan', {
  judul: 'Penerbitan Tagihan', ikon: 'receipt', menu: 'Penerbitan Tagihan',
  render: async (el) => {
    const u = Sesi.user;
    const [iuran, tagihan] = await Promise.all([api('listIuranKhusus'), api('listTagihan', {})]);
    const iuranSaya = iuran.filter(i => i.kas === u.kas && i.status === 'Aktif');
    let fPer = '', fStatus = '';
    const periodeAda = [...new Set(tagihan.map(t => t.kategori === 'KTG-IPL' ? t.periode : t.label))];
    el.innerHTML = kepala('Penerbitan Tagihan', 'Terbitkan tagihan setelah memeriksa pratinjau. Tagihan ganda dicegah otomatis. Saldo di muka warga langsung dipakai.') + `
    <div class="grid ${u.peran === 'bend_umum' ? 'g-2' : 'g-3'}">
      ${u.peran === 'bend_umum' ? `<div class="card"><div class="card-h"><h3>${ikon('home')} Tagihan IPL bulanan</h3></div>
        <div class="row"><div class="field grow"><label for="ipl-per">Periode</label><input id="ipl-per" type="month" class="input" value="${periodeIni()}"></div>
        <button class="btn btn-primary" id="ipl-prv" style="align-self:flex-end">${ikon('eye')} Pratinjau</button></div>
        <p class="small muted mt-1 mb-0">Nominal mengikuti pengaturan yang berlaku pada periode tersebut, termasuk keringanan dari Ketua RT. Rumah berstatus Kosong tidak ditagih.</p></div>` : ''}
      <div class="card"><div class="card-h"><h3>${ikon('coins')} Iuran khusus ${esc(LABEL_KAS[u.kas])}</h3></div>
        ${iuranSaya.length ? iuranSaya.map(i => `<div class="list-item"><div class="grow"><div class="ttl">${esc(i.nama)}</div><div class="small muted">${rp(i.nominal)} · ${i.sasaran === 'SEMUA' ? 'semua rumah' : i.sasaran.split(',').length + ' rumah'} · terbit ${i.terbit}</div><div class="bar g mt-1"><span style="width:${i.target ? Math.min(100, i.terkumpul / i.target * 100) : 0}%"></span></div></div><button class="btn btn-outline btn-sm" onclick="pratinjauTerbit({jenis:'khusus',ID_Iuran:'${i.id}'})">${ikon('eye', 'sm')} Pratinjau</button></div>`).join('')
        : kosong('Belum ada iuran khusus aktif untuk kas Anda. Iuran khusus dibuat oleh Administrator.', 'coins')}</div>
    </div>
    <div class="card flush mt-3"><div class="card-h"><h3>${ikon('list')} Daftar tagihan ${esc(LABEL_KAS[u.kas])}</h3>
      <div class="row"><select class="input" id="f-per" style="min-height:40px;width:auto"><option value="">Semua periode/iuran</option>${periodeAda.map(p => `<option value="${esc(p)}">${esc(/^\d{4}-\d{2}$/.test(p) ? 'IPL ' + periodeLabel(p) : p)}</option>`).join('')}</select>
      <select class="input" id="f-st" style="min-height:40px;width:auto"><option value="">Semua status</option><option>Belum Bayar</option><option>Sebagian</option><option>Lunas</option></select>
      <button class="btn btn-outline btn-sm" id="tg-xls">${ikon('download', 'sm')} Excel</button></div></div><div id="tg-tbl"></div></div>`;
    const gambar = () => {
      const rows = tagihan.filter(t => (!fPer || t.periode === fPer || t.label === fPer) && (!fStatus || t.status === fStatus));
      const tot = rows.reduce((a, t) => ({ n: a.n + t.nominal, b: a.b + t.terbayar }), { n: 0, b: 0 });
      $('#tg-tbl').innerHTML = rows.length ? `<div style="padding:0 20px 12px" class="small muted">${rows.length} tagihan · target ${rp(tot.n)} · terbayar ${rp(tot.b)} · sisa ${rp(tot.n - tot.b)}</div><div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Rumah</th><th>Tagihan</th><th class="right">Nominal</th><th class="right">Terbayar</th><th>Status</th><th></th></tr></thead><tbody>
        ${rows.slice(0, 400).map(t => `<tr><td data-l="Rumah"><b>${esc(t.rumahLabel)}</b><div class="sub">${esc(t.kepala || '-')}</div></td><td data-l="Tagihan">${esc(t.label)}<div class="sub">Jatuh tempo ${esc(tgl(t.jatuhTempo, true))}</div></td><td data-l="Nominal" class="money">${rp(t.nominal)}</td><td data-l="Terbayar" class="money">${rp(t.terbayar)}</td><td data-l="Status">${badge(t.status)}</td>
          <td data-l="">${t.terbayar === 0 ? `<button class="btn btn-ghost btn-sm" onclick="batalTagihan('${t.id}')" title="Batalkan">${ikon('xcircle', 'sm')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : kosong('Belum ada tagihan.', 'receipt');
    };
    $('#f-per').onchange = e => { fPer = e.target.value; gambar(); };
    $('#f-st').onchange = e => { fStatus = e.target.value; gambar(); };
    $('#tg-xls').onclick = () => eksporExcel(tagihan.filter(t => (!fPer || t.periode === fPer || t.label === fPer) && (!fStatus || t.status === fStatus)).map(t => ({ Rumah: t.rumahLabel, 'Kepala Keluarga': t.kepala, Tagihan: t.label, Nominal: t.nominal, Terbayar: t.terbayar, Sisa: t.sisa, Status: t.status, 'Jatuh Tempo': t.jatuhTempo })), 'Tagihan_' + (fPer || 'semua') + '.xlsx', 'Tagihan');
    if ($('#ipl-prv')) $('#ipl-prv').onclick = () => pratinjauTerbit({ jenis: 'ipl', periode: $('#ipl-per').value });
    gambar();
  }
});

async function pratinjauTerbit(param) {
  const t = toastLoading('Menyiapkan pratinjau…');
  let p;
  try { p = await api('pratinjauTagihan', param); } catch (e) { t(); return gagal(e); }
  t();
  const m = modal({ judul: 'Pratinjau: ' + p.keterangan, ikonJudul: 'eye', besar: true, isi: `
    <div class="grid g-4 mb-2">${kpiCard('home', 'Rumah ditagih', p.jumlah, '')}${kpiCard('wallet', 'Total', rp(p.total), esc(p.kas), 'g')}${kpiCard('check', 'Sudah ada', p.dilewati, 'dilewati (cegah ganda)')}${kpiCard('wa', 'Tanpa nomor WA', p.tanpaWA, 'tidak menerima WA', p.tanpaWA ? 'y' : '')}</div>
    ${p.dibebaskan ? `<div class="alert info mb-2">${ikon('info')}<div>${p.dibebaskan} rumah dibebaskan (keringanan Rp0).</div></div>` : ''}
    ${p.jumlah ? `<div class="table-wrap" style="max-height:260px;overflow:auto"><table class="tbl"><thead><tr><th>Rumah</th><th>Kepala keluarga</th><th>WA</th><th class="right">Nominal</th></tr></thead><tbody>${p.daftar.map(d => `<tr><td>${esc(d.label)}</td><td>${esc(d.kepala || '-')}</td><td class="mono">${esc(d.wa || '—')}</td><td class="money">${rp(d.nominal)}</td></tr>`).join('')}</tbody></table></div>
    <h4 class="mt-3 mb-1">Contoh pesan WhatsApp</h4><div class="wa-preview"><div class="wa-bubble">${esc(p.contohPesan)}</div></div>
    <label class="check mt-2"><input type="checkbox" id="pt-wa" checked> <span>Kirim notifikasi WhatsApp ke ${p.jumlah - p.tanpaWA} pemilik tagihan (antre bertahap, bukan ke grup)</span></label>` : `<div class="alert ok">${ikon('check')}<div>Semua rumah sasaran sudah memiliki tagihan ini.</div></div>`}`,
    kaki: `<button class="btn btn-outline" data-x>Batal</button>${p.jumlah ? `<button class="btn btn-accent" id="pt-ok">${ikon('check')} Konfirmasi & terbitkan ${p.jumlah} tagihan</button>` : ''}` });
  $('[data-x]', m.el).onclick = m.tutup;
  if ($('#pt-ok', m.el)) $('#pt-ok', m.el).onclick = () => sibuk($('#pt-ok', m.el), async () => {
    try { const r = await api('terbitkanTagihan', Object.assign({}, param, { jumlahDikonfirmasi: p.jumlah, kirimWA: $('#pt-wa', m.el).checked })); m.tutup(); toast(r.pesan + (r.terpakaiSaldo ? ' Saldo di muka terpakai ' + rp(r.terpakaiSaldo) + '.' : '')); router(); } catch (e) { gagal(e); }
  });
}
async function batalTagihan(id) {
  const a = await mintaTeks('Batalkan Tagihan', 'Alasan pembatalan', { ya: 'Batalkan tagihan', bahaya: true });
  if (a) try { const r = await api('batalkanTagihan', { id, alasan: a }); toast(r.pesan); router(); } catch (e) { gagal(e); }
}

// ============================================================
// VERIFIKASI PEMBAYARAN
// ============================================================
daftarHalaman('verifikasi', {
  judul: 'Verifikasi Pembayaran', ikon: 'check', menu: 'Verifikasi Bayar', pendek: 'Verifikasi',
  render: async (el, param) => {
    let tab = param === 'riwayat' ? 'riwayat' : 'antre';
    const rows = await api('listPembayaran', tab === 'antre' ? { status: 'Menunggu' } : { batas: 150 });
    let i = 0;
    const kepalaV = kepala('Verifikasi Pembayaran', 'Periksa bukti transfer warga ke ' + esc(LABEL_KAS[Sesi.user.kas]) + '. Pembayaran yang belum diverifikasi tidak mengurangi tunggakan.',
      `<div class="seg"><button class="${tab === 'antre' ? 'on' : ''}" onclick="location.hash='#/panel/verifikasi'">Antrean</button><button class="${tab === 'riwayat' ? 'on' : ''}" onclick="location.hash='#/panel/verifikasi/riwayat'">Riwayat</button></div>`);
    if (tab === 'riwayat') {
      window._byr = rows;
      el.innerHTML = kepalaV + `<div class="card flush"><div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Tanggal</th><th>Rumah</th><th>Metode</th><th class="right">Nominal</th><th>Status</th><th></th></tr></thead><tbody>
        ${rows.map((p, j) => `<tr><td data-l="Tanggal">${esc(tglJam(p.tanggal))}<div class="sub mono">${esc(p.id)}</div></td><td data-l="Rumah"><b>${esc(p.rumahLabel)}</b><div class="sub">${esc(p.kepala || p.pembayar)}</div></td><td data-l="Metode">${esc(p.metode)}</td><td data-l="Nominal" class="money">${rp(p.nominal)}</td><td data-l="Status">${badge(p.status)}${p.alasanTolak ? `<div class="sub err">${esc(p.alasanTolak)}</div>` : ''}${(p.koreksi || []).length ? `<div class="sub">${ikon('edit', 'sm')} dikoreksi ${p.koreksi.length}x</div>` : ''}</td>
          <td data-l="">${p.status === 'Terverifikasi' ? `<button class="btn btn-ghost btn-sm" title="Kuitansi" onclick="tampilKuitansi(Object.assign({namaRT:Identitas.data.namaRT,alamatRT:Identitas.data.alamat},_byr[${j}]))">${ikon('receipt', 'sm')}</button><button class="btn btn-ghost btn-sm" title="Koreksi pembayaran" onclick="formKoreksiBayar(_byr[${j}])">${ikon('edit', 'sm')} Koreksi</button>` : ''}${p.buktiId ? `<button class="btn btn-ghost btn-sm" onclick="bukaBerkas('${p.buktiId}')">${ikon('eye', 'sm')}</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${kosong('Belum ada riwayat.')}</td></tr>`}</tbody></table></div></div>`;
      return;
    }
    if (!rows.length) { el.innerHTML = kepalaV + `<div class="card">${kosong('Tidak ada bukti transfer yang menunggu verifikasi. Semua beres!', 'check')}</div>`; return; }
    const gambar = () => {
      const p = rows[i];
      const totTag = p.rincian && Object.keys(p.rincian).length ? Object.keys(p.rincian).reduce((s, k) => s + Number(p.rincian[k] || 0), 0) : p.tagihan.reduce((s, t) => s + t.sisa, 0); // v1.5: cicilan sesuai pembagian warga
      const cocok = p.nominal === totTag, lebih = p.nominal - totTag;
      el.innerHTML = kepalaV + `<div class="row between mb-2"><span class="badge diajukan">Antrean ${i + 1} dari ${rows.length}</span><div class="row"><button class="btn btn-outline btn-sm" id="v-prev" ${i === 0 ? 'disabled' : ''}>${ikon('left', 'sm')} Sebelumnya</button><button class="btn btn-primary btn-sm" id="v-next" ${i >= rows.length - 1 ? 'disabled' : ''}>Berikutnya ${ikon('right', 'sm')}</button></div></div>
      <div class="split"><div class="stack">
        <div class="card"><div class="card-h"><h3>${ikon('image')} Bukti transfer</h3><button class="btn btn-ghost btn-sm" onclick="bukaBerkas('${p.buktiId}')">${ikon('external', 'sm')} Perbesar</button></div><div id="v-img" style="background:#1A1A2E;border-radius:10px;min-height:280px;display:grid;place-items:center;color:#94A3B8">${loader('Memuat bukti…')}</div></div>
        <div class="card"><div class="card-h"><h3>${ikon('file')} Data pengiriman</h3><span class="mono muted">${esc(p.id)}</span></div><dl class="kv">
          <dt>Rumah</dt><dd>${esc(p.rumahLabel)} — ${esc(p.kepala || '-')}</dd><dt>Nama pengirim</dt><dd>${esc(p.pembayar || '-')}</dd><dt>Tanggal transfer</dt><dd>${esc(tglJam(p.tanggal))}</dd>
          <dt>Nominal</dt><dd class="mono" style="font-size:20px">${rp(p.nominal)} ${p.tagihan.length ? (cocok ? `<span class="badge lunas">${p.rincian && Object.keys(p.rincian).length ? 'Sesuai pembagian warga' : 'Cocok tagihan'}</span>` : lebih > 0 ? '<span class="badge info">Lebih ' + rp(lebih) + '</span>' : '<span class="badge proses">Kurang ' + rp(-lebih) + '</span>') : '<span class="badge info">Setor di muka</span>'}</dd></dl>
          ${p.catatan ? `<div class="alert info mt-2">${ikon('message')}<div><b>Catatan warga:</b> “${esc(p.catatan)}”</div></div>` : ''}</div></div>
        <div class="card" style="align-self:start"><div class="card-h"><h3>Alokasi & pelunasan</h3>${badge('Menunggu')}</div>
          <p class="small muted">Pilihan warga: ${p.rincian && Object.keys(p.rincian).length ? 'sudah dibagi per tagihan oleh warga' : esc(p.tagihan.map(t => t.label).join(', ') || 'setor di muka')}. Anda dapat mengubah pembagiannya${Sesi.user.peran === 'bend_umum' ? ' (mis. sebagian IPL, sebagian pembangunan)' : ''} sebelum menyetujui.</p>
          <div id="v-alok">${loader('Memuat tagihan rumah…')}</div>
          <div class="alert info mt-2">${ikon('bank')}<div>Uang masuk ke <b>${esc(p.kasLabel)}</b></div></div>
          <button class="btn btn-primary btn-block mt-2" id="v-ok">${ikon('check')} Setujui & terbitkan kuitansi</button>
          <button class="btn btn-danger btn-block mt-1" id="v-no">${ikon('xcircle')} Tolak pembayaran</button>
          <p class="xs muted mt-1 mb-0">Warga menerima notifikasi WhatsApp hasil verifikasi.</p></div></div>`;
      $('#v-prev').onclick = () => { i--; gambar(); };
      $('#v-next').onclick = () => { i++; gambar(); };
      // v1.6: bukti & tagihan antrean berikutnya disiapkan di latar belakang → pindah data terasa instan
      const nx = rows[i + 1];
      if (nx) setTimeout(() => { if (nx.buktiId) ambilBerkasMemo(nx.buktiId).catch(() => { }); prefetch([['listTagihanTerbukaRumah', { rumah: nx.rumah }]]); }, 300);
      ambilBerkasMemo(p.buktiId).then(f => {
        const box = $('#v-img'); if (!box) return;
        if (/^image\//.test(f.mime)) box.innerHTML = `<img src="data:${f.mime};base64,${f.base64}" alt="Bukti transfer" style="max-height:520px;width:auto;margin:0 auto;border-radius:6px">`;
        else box.innerHTML = `<button class="btn btn-accent" onclick="bukaBerkas('${p.buktiId}')">${ikon('file')} Buka PDF bukti</button>`;
      }).catch(e => { const b = $('#v-img'); if (b) b.innerHTML = esc(e.message); });
      let ed = null;
      api('listTagihanTerbukaRumah', { rumah: p.rumah }, { maksUmur: 60000 }).then(d => {
        const box = $('#v-alok'); if (!box) return;
        ed = editorAlokasi(box, d.tagihan, { nominal: () => p.nominal, awal: awalAlokasi(p, d.tagihan), kasPenerima: p.kas });
      }).catch(e => { const b = $('#v-alok'); if (b) b.innerHTML = `<div class="alert warn">${ikon('alert')}<div>Pembagian tidak dapat dimuat (${esc(e.message)}). Pembayaran tetap bisa disetujui dengan pembagian otomatis.</div></div>`; });
      $('#v-ok').onclick = () => sibuk($('#v-ok'), async () => {
        if (ed && !ed.valid()) return toast('Pembagian melebihi nominal pembayaran.', 'err');
        try { const r = await api('verifikasiBayar', Object.assign({ id: p.id, setuju: true }, ed ? { rincian: ed.rincian() } : {})); toast(r.pesan); tampilKuitansi(r.kuitansi); rows.splice(i, 1); if (i >= rows.length) i = rows.length - 1; perbaruiHitung(); rows.length ? gambar() : router(); } catch (e) { gagal(e); }
      });
      $('#v-no').onclick = async () => {
        const a = await mintaTeks('Tolak Pembayaran', 'Alasan penolakan (dikirim ke warga)', { placeholder: 'Contoh: nominal pada bukti tidak sesuai', ya: 'Tolak', bahaya: true });
        if (!a) return;
        try { const r = await api('verifikasiBayar', { id: p.id, setuju: false, alasan: a }); toast(r.pesan); rows.splice(i, 1); if (i >= rows.length) i = rows.length - 1; perbaruiHitung(); rows.length ? gambar() : router(); } catch (e) { gagal(e); }
      };
    };
    gambar();
  }
});

// ============================================================
// CATAT BAYAR TUNAI
// ============================================================
daftarHalaman('catat-tunai', {
  judul: 'Catat Bayar Tunai', ikon: 'wallet', menu: 'Catat Bayar Tunai', pendek: 'Tunai',
  render: async el => {
    const rumah = await daftarRumah(true);
    const umum = Sesi.user.peran === 'bend_umum';
    el.innerHTML = kepala('Catat Pembayaran Tunai', 'Untuk uang tunai yang Anda terima langsung. Tercatat terverifikasi dan sistem membuat kuitansi digital.') + `
    <div class="split"><div class="card"><form id="ct-f" class="stack" novalidate>
      ${field({ n: 'ID_Rumah', l: 'Rumah', t: 'select', req: true, o: opsiRumah(rumah) })}
      ${formHTML([{ n: 'nominal', l: 'Nominal diterima (Rp)', t: 'number', req: true }, { n: 'pembayar', l: 'Nama penyetor', ph: 'Nama yang menyerahkan uang' }])}
      <div id="ct-tag"><p class="muted small">Pilih rumah untuk membagi uang ke tagihan ${umum ? 'IPL, pembangunan, atau iuran lain' : esc(LABEL_KAS[Sesi.user.kas])}.</p></div>
      ${field({ n: 'catatan', l: 'Catatan', t: 'textarea', full: true })}
      <label class="check"><input type="checkbox" id="ct-setuju" required> <span>Warga hadir dan menyetujui pembagian di atas. Kelebihan menjadi saldo di muka untuk bulan berikutnya.</span></label>
      <button class="btn btn-primary" type="submit">${ikon('check')} Simpan & buat kuitansi</button></form></div>
      <div class="card" style="align-self:start"><h3 style="font-size:17px" class="mb-1">${ikon('info')} Ketentuan</h3><ul class="small muted" style="padding-left:18px;margin:0">
        <li>Uang langsung tercatat sebagai pemasukan ${esc(LABEL_KAS[Sesi.user.kas])}.</li>
        ${umum ? '<li>Anda bisa membagi satu setoran untuk <b>IPL</b> dan <b>iuran pembangunan</b> sekaligus. Bagian pembangunan otomatis menjadi titipan yang diserahkan ke Bendahara Kas Pembangunan.</li>' : ''}
        <li>Pembayaran sebagian membuat tagihan berstatus <b>Sebagian</b>.</li><li>Kelebihan menjadi saldo di muka dan otomatis dipakai untuk tagihan berikutnya.</li><li>Salah input? Perbaiki lewat <b>Verifikasi → Riwayat → Koreksi</b>.</li></ul></div></div>`;
    const sel = $('[name=ID_Rumah]', el), nom = $('[name=nominal]', el);
    let ed = null, nomManual = false;
    nom.oninput = () => { nomManual = !!nom.value; if (ed) ed.segarkan(); };
    sel.onchange = async () => {
      const box = $('#ct-tag'); ed = null; if (!sel.value) return;
      box.innerHTML = loader('Memuat tagihan…');
      try {
        const d = await api('listTagihanTerbukaRumah', { rumah: sel.value }, { maksUmur: 60000 });
        const awal = {}; d.tagihan.filter(t => t.kas === Sesi.user.kas).forEach(t => { awal[t.id] = t.sisa; });
        ed = editorAlokasi(box, d.tagihan, {
          nominal: () => Number(nom.value) || 0, awal, kasPenerima: Sesi.user.kas,
          onUbah: tot => { if (!nomManual) { nom.value = tot || ''; } }
        });
        ed.segarkan();
      } catch (e) { box.innerHTML = esc(e.message); }
    };
    $('#ct-f').onsubmit = async e => {
      e.preventDefault(); if (!validasiForm(e.target)) return;
      if (ed && !ed.valid()) return toast('Pembagian melebihi nominal yang diterima.', 'err');
      const d = await bacaForm(e.target);
      await sibuk($('button[type=submit]', e.target), async () => {
        try { const r = await api('catatTunai', { ID_Rumah: d.ID_Rumah, nominal: Number(d.nominal), pembayar: d.pembayar, catatan: d.catatan, rincian: ed ? ed.rincian() : {} }); toast(r.pesan); tampilKuitansi(r.kuitansi); router(); } catch (ex) { gagal(ex); }
      });
    };
  }
});

// ============================================================
// v1.6 — SUMBANGAN (Bendahara Kas Pembangunan) — pengganti "uang di muka" Kas Pembangunan
// Sumber: Warga (blok, no. rumah, nama) → kuitansi digital; bila rumah masih punya iuran pembangunan,
// sebagian uang boleh dipakai sebagai cicilan & sisanya sumbangan. Sumber lain: nama + keterangan/asal.
// ============================================================
const sumbanganTrx = t => t.kas === 'pembangunan' && t.jenis === 'masuk' && t.status === 'dikonfirmasi' && (t.kategori === 'Sumbangan' || /sumbangan/i.test(t.uraian || ''));
daftarHalaman('sumbangan', {
  judul: 'Sumbangan', ikon: 'heart', menu: 'Sumbangan', pendek: 'Sumbangan',
  render: async el => {
    const [rumah, trx] = await Promise.all([daftarRumah(), api('listTransaksi', { kas: 'pembangunan', batas: 300 })]);
    const riwayat = trx.filter(sumbanganTrx);
    const blokList = [...new Set(rumah.map(r => r.blok))];
    const bulan = periodeIni();
    const totBulan = riwayat.filter(t => String(t.tanggal).substr(0, 7) === bulan).reduce((s, t) => s + t.nominal, 0);
    let sumber = 'warga', ed = null, nomManual = false;
    el.innerHTML = kepala('Sumbangan', 'Catat sumbangan untuk Kas Pembangunan dari warga maupun pihak lain. Langsung masuk buku kas dan tercatat di log.') + `
    <div class="split"><div class="card"><form id="sb-f" class="stack" novalidate>
      <div class="field"><label>Sumber sumbangan <span style="color:var(--danger)">*</span></label>
        <div class="seg" role="radiogroup" aria-label="Sumber sumbangan"><button type="button" data-s="warga" class="on" role="radio" aria-checked="true">${ikon('home', 'sm')} Warga</button><button type="button" data-s="lainnya" role="radio" aria-checked="false">${ikon('users', 'sm')} Lainnya</button></div></div>
      <div id="sb-sumber"></div>
      ${formHTML([
        { n: 'nominal', l: 'Nominal sumbangan (Rp)', t: 'number', req: true },
        { n: 'tanggal', l: 'Tanggal diterima', t: 'date', v: hariIni(), req: true, attr: `max="${hariIni()}"` },
        { n: 'metode', l: 'Cara terima', t: 'select', o: [['Tunai', 'Tunai'], ['Transfer', 'Transfer']] }
      ])}
      <div id="sb-cicil"></div>
      ${field({ n: 'catatan', l: 'Catatan', t: 'textarea', full: true, ph: 'Opsional, mis. untuk perbaikan jalan blok C' })}
      ${field({ n: 'file', l: 'Foto bukti / tanda terima (opsional)', t: 'file' })}
      <button class="btn btn-primary" type="submit">${ikon('check')} Simpan sumbangan</button></form></div>
      <div class="stack" style="align-self:start">
        <div class="card"><h3 style="font-size:17px" class="mb-1">${ikon('info')} Ketentuan</h3><ul class="small muted" style="padding-left:18px;margin:0">
          <li>Sumbangan langsung tercatat sebagai pemasukan <b>Kas Pembangunan</b>.</li>
          <li>Kas Pembangunan <b>tidak memakai saldo di muka</b>: kelebihan uang dari warga dicatat sebagai sumbangan.</li>
          <li>Bila rumah masih punya iuran pembangunan, Anda boleh memakai sebagian uang sebagai <b>cicilan iuran</b>; sisanya tetap sumbangan.</li>
          <li>Sumbangan warga mendapat kuitansi digital dan pemberitahuan WhatsApp (bila aktif).</li>
          <li>Salah input? Sumbangan warga dikoreksi lewat <b>Verifikasi → Riwayat → Koreksi</b>; sumbangan pihak lain lewat <b>Buku Kas → Revisi</b>.</li></ul></div>
        <div class="card"><div class="card-h"><h3>${ikon('history')} Sumbangan terakhir</h3><span class="badge info" title="Total uang masuk dari catatan sumbangan bulan ini (termasuk bagian cicilan iuran)">Diterima ${esc(periodeLabel(bulan))}: ${rp(totBulan)}</span></div>
          ${riwayat.length ? riwayat.slice(0, 15).map(t => `<div class="list-item"><div class="grow"><div class="ttl">${esc(t.uraian)}</div><div class="small muted">${esc(tgl(t.tanggal, true))} · ${esc(t.dicatatOleh || '')}</div></div><b class="mono" style="color:var(--green-deep)">+${rp(t.nominal)}</b></div>`).join('')
            : kosong('Belum ada sumbangan tercatat.', 'heart')}
          <a class="btn btn-outline btn-block mt-1" href="#/panel/transaksi">${ikon('list', 'sm')} Buka buku kas</a></div></div></div>`;
    const f = $('#sb-f', el), nom = $('[name=nominal]', f);
    const rumahDari = () => { const b = $('[name=blok]', f), n = $('[name=no]', f); return b && n && b.value && n.value ? rumah.find(r => r.blok === b.value && String(r.no) === n.value) : null; };
    const opsiNo = blok => [['', 'Pilih no. rumah…']].concat(rumah.filter(r => r.blok === blok).map(r => [r.no, 'No. ' + r.no + (r.kepala ? ' — ' + r.kepala : '')]));
    const gambarCicil = async () => {
      const box = $('#sb-cicil'); ed = null; box.innerHTML = '';
      const r = rumahDari();
      if (sumber !== 'warga' || !r) return;
      if (!(r.tunggakan > 0)) { box.innerHTML = `<div class="alert ok">${ikon('check')}<div>Rumah ini tidak punya tunggakan iuran pembangunan. Seluruh uang dicatat sebagai sumbangan.</div></div>`; return; }
      box.innerHTML = `<label class="check"><input type="checkbox" id="sb-pakai"> <span>Rumah ini masih punya iuran pembangunan <b>${rp(r.tunggakan)}</b>. Pakai sebagian uang sebagai <b>cicilan iuran</b> (sisanya tetap sumbangan).</span></label><div id="sb-alok" class="mt-1"></div>`;
      $('#sb-pakai').onchange = async e => {
        const wadah = $('#sb-alok'); ed = null; wadah.innerHTML = '';
        if (!e.target.checked) return;
        wadah.innerHTML = loader('Memuat tagihan…');
        try {
          const d = await api('listTagihanTerbukaRumah', { rumah: r.id });
          const tg = d.tagihan.filter(t => t.kas === 'pembangunan');
          ed = editorAlokasi(wadah, tg, { nominal: () => Number(nom.value) || 0, kasPenerima: 'pembangunan', onUbah: tot => { if (!nomManual) nom.value = tot || ''; } });
          ed.segarkan();
        } catch (ex) { wadah.innerHTML = `<div class="alert err">${ikon('alert')}<div>${esc(ex.message)}</div></div>`; }
      };
    };
    const gambarSumber = () => {
      const box = $('#sb-sumber');
      if (sumber === 'warga') {
        box.innerHTML = formHTML([
          { n: 'blok', l: 'Blok', t: 'select', req: true, o: [['', 'Pilih blok…']].concat(blokList.map(b => [b, 'Blok ' + b])) },
          { n: 'no', l: 'No. rumah', t: 'select', req: true, o: [['', 'Pilih blok dulu']] },
          { n: 'pembayar', l: 'Nama penyumbang', req: true, full: true, ph: 'Ketik nama untuk mencari, atau pilih blok & no. rumah', attr: 'list="sb-nama" autocomplete="off"', hint: 'Terisi otomatis dengan kepala keluarga; boleh diganti dengan nama anggota keluarga yang menyumbang.' }
        ]) + `<datalist id="sb-nama">${rumah.filter(r => r.kepala).map(r => `<option value="${esc(r.kepala)} — Blok ${esc(r.blok)} No. ${esc(r.no)}"></option>`).join('')}</datalist>`;
        const b = $('[name=blok]', box), n = $('[name=no]', box), nm = $('[name=pembayar]', box);
        b.onchange = () => { n.innerHTML = opsiNo(b.value).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(''); gambarCicil(); };
        n.onchange = () => { const r = rumahDari(); if (r && r.kepala) nm.value = r.kepala; gambarCicil(); };
        nm.onchange = () => { // pilih dari daftar nama → blok & no. rumah terisi sendiri
          const m = nm.value.match(/^(.*) — Blok (.+) No\. (.+)$/);
          if (!m) return;
          const r = rumah.find(x => x.blok === m[2] && String(x.no) === m[3]);
          if (!r) return;
          nm.value = m[1]; b.value = r.blok; b.onchange(); n.value = r.no; gambarCicil();
        };
      } else {
        box.innerHTML = formHTML([
          { n: 'nama', l: 'Nama penyumbang', req: true, ph: 'Nama orang / lembaga / perusahaan' },
          { n: 'keterangan', l: 'Keterangan / asal', req: true, ph: 'Mis. donatur luar RT, CSR PT ..., hasil bazar' }
        ]);
      }
      gambarCicil();
    };
    $$('[data-s]', el).forEach(btn => btn.onclick = () => {
      sumber = btn.dataset.s;
      $$('[data-s]', el).forEach(x => { x.classList.toggle('on', x === btn); x.setAttribute('aria-checked', x === btn); });
      gambarSumber();
    });
    nom.oninput = () => { nomManual = !!nom.value; if (ed) ed.segarkan(); };
    gambarSumber();
    f.onsubmit = async e => {
      e.preventDefault(); if (!validasiForm(f)) return;
      if (!(Number(nom.value) > 0)) return toast('Nominal harus lebih dari nol.', 'err');
      if (ed && !ed.valid()) return toast('Cicilan melebihi uang yang diterima.', 'err');
      const d = await bacaForm(f);
      const r = rumahDari();
      if (sumber === 'warga' && !r) return toast('Pilih blok dan no. rumah.', 'err');
      const kirim = { sumber, nominal: Number(d.nominal), tanggal: d.tanggal, metode: d.metode, catatan: d.catatan, file: d.file || undefined };
      if (sumber === 'warga') Object.assign(kirim, { ID_Rumah: r.id, pembayar: d.pembayar, rincian: ed ? ed.rincian() : {} });
      else Object.assign(kirim, { nama: d.nama, keterangan: d.keterangan });
      const cicil = Object.values(kirim.rincian || {}).reduce((s, v) => s + v, 0);
      const ringkas = sumber === 'warga' ? `${esc(d.pembayar)} (Blok ${esc(r.blok)} No. ${esc(r.no)})` : `${esc(d.nama)} — ${esc(d.keterangan)}`;
      if (!await konfirmasi(`Simpan sumbangan <b>${rp(kirim.nominal)}</b> dari ${ringkas}?${cicil ? `<br><span class="small muted">${rp(cicil)} untuk cicilan iuran pembangunan, ${rp(kirim.nominal - cicil)} sumbangan.</span>` : ''}`, { ya: 'Simpan' })) return;
      await sibuk($('button[type=submit]', f), async () => {
        try {
          const h = await api('catatSumbangan', kirim);
          toast(h.pesan);
          if (h.kuitansi) tampilKuitansi(h.kuitansi); else if (h.tanda) tampilTandaSumbangan(h.tanda);
          router();
        } catch (ex) { gagal(ex); }
      });
    };
  }
});
/** Tanda terima sumbangan dari pihak lain (bukan warga) */
function tampilTandaSumbangan(t) {
  const isi = `<div class="kuitansi print-area" id="tsb">
    <div class="center"><div style="width:56px;height:56px;margin:0 auto 6px">${logoImg()}</div><b>${esc(t.namaRT || Identitas.data.namaRT)}</b><div class="xs muted">${esc(t.alamatRT || '')}</div></div>
    <hr style="border:0;border-top:2px solid var(--navy);margin:12px 0">
    <h3 class="center" style="font-size:17px">TANDA TERIMA SUMBANGAN</h3><div class="center mono muted">${esc(t.id)}</div>
    <dl class="kv mt-2"><dt>Diterima dari</dt><dd>${esc(t.nama)}</dd><dt>Keterangan</dt><dd>${esc(t.keterangan || '-')}</dd><dt>Tanggal</dt><dd>${esc(tgl(t.tanggal))}</dd><dt>Cara terima</dt><dd>${esc(t.metode || 'Tunai')}</dd><dt>Untuk</dt><dd>Kas Pembangunan</dd>${t.catatan ? `<dt>Catatan</dt><dd>${esc(t.catatan)}</dd>` : ''}</dl>
    <table class="tbl mt-2"><tbody><tr><td><b>Jumlah sumbangan</b></td><td class="money"><b>${rp(t.nominal)}</b></td></tr></tbody></table>
    <p class="xs muted mt-2 mb-0">Dicatat oleh ${esc(t.petugas || '')} (Bendahara Kas Pembangunan). Terima kasih atas sumbangan Anda.</p></div>`;
  const m = modal({ judul: 'Tanda Terima Sumbangan', ikonJudul: 'heart', isi, kaki: `<button class="btn btn-outline" id="ts-p">${ikon('printer')} Cetak / simpan PDF</button><button class="btn btn-primary" id="ts-x">Tutup</button>` });
  $('#ts-x', m.el).onclick = m.tutup;
  $('#ts-p', m.el).onclick = () => cetakHTML($('#tsb', m.el).outerHTML, 'Tanda terima ' + t.id);
}

/** v1.5: koreksi pembayaran yang sudah terverifikasi (salah nominal / salah pembagian) atau pembatalan */
async function formKoreksiBayar(p) {
  const t = toastLoading('Memuat data pembayaran…');
  let d;
  try { d = await api('listTagihanTerbukaRumah', { rumah: p.rumah, bayar: p.id }, { segar: true }); } catch (e) { t(); return gagal(e); }
  t();
  const awal = {}; (p.alokasi || []).forEach(a => { awal[a.tagihan] = (awal[a.tagihan] || 0) + a.nominal; });
  const m = modal({ judul: 'Koreksi Pembayaran ' + p.id, ikonJudul: 'edit', besar: true, isi: `
    <div class="alert warn mb-2">${ikon('alert')}<div>Gunakan bila ada <b>salah input</b> yang baru diketahui setelah verifikasi. Semua perubahan tercatat di log dan dapat dilihat Ketua RT &amp; Sekretaris.</div></div>
    <dl class="kv mb-2"><dt>Rumah</dt><dd>${esc(p.rumahLabel)} — ${esc(p.kepala || p.pembayar || '-')}</dd><dt>Metode</dt><dd>${esc(p.metode)} · ${esc(tglJam(p.tanggal))}</dd><dt>Nominal tercatat</dt><dd class="mono">${rp(p.nominal)}</dd></dl>
    ${(p.koreksi || []).length ? `<details class="mb-2"><summary style="cursor:pointer">Riwayat koreksi (${p.koreksi.length})</summary>${p.koreksi.map(k => `<div class="small mt-1">${esc(tglJam(k.t))} · ${esc(k.nama || k.oleh)}: ${rp(k.nominalLama)} → ${k.batal ? 'dibatalkan' : rp(k.nominalBaru)} — ${esc(k.alasan)}</div>`).join('')}</details>` : ''}
    <form id="kb-f" class="stack">${field({ n: 'nominal', l: 'Nominal yang benar (Rp)', t: 'number', v: p.nominal, req: true })}
      <div id="kb-alok"></div>
      ${field({ n: 'alasan', l: 'Alasan koreksi', t: 'textarea', req: true, ph: 'Contoh: nominal di bukti 190.000, bukan 200.000' })}</form>`,
    kaki: `<button class="btn btn-danger" id="kb-batal">${ikon('xcircle')} Batalkan pembayaran</button><button class="btn btn-primary" id="kb-ok">${ikon('check')} Simpan koreksi</button>` });
  const f = $('#kb-f', m.el);
  const ed = editorAlokasi($('#kb-alok', m.el), d.tagihan, { nominal: () => Number($('[name=nominal]', f).value) || 0, awal, kasPenerima: p.kas });
  $('[name=nominal]', f).oninput = () => ed.segarkan();
  $('#kb-ok', m.el).onclick = () => {
    if (!validasiForm(f)) return;
    if (!ed.valid()) return toast('Pembagian melebihi nominal.', 'err');
    sibuk($('#kb-ok', m.el), async () => {
      try { const r = await api('koreksiPembayaran', { id: p.id, nominal: Number($('[name=nominal]', f).value), rincian: ed.rincian(), alasan: $('[name=alasan]', f).value.trim() }); m.tutup(); toast(r.pesan); if (r.kuitansi) tampilKuitansi(r.kuitansi); router(); } catch (e) { gagal(e); }
    });
  };
  $('#kb-batal', m.el).onclick = async () => {
    const al = $('[name=alasan]', f).value.trim();
    if (!al) { toast('Isi alasan terlebih dahulu.', 'err'); $('[name=alasan]', f).focus(); return; }
    if (!await konfirmasi(`Batalkan pembayaran <b>${esc(p.id)}</b> sebesar <b>${rp(p.nominal)}</b>? Tagihan terkait kembali terbuka dan uang dikeluarkan dari ${esc(p.kasLabel)}.`, { ya: 'Ya, batalkan', bahaya: true })) return;
    try { const r = await api('koreksiPembayaran', { id: p.id, batal: true, alasan: al }); m.tutup(); toast(r.pesan); router(); } catch (e) { gagal(e); }
  };
}

// ============================================================
// TUNGGAKAN LAMA (sebelum aplikasi dipakai) — Bendahara Kas Umum & Kas Pembangunan
// ============================================================
daftarHalaman('tunggakan-lama', {
  judul: 'Tunggakan Lama', ikon: 'history', menu: 'Input Tunggakan Lama',
  render: async el => {
    const u = Sesi.user;
    const [rumah, tagihan, set] = await Promise.all([daftarRumah(true), api('listTagihan', { kategori: 'KTG-TUNGGAKAN' }), api('getPengaturan')]);
    const defNom = u.kas === 'umum' ? Number(set.nilai.IPL_NOMINAL) || '' : '';
    const defKet = u.kas === 'umum' ? 'IPL' : 'Iuran Pembangunan';
    const lalu = tambahBulan(periodeIni(), -1);
    el.innerHTML = kepala('Input Tunggakan Lama', 'Catat tunggakan warga dari <b>sebelum aplikasi dipakai</b>. Tunggakan muncul di tagihan warga dan bisa dibayar seperti tagihan biasa.') + `
    <div class="split"><div class="card"><form id="tl-f" class="stack" novalidate>
      ${field({ n: 'ID_Rumah', l: 'Rumah', t: 'select', req: true, o: opsiRumah(rumah) })}
      <div class="form-grid two">
        ${field({ n: 'bulan', l: 'Berapa bulan menunggak?', t: 'number', req: true, v: 1, attr: 'min="1" max="60"' })}
        ${field({ n: 'sampaiPeriode', l: 'Bulan terakhir yang belum dibayar', t: 'month', req: true, v: lalu, attr: 'max="' + periodeIni() + '"' })}
      </div>
      <div class="field"><label>Cara mengisi jumlah</label><div class="seg" id="tl-mode"><button type="button" class="on" data-m="perBulan">Nominal per bulan</button><button type="button" data-m="total">Total tunggakan</button></div></div>
      ${field({ n: 'nominal', l: 'Nominal per bulan (Rp)', t: 'number', req: true, v: defNom })}
      ${field({ n: 'keterangan', l: 'Jenis iuran', v: defKet, hint: 'Tampil di tagihan warga, misal "IPL" atau "Iuran Pembangunan".' })}
      <label class="check"><input type="checkbox" name="satuTagihan"> <span>Gabung jadi <b>satu tagihan</b> (tidak dirinci per bulan)</span></label>
      <div id="tl-prev"></div>
      <button class="btn btn-primary" type="submit">${ikon('check')} Simpan tunggakan</button></form></div>
      <div class="card" style="align-self:start"><h3 style="font-size:17px" class="mb-1">${ikon('info')} Cara kerja</h3><ul class="small muted" style="padding-left:18px;margin:0">
        <li>Tunggakan dibuat sebagai tagihan ${esc(LABEL_KAS[u.kas])} per bulan (atau satu tagihan bila digabung).</li>
        <li>Bila Anda mengisi <b>total</b>, nominal dibagi rata ke setiap bulan.</li>
        <li>Bulan yang sudah punya tagihan/tunggakan otomatis ditolak agar tidak dobel.</li>
        <li>Saldo di muka warga di kas ini langsung dipakai untuk melunasi.</li>
        <li>Salah input? Batalkan tagihannya di tabel di bawah (selama belum dibayar).</li></ul></div></div>
    <div class="card flush mt-3"><div class="card-h"><h3>${ikon('list')} Tunggakan lama tercatat</h3><span class="small muted">${tagihan.length} tagihan · sisa ${rp(tagihan.reduce((x, t) => x + t.sisa, 0))}</span></div>
      ${tagihan.length ? `<div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Rumah</th><th>Tunggakan</th><th class="right">Nominal</th><th class="right">Sisa</th><th>Status</th><th></th></tr></thead><tbody>
      ${tagihan.map(t => `<tr><td data-l="Rumah"><b>${esc(t.rumahLabel)}</b><div class="sub">${esc(t.kepala || '-')}</div></td><td data-l="Tunggakan">${esc(t.label)}</td><td data-l="Nominal" class="money">${rp(t.nominal)}</td><td data-l="Sisa" class="money">${rp(t.sisa)}</td><td data-l="Status">${badge(t.status)}</td><td data-l="">${t.terbayar === 0 ? `<button class="btn btn-ghost btn-sm" onclick="batalTagihan('${t.id}')" title="Batalkan">${ikon('xcircle', 'sm')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : kosong('Belum ada tunggakan lama yang dicatat.', 'history')}</div>`;
    const f = $('#tl-f');
    let mode = 'perBulan';
    const prev = () => {
      const n = Math.max(0, Math.round(Number($('[name=bulan]', f).value) || 0));
      const nom = Math.round(Number($('[name=nominal]', f).value) || 0);
      const akhir = $('[name=sampaiPeriode]', f).value;
      const satu = $('[name=satuTagihan]', f).checked;
      if (!n || !nom || !akhir) { $('#tl-prev').innerHTML = ''; return; }
      const total = mode === 'total' ? nom : nom * n;
      const awal = tambahBulan(akhir, -(n - 1));
      const per = Math.floor(total / n);
      $('#tl-prev').innerHTML = `<div class="alert ok">${ikon('receipt')}<div><b>${satu ? '1 tagihan' : n + ' tagihan'}</b> · total <b class="mono">${rp(total)}</b><br><span class="small">${esc(periodeLabel(awal))}${n > 1 ? ' – ' + esc(periodeLabel(akhir)) : ''}${!satu && n > 1 ? ' · ' + rp(per) + ' per bulan' + (total - per * n ? ' (bulan terakhir ' + rp(per + total - per * n) + ')' : '') : ''}</span></div></div>`;
    };
    $$('#tl-mode button').forEach(b => b.onclick = () => {
      mode = b.dataset.m; $$('#tl-mode button').forEach(x => x.classList.toggle('on', x === b));
      $('[name=nominal]', f).closest('.field').querySelector('label').innerHTML = (mode === 'total' ? 'Total tunggakan (Rp)' : 'Nominal per bulan (Rp)') + ' <span style="color:var(--danger)">*</span>';
      prev();
    });
    $$('input', f).forEach(i => { i.addEventListener('input', prev); i.addEventListener('change', prev); });
    prev();
    f.onsubmit = async e => {
      e.preventDefault(); if (!validasiForm(f)) return;
      const d = await bacaForm(f);
      const lbl = (rumah.find(x => x.id === d.ID_Rumah) || {});
      if (!await konfirmasi(`Catat tunggakan ${esc(d.keterangan || defKet)} untuk Blok ${esc(lbl.blok)} No. ${esc(lbl.no)}?<br>${esc($('#tl-prev').textContent)}`, { ya: 'Ya, simpan' })) return;
      await sibuk($('button[type=submit]', f), async () => {
        try { const r = await api('catatTunggakanLama', { ID_Rumah: d.ID_Rumah, bulan: Number(d.bulan), sampaiPeriode: d.sampaiPeriode, nominal: Number(d.nominal), mode, keterangan: d.keterangan, satuTagihan: d.satuTagihan }); toast(r.pesan); router(); } catch (ex) { gagal(ex); }
      });
    };
  }
});

// ============================================================
// TRANSAKSI / BUKU KAS
// ============================================================
daftarHalaman('transaksi', {
  judul: 'Buku Kas', ikon: 'bank', menu: 'Buku Kas & Transaksi', pendek: 'Kas',
  render: async el => {
    const u = Sesi.user, bend = isBend();
    let kas = bend ? u.kas : '';
    const muat = async () => {
      const [ring, trx] = await Promise.all([api('ringkasanKas'), api('listTransaksi', { kas, batas: 300 })]);
      const r = kas ? ring.find(x => x.kas === kas) : null;
      window._trx = trx;
      // v1.5: tombol per kas — jimpitan & sosial: pemasukan dan pengeluaran dalam satu menu
      const tombol = !bend ? '' : u.kas === 'jimpitan'
        ? `<button class="btn btn-outline" id="tx-sa">${ikon('database')} Saldo awal kas</button><button class="btn btn-primary" id="tx-jmp">${ikon('coins')} Jimpitan mingguan</button><button class="btn btn-outline" id="tx-in">${ikon('plus')} Pemasukan lain</button><button class="btn btn-outline" id="tx-out">${ikon('wallet')} Pengeluaran</button>`
        : u.kas === 'sosial'
          ? `<button class="btn btn-outline" id="tx-sa">${ikon('database')} Saldo awal kas</button><button class="btn btn-outline" id="tx-in">${ikon('plus')} Dana masuk</button><button class="btn btn-primary" id="tx-snt">${ikon('heart')} Santunan / penjengukan</button><button class="btn btn-outline" id="tx-out">${ikon('wallet')} Pengeluaran lain</button>`
          : `<button class="btn btn-outline" id="tx-sa">${ikon('database')} Saldo awal kas</button><button class="btn btn-outline" id="tx-in">${ikon('plus')} Pemasukan</button><button class="btn btn-primary" id="tx-out">${ikon('wallet')} Pengeluaran</button>${u.peran === 'bend_umum' ? `<button class="btn btn-accent" id="tx-st">${ikon('swap')} Serah terima</button>` : ''}`;
      const desk = !bend ? 'Pengawasan seluruh transaksi empat kas (baca saja).'
        : u.kas === 'jimpitan' ? 'Uang masuk & keluar Kas Jimpitan dalam satu menu. Salah input bisa direvisi.'
          : u.kas === 'sosial' ? 'Dana masuk dan santunan (jenguk sakit dirawat / keluarga meninggal), maks. 2x per rumah per periode Juli–Juni.'
            : 'Catat pemasukan lain, pengeluaran, dan serah terima kas. Salah input bisa direvisi atau dibatalkan (tercatat di log).';
      el.innerHTML = kepala(bend ? LABEL_KAS[u.kas] : 'Buku Kas', desk, tombol) + `
      ${!bend ? `<div class="tabs mb-2"><button class="tab ${!kas ? 'on' : ''}" data-k="">Semua kas</button>${Object.keys(LABEL_KAS).map(k => `<button class="tab ${kas === k ? 'on' : ''}" data-k="${k}">${LABEL_KAS[k]}</button>`).join('')}</div>` : ''}
      ${bend && r && !r.saldoAwal ? `<div class="alert warn mb-2">${ikon('alert')}<div><b>Saldo awal kas belum diisi.</b> Bila ${esc(LABEL_KAS[u.kas])} sudah memiliki uang sebelum aplikasi dipakai, isi lewat tombol <b>Saldo awal kas</b> agar saldo di aplikasi sama dengan uang sebenarnya.</div></div>` : ''}
      ${u.peran === 'bend_umum' && r ? kartuPosisiKas(r) : ''}
      <div class="grid g-4 mb-2">${(kas ? [r] : ring).map(k => kpiCard('bank', k.label, `<span class="mono" style="font-size:22px">${rp(k.saldo)}</span>`, `Bulan ini +${rp(k.masukBulanIni)} / −${rp(k.keluarBulanIni)}${k.saldoAwal ? '<br>Saldo awal ' + rp(k.saldoAwal.nominal) + ' per ' + tgl(k.saldoAwal.tanggal, true) : ''}${k.titipan ? '<br>Titipan masuk: ' + rp(k.titipan) : ''}${k.dalamProses ? '<br>Usulan keluar: ' + rp(k.dalamProses) : ''}`)).join('')}</div>
      <div class="card flush"><div class="card-h"><h3>${ikon('receipt')} Mutasi</h3><button class="btn btn-outline btn-sm" id="tx-xls">${ikon('download', 'sm')} Excel</button></div>${tabelTrx(trx, {
        kas: !kas, aksi: t => {
          const st = t.jenis === 'serah_terima' || t.jenis === 'alokasi';
          const byr = String(t.ref).startsWith('BYR');
          const rev = t.revisi ? `<span class="badge info" title="Pernah direvisi">${ikon('edit', 'sm')} ${t.revisi}x</span>` : '';
          if (bend && t.status !== 'dibatalkan' && t.jenis !== 'saldo_awal') {
            if (st && t.status === 'diusulkan' && t.tujuan === u.kas) return `<button class="btn btn-accent btn-sm" onclick="konfSerah('${t.id}',true,this)">Terima</button>`;
            if (st && t.status === 'diusulkan' && !byr) return `<button class="btn btn-ghost btn-sm" title="Batalkan usulan" onclick="batalTrx('${t.id}')">${ikon('xcircle', 'sm')}</button>`;
            if (st && byr && t.status === 'diusulkan') return `<span class="badge proses" title="Titipan dari pembayaran ${esc(t.ref)}">Titipan</span>`;
            if (!st && t.kas === u.kas && !byr) return rev + `<button class="btn btn-ghost btn-sm" title="Revisi (salah input)" onclick="formRevisiTrx(_trx.find(x=>x.id==='${t.id}'))">${ikon('edit', 'sm')}</button><button class="btn btn-ghost btn-sm" title="Batalkan" onclick="batalTrx('${t.id}')">${ikon('xcircle', 'sm')}</button>`;
          }
          return rev + (t.buktiId ? `<button class="btn btn-ghost btn-sm" onclick="bukaBerkas('${t.buktiId}')">${ikon('eye', 'sm')}</button>` : '');
        }
      })}</div>`;
      $$('[data-k]', el).forEach(b => b.onclick = () => { kas = b.dataset.k; el.innerHTML = loader(); muat(); });
      $('#tx-xls').onclick = () => eksporExcel(trx.map(t => ({ Tanggal: t.tanggal, ID: t.id, Kas: t.kasLabel, Jenis: t.jenis, Kategori: t.kategori, Uraian: t.uraian, Nominal: t.nominal, Status: t.status, Pencatat: t.dicatatOleh, Revisi: t.revisi || 0 })), 'Buku_Kas_' + (kas || 'semua') + '_' + hariIni() + '.xlsx', 'Mutasi');
      if ($('#tx-sa')) $('#tx-sa').onclick = () => formSaldoAwal(r);
      if ($('#tx-in')) $('#tx-in').onclick = () => formTrx('masuk');
      if ($('#tx-out')) $('#tx-out').onclick = () => formTrx('keluar');
      if ($('#tx-st')) $('#tx-st').onclick = formSerahTerima;
      if ($('#tx-jmp')) $('#tx-jmp').onclick = formJimpitan;
      if ($('#tx-snt')) $('#tx-snt').onclick = formSantunan;
      pasangPosisiKas(el);
    };
    await muat();
  }
});

/** v1.5: posisi Kas Umum — keseluruhan, untuk bulan berikutnya, dan kas aktual yang bisa dipakai */
let _posisiKas = 'keseluruhan';
function kartuPosisiKas(r) {
  const depan = (r.saldoMukaWarga || 0) + (r.dalamProses || 0);
  const aktual = r.saldo - depan;
  const opsi = {
    keseluruhan: ['Saldo kas keseluruhan', r.saldo, 'Semua uang ' + esc(r.label) + ' yang Anda pegang saat ini.'],
    depan: ['Kas untuk bulan berikutnya', depan, 'Uang yang sudah ada peruntukannya: saldo di muka warga (kelebihan bayar untuk tagihan bulan depan) dan titipan/serah terima yang belum diserahkan ke kas lain.'],
    aktual: ['Kas aktual (bisa dipakai)', aktual, 'Keseluruhan dikurangi kas untuk bulan berikutnya. Inilah uang yang aman dipakai untuk operasional.']
  };
  const [jdl, nilai, ket] = opsi[_posisiKas];
  return `<div class="card mb-2" id="posisi-kas"><div class="card-h"><h3>${ikon('wallet')} Posisi ${esc(r.label)}</h3>
    <div class="seg">${[['keseluruhan', 'Keseluruhan'], ['depan', 'Bulan berikutnya'], ['aktual', 'Aktual']].map(([k, l]) => `<button type="button" data-pos="${k}" class="${k === _posisiKas ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row between top"><div><div class="small muted">${jdl}</div><div class="mono" style="font-size:30px;font-weight:700;${nilai < 0 ? 'color:var(--danger)' : ''}">${rp(nilai)}</div><p class="small muted mb-0" style="max-width:520px">${ket}</p></div>
    <dl class="kv" style="min-width:260px;margin:0"><dt>Keseluruhan</dt><dd class="mono right">${rp(r.saldo)}</dd><dt>Saldo di muka warga</dt><dd class="mono right">−${rp(r.saldoMukaWarga || 0)}</dd><dt>Titipan belum diserahkan</dt><dd class="mono right">−${rp(r.dalamProses || 0)}</dd><dt><b>Aktual</b></dt><dd class="mono right"><b>${rp(aktual)}</b></dd></dl></div></div>`;
}
function pasangPosisiKas(root) {
  $$('[data-pos]', root).forEach(b => b.onclick = () => {
    _posisiKas = b.dataset.pos;
    const kartu = $('#posisi-kas', root); if (!kartu) return;
    api('ringkasanKas').then(ring => { const r = ring.find(x => x.kas === 'umum'); if (!r) return; kartu.outerHTML = kartuPosisiKas(r); pasangPosisiKas(root); });
  });
}

/** v1.5: jimpitan mingguan dicatat dari menu Buku Kas */
async function formJimpitan() {
  const set = (await api('getPengaturan')).nilai;
  const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const senin = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const m = modal({ judul: 'Catat Jimpitan Mingguan', ikonJudul: 'coins', isi: `<div class="alert info mb-2">${ikon('info')}<div>Isi <b>total uang jimpitan satu RT</b> yang diambil pengurus dari kotak di setiap rumah minggu ini (bukan per rumah).</div></div>
    <form id="jm-f">${formHTML([
      { n: 'Minggu_Mulai', l: 'Awal minggu', t: 'date', v: senin, req: true },
      { n: 'Total', l: 'Total jimpitan (Rp)', t: 'number', v: set.JIMPITAN_MINGGUAN !== '0' ? set.JIMPITAN_MINGGUAN : '', req: true },
      { n: 'Keterangan', l: 'Keterangan (opsional)', t: 'textarea', full: true, ph: 'Contoh: diambil oleh petugas ronda Sabtu malam' }
    ])}</form>`, kaki: `<button class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" id="jm-ok">${ikon('check')} Simpan</button>` });
  $('[data-x]', m.el).onclick = m.tutup;
  $('#jm-ok', m.el).onclick = () => { const f = $('#jm-f', m.el); if (!validasiForm(f)) return; sibuk($('#jm-ok', m.el), async () => { try { const r = await api('catatJimpitan', await bacaForm(f)); m.tutup(); toast(r.pesan); router(); } catch (e) { gagal(e); } }); };
}

/** v1.5: santunan / penjengukan Kas Sosial dengan pilihan Blok & No rumah dan keperluan */
const KEPERLUAN_SOSIAL = ['Jenguk keluarga sakit dirawat', 'Santunan keluarga meninggal', 'Bantuan sosial lainnya'];
async function formSantunan() {
  const rumah = await daftarRumah();
  const blok = [...new Set(rumah.map(r => r.blok))];
  const m = modal({ judul: 'Santunan / Penjengukan', ikonJudul: 'heart', besar: true, isi: `<form id="sn-f">${formHTML([
    { n: 'Tanggal', l: 'Tanggal', t: 'date', v: hariIni(), req: true },
    { n: 'Jenis_Bantuan', l: 'Keperluan', t: 'select', o: KEPERLUAN_SOSIAL, req: true },
    { n: 'blok', l: 'Blok', t: 'select', o: [['', 'Pilih blok…']].concat(blok.map(b => [b, 'Blok ' + b])), req: true },
    { n: 'ID_Rumah', l: 'No. rumah', t: 'select', o: [['', 'Pilih blok dulu']], req: true },
    { n: 'Nama_Penerima', l: 'Nama warga yang dijenguk / almarhum', req: true }, { n: 'Nominal', l: 'Nominal (Rp)', t: 'number', req: true },
    { n: 'Tujuan', l: 'Keterangan (rumah sakit, hubungan keluarga, dll.)', t: 'textarea', full: true },
    { n: 'file', l: 'Bukti / foto (opsional)', t: 'file', full: true }
  ])}<div id="sn-info" class="mt-2"></div></form>`, kaki: `<button class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" id="sn-ok">${ikon('check')} Simpan</button>` });
  const f = $('#sn-f', m.el);
  $('[data-x]', m.el).onclick = m.tutup;
  const selNo = $('[name=ID_Rumah]', f);
  $('[name=blok]', f).onchange = e => { selNo.innerHTML = '<option value="">Pilih nomor…</option>' + rumah.filter(r => r.blok === e.target.value).map(r => `<option value="${esc(r.id)}">No. ${esc(r.no)}${r.kepala ? ' — ' + esc(r.kepala) : ''}</option>`).join(''); $('#sn-info', m.el).innerHTML = ''; };
  const cekJenguk = async () => {
    const box = $('#sn-info', m.el); if (!selNo.value) { box.innerHTML = ''; return; }
    const r = rumah.find(x => x.id === selNo.value);
    if (r && !$('[name=Nama_Penerima]', f).value) $('[name=Nama_Penerima]', f).value = r.kepala || '';
    try {
      const per = periodeSosial($('[name=Tanggal]', f).value || hariIni());
      const d = await api('listRekapSosial', { rumah: selNo.value, dari: per[0], sampai: per[1] }, { segar: true });
      const n = d.data.filter(x => x.jenguk).length;
      box.innerHTML = `<div class="alert ${n >= d.batas ? 'warn' : 'info'}">${ikon(n >= d.batas ? 'alert' : 'info')}<div>Periode ${esc(labelPeriodeSosial(per))}: rumah ini sudah <b>${n} kali</b> menerima penjengukan/santunan (maksimal ${d.batas}).${d.data.length ? '<br><span class="small">' + d.data.map(x => esc(tgl(x.tanggal, true)) + ' · ' + esc(x.jenis)).join('<br>') + '</span>' : ''}</div></div>`;
    } catch (e) { box.innerHTML = ''; }
  };
  selNo.onchange = cekJenguk; $('[name=Tanggal]', f).onchange = cekJenguk;
  const kirim = async alasanLewat => {
    const d = await bacaForm(f); delete d.blok; d.Nominal = Number(d.Nominal); if (alasanLewat) d.alasanLewat = alasanLewat;
    return api('catatBansos', d);
  };
  $('#sn-ok', m.el).onclick = () => { if (!validasiForm(f)) return; sibuk($('#sn-ok', m.el), async () => {
    try { const r = await kirim(); m.tutup(); toast(r.pesan); router(); }
    catch (e) {
      if (e.kode !== 'BATAS_JENGUK') return gagal(e);
      const al = await mintaTeks('Melebihi batas 2x per periode', e.message, { ya: 'Tetap catat', placeholder: 'Alasan, contoh: keputusan rapat pengurus' });
      if (!al) return;
      try { const r = await kirim(al); m.tutup(); toast(r.pesan); router(); } catch (e2) { gagal(e2); }
    }
  }); };
}
function periodeSosial(t) { const y = Number(String(t).substr(0, 4)), mo = Number(String(t).substr(5, 2)); const a = mo >= 7 ? y : y - 1; return [a + '-07-01', (a + 1) + '-06-30']; }
function labelPeriodeSosial(p) { return 'Juli ' + p[0].substr(0, 4) + ' – Juni ' + p[1].substr(0, 4); }

/** v1.5: revisi transaksi kas manual setelah tercatat (salah input) */
function formRevisiTrx(t) {
  if (!t) return;
  const m = modal({ judul: 'Revisi Transaksi', ikonJudul: 'edit', isi: `<div class="alert info mb-2">${ikon('info')}<div>Perubahan tercatat di log dan dapat dilihat Ketua RT &amp; Sekretaris. ${t.revisi ? 'Transaksi ini sudah direvisi ' + t.revisi + 'x.' : ''}</div></div>
    <div class="small muted mb-1 mono">${esc(t.id)} · ${t.jenis === 'masuk' ? 'Pemasukan' : 'Pengeluaran'}</div>
    <form id="rv-f">${formHTML([
      { n: 'Tanggal', l: 'Tanggal', t: 'date', v: t.tanggal, req: true }, { n: 'Nominal', l: 'Nominal (Rp)', t: 'number', v: t.nominal, req: true },
      { n: 'Kategori', l: 'Kategori', v: t.kategori }, { n: 'Uraian', l: 'Uraian', t: 'textarea', v: t.uraian, full: true },
      { n: 'alasan', l: 'Alasan revisi', t: 'textarea', req: true, full: true, ph: 'Contoh: salah ketik nominal, seharusnya 85.000' }
    ])}</form>`, kaki: `<button class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" id="rv-ok">${ikon('check')} Simpan revisi</button>` });
  $('[data-x]', m.el).onclick = m.tutup;
  $('#rv-ok', m.el).onclick = () => { const f = $('#rv-f', m.el); if (!validasiForm(f)) return; sibuk($('#rv-ok', m.el), async () => { try { const d = await bacaForm(f); d.id = t.id; d.Nominal = Number(d.Nominal); const r = await api('revisiTransaksi', d); m.tutup(); toast(r.pesan); router(); } catch (e) { gagal(e); } }); };
}
function formTrx(jenis) {
  const k = Sesi.user.kas;
  const kat = jenis === 'masuk'
    ? (k === 'sosial' ? ['Sumbangan warga', 'Donasi', 'Lainnya'] : k === 'jimpitan' ? ['Jimpitan tambahan', 'Sumbangan langsung', 'Lainnya'] : ['Sumbangan langsung', 'Donasi', 'Hibah', 'Lainnya'])
    : (k === 'sosial' ? ['Pembelian bingkisan / parsel', 'Karangan bunga', 'Transportasi penjengukan', 'Lainnya'] : ['Operasional', 'Kebersihan', 'Keamanan', 'Perbaikan fasilitas', 'Kegiatan RT', 'Lainnya']);
  const m = modal({ judul: jenis === 'masuk' ? (k === 'sosial' ? 'Dana Masuk Kas Sosial' : 'Catat Pemasukan') : (k === 'sosial' ? 'Pengeluaran Lain Kas Sosial' : 'Catat Pengeluaran'), ikonJudul: 'wallet', isi: `<form id="tx-f">${formHTML([
    { n: 'Tanggal', l: 'Tanggal', t: 'date', v: hariIni(), req: true }, { n: 'Nominal', l: 'Nominal (Rp)', t: 'number', req: true },
    { n: 'Kategori', l: 'Kategori', t: 'select', o: kat }, { n: jenis === 'masuk' ? 'Sumber' : 'Tujuan', l: jenis === 'masuk' ? 'Sumber dana' : 'Dibayarkan kepada' },
    { n: 'Uraian', l: 'Uraian', t: 'textarea', req: true, full: true }, { n: 'file', l: 'Bukti / nota (opsional)', t: 'file', full: true }
  ])}</form>`, kaki: `<button class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" id="tx-ok">${ikon('check')} Simpan</button>` });
  $('[data-x]', m.el).onclick = m.tutup;
  $('#tx-ok', m.el).onclick = () => { const f = $('#tx-f', m.el); if (!validasiForm(f)) return; sibuk($('#tx-ok', m.el), async () => { try { const d = await bacaForm(f); d.Jenis = jenis; d.Nominal = Number(d.Nominal); const r = await api('catatTransaksi', d); m.tutup(); toast(r.pesan); router(); } catch (e) { gagal(e); } }); };
}
/** Saldo awal kas: uang yang sudah ada sebelum aplikasi dipakai (satu per kas, bisa diubah) */
function formSaldoAwal(r) {
  const sa = (r && r.saldoAwal) || null;
  const m = modal({ judul: 'Saldo Awal ' + LABEL_KAS[Sesi.user.kas], ikonJudul: 'database', isi: `
    <div class="alert info mb-2">${ikon('info')}<div>Isi jumlah uang kas yang <b>sudah ada sebelum aplikasi dipakai</b>. Saldo awal ikut dihitung di saldo kas, tetapi <b>tidak</b> dihitung sebagai pemasukan bulanan.${sa ? '<br>Saat ini: <b>' + rp(sa.nominal) + '</b> per ' + esc(tgl(sa.tanggal)) + '. Isi <b>0</b> untuk menghapus.' : ''}</div></div>
    <form id="sa-f">${formHTML([
      { n: 'Nominal', l: 'Saldo awal (Rp)', t: 'number', v: sa ? sa.nominal : '', req: true, ph: 'Contoh: 2500000' },
      { n: 'Tanggal', l: 'Per tanggal', t: 'date', v: sa ? sa.tanggal : hariIni(), req: true, hint: 'Tanggal saat uang kas dihitung, sebaiknya sebelum transaksi pertama di aplikasi.' },
      { n: 'Uraian', l: 'Catatan (opsional)', t: 'textarea', full: true, ph: 'Contoh: Serah terima dari bendahara periode lalu' }
    ])}</form><div class="small muted mt-1" id="sa-prev"></div>`,
    kaki: `<button class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" id="sa-ok">${ikon('check')} Simpan saldo awal</button>` });
  const f = $('#sa-f', m.el);
  const prev = () => { const v = Number($('[name=Nominal]', f).value || 0); $('#sa-prev', m.el).innerHTML = v ? 'Akan tercatat: <b class="mono">' + rp(v) + '</b>' : ''; };
  $('[name=Nominal]', f).oninput = prev; prev();
  $('[data-x]', m.el).onclick = m.tutup;
  $('#sa-ok', m.el).onclick = () => { if (!validasiForm(f)) return; sibuk($('#sa-ok', m.el), async () => { try { const d = await bacaForm(f); d.Nominal = Number(d.Nominal); const x = await api('simpanSaldoAwal', d); m.tutup(); toast(x.pesan); router(); } catch (e) { gagal(e); } }); };
}

async function formSerahTerima() {
  const set = (await api('getPengaturan')).nilai;
  const m = modal({ judul: 'Usulkan Serah Terima Kas', ikonJudul: 'swap', isi: `<div class="alert info mb-2">${ikon('info')}<div>Saldo kas tujuan baru bertambah setelah bendahara kas tujuan <b>mengonfirmasi</b>. Sebelum itu tercatat sebagai dana titipan.</div></div>
    <form id="st-f">${formHTML([{ n: 'Tujuan', l: 'Kas tujuan', t: 'select', o: [['pembangunan', 'Kas Pembangunan'], ['sosial', 'Kas Sosial'], ['jimpitan', 'Kas Jimpitan']] }, { n: 'Nominal', l: 'Nominal (Rp)', t: 'number', req: true, v: set.ALOKASI_PEMBANGUNAN !== '0' ? set.ALOKASI_PEMBANGUNAN : '' },
      { n: 'alokasi', l: 'Ini alokasi rutin periode sesuai pengaturan', t: 'check', full: true }, { n: 'Uraian', l: 'Uraian', t: 'textarea', full: true }])}</form>
    <p class="small muted mt-1">Pengaturan alokasi: Pembangunan ${rp(set.ALOKASI_PEMBANGUNAN)} · Sosial ${rp(set.ALOKASI_SOSIAL)} per periode.</p>`, kaki: `<button class="btn btn-primary" id="st-ok">${ikon('send')} Usulkan</button>` });
  const f = $('#st-f', m.el);
  $('[name=Tujuan]', f).onchange = e => { const v = e.target.value === 'pembangunan' ? set.ALOKASI_PEMBANGUNAN : e.target.value === 'sosial' ? set.ALOKASI_SOSIAL : ''; $('[name=Nominal]', f).value = v && v !== '0' ? v : ''; };
  $('#st-ok', m.el).onclick = () => { if (!validasiForm(f)) return; sibuk($('#st-ok', m.el), async () => { try { const d = await bacaForm(f); d.Nominal = Number(d.Nominal); d.periode = periodeIni(); const r = await api('usulSerahTerima', d); m.tutup(); toast(r.pesan); router(); } catch (e) { gagal(e); } }); };
}
async function batalTrx(id) {
  const a = await mintaTeks('Batalkan Transaksi', 'Alasan koreksi (tercatat di log aktivitas)', { ya: 'Batalkan', bahaya: true });
  if (a) try { const r = await api('batalkanTransaksi', { id, alasan: a }); toast(r.pesan); router(); } catch (e) { gagal(e); }
}

// ============================================================
// JIMPITAN
// ============================================================
daftarHalaman('jimpitan', {
  judul: 'Kas Jimpitan', ikon: 'coins', menu: 'Jimpitan Mingguan',
  render: async el => {
    const [rows, set] = await Promise.all([api('listJimpitan'), api('getPengaturan')]);
    const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Senin minggu ini
    const senin = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    el.innerHTML = kepala('Jimpitan Mingguan', 'Catat total pendapatan jimpitan satu RT per minggu (bukan per rumah).') + `
    <div class="split"><div class="card flush"><div class="card-h"><h3>${ikon('history')} Riwayat</h3><span class="mono">${rp(rows.filter(r => r.status !== 'dibatalkan').reduce((s, r) => s + r.total, 0))}</span></div>
      <div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Minggu</th><th class="right">Total</th><th>Keterangan</th><th>Status</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td data-l="Minggu">${esc(tgl(r.mulai, true))} – ${esc(tgl(r.selesai, true))}</td><td data-l="Total" class="money">${rp(r.total)}</td><td data-l="Keterangan">${esc(r.ket || '-')}</td><td data-l="Status">${badge(r.status)}</td></tr>`).join('') || `<tr><td colspan="4">${kosong('Belum ada catatan jimpitan.', 'coins')}</td></tr>`}</tbody></table></div></div>
      <div class="card" style="align-self:start"><div class="card-h"><h3>${ikon('plus')} Catat minggu ini</h3></div><form id="jm-f" class="stack">
        ${field({ n: 'Minggu_Mulai', l: 'Awal minggu', t: 'date', v: senin, req: true })}
        ${field({ n: 'Total', l: 'Total pendapatan RT (Rp)', t: 'number', v: set.nilai.JIMPITAN_MINGGUAN !== '0' ? set.nilai.JIMPITAN_MINGGUAN : '', req: true, hint: 'Default dari pengaturan: ' + rp(set.nilai.JIMPITAN_MINGGUAN) })}
        ${field({ n: 'Keterangan', l: 'Keterangan', t: 'textarea' })}
        <button class="btn btn-primary" type="submit">${ikon('check')} Simpan</button></form></div></div>`;
    $('#jm-f').onsubmit = async e => { e.preventDefault(); if (!validasiForm(e.target)) return; const d2 = await bacaForm(e.target); await sibuk($('button', e.target), async () => { try { const r = await api('catatJimpitan', d2); toast(r.pesan); router(); } catch (ex) { gagal(ex); } }); };
  }
});

// ============================================================
// BANTUAN SOSIAL
// ============================================================
daftarHalaman('bansos', {
  judul: 'Bantuan Sosial', ikon: 'heart', menu: 'Penyaluran Bantuan',
  render: async el => {
    const [rows, rumah] = await Promise.all([api('listBansos'), daftarRumah()]);
    el.innerHTML = kepala('Penyaluran Bantuan Sosial', 'Setiap penyaluran dicatat terpisah dengan data penerima dan bukti. Data ini hanya terlihat oleh Bendahara Kas Sosial dan Ketua RT.', `<button class="btn btn-primary" id="bs-baru">${ikon('plus')} Catat penyaluran</button>`) + `
    <div class="alert info mb-2">${ikon('lock')}<div>Data bantuan sosial bersifat terbatas. Jangan bagikan ke grup warga.</div></div>
    <div class="card flush"><div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Tanggal</th><th>Penerima</th><th>Jenis</th><th class="right">Nominal</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map(b => `<tr><td data-l="Tanggal">${esc(tgl(b.tanggal, true))}</td><td data-l="Penerima"><b>${esc(b.penerima)}</b><div class="sub">${esc(b.rumahLabel)}</div></td><td data-l="Jenis">${esc(b.jenis)}<div class="sub">${esc(b.tujuan || '')}</div></td><td data-l="Nominal" class="money">${rp(b.nominal)}</td><td data-l="Status">${badge(b.status)}</td><td data-l="">${b.buktiId ? `<button class="btn btn-ghost btn-sm" onclick="bukaBerkas('${b.buktiId}')">${ikon('eye', 'sm')}</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${kosong('Belum ada penyaluran.', 'heart')}</td></tr>`}</tbody></table></div></div>`;
    $('#bs-baru').onclick = () => {
      const m = modal({ judul: 'Catat Penyaluran Bantuan', ikonJudul: 'heart', isi: `<form id="bs-f">${formHTML([
        { n: 'Tanggal', l: 'Tanggal', t: 'date', v: hariIni(), req: true }, { n: 'ID_Rumah', l: 'Rumah penerima', t: 'select', o: opsiRumah(rumah), req: true },
        { n: 'Nama_Penerima', l: 'Nama penerima', req: true }, { n: 'Nominal', l: 'Nominal (Rp)', t: 'number', req: true },
        { n: 'Jenis_Bantuan', l: 'Jenis bantuan', t: 'select', o: ['Santunan sakit', 'Santunan duka', 'Bantuan sembako', 'Bantuan pendidikan', 'Lainnya'] }, { n: 'Tujuan', l: 'Tujuan / keterangan' },
        { n: 'file', l: 'Bukti penyaluran', t: 'file', full: true }
      ])}</form>`, kaki: `<button class="btn btn-primary" id="bs-ok">${ikon('check')} Simpan</button>` });
      const f = $('#bs-f', m.el);
      $('[name=ID_Rumah]', f).onchange = e => { const r = rumah.find(x => x.id === e.target.value); if (r && !$('[name=Nama_Penerima]', f).value) $('[name=Nama_Penerima]', f).value = r.kepala || ''; };
      $('#bs-ok', m.el).onclick = () => { if (!validasiForm(f)) return; sibuk($('#bs-ok', m.el), async () => { try { const d = await bacaForm(f); d.Nominal = Number(d.Nominal); const r = await api('catatBansos', d); m.tutup(); toast(r.pesan); router(); } catch (e) { gagal(e); } }); };
    };
  }
});

// ============================================================
// LAPORAN 4 KAS
// ============================================================
daftarHalaman('laporan', {
  judul: 'Laporan Kas', ikon: 'chart', menu: 'Laporan 4 Kas', pendek: 'Laporan',
  render: async el => {
    const u = Sesi.user, bend = isBend();
    let kas = bend ? u.kas : 'umum';
    const p = periodeIni();
    const preset = {
      bulan: [p + '-01', hariIni()],
      triwulan: (() => { const [y, m] = p.split('-').map(Number); const q = Math.floor((m - 1) / 3) * 3 + 1; return [y + '-' + String(q).padStart(2, '0') + '-01', hariIni()]; })(),
      tahun: [p.substr(0, 4) + '-01-01', hariIni()],
      lalu: (() => { const l = tambahBulan(p, -1); const [y, m] = l.split('-').map(Number); return [l + '-01', l + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0')]; })()
    };
    let [dari, sampai] = preset.bulan;
    const muat = async () => {
      $('#lp-isi').innerHTML = loader();
      try {
        const L = await api('laporanKas', { kas, dari, sampai });
        window._lap = L;
        $('#lp-isi').innerHTML = `<div class="grid g-4">${kpiCard('calendar', 'Saldo awal', `<span class="mono" style="font-size:22px">${rp(L.saldoAwal)}</span>`, 'per ' + tgl(L.dari, true))}${kpiCard('chart', 'Total pemasukan', `<span class="mono" style="font-size:22px;color:var(--green-deep)">${rp(L.pemasukan)}</span>`, '', 'g')}${kpiCard('wallet', 'Total pengeluaran', `<span class="mono" style="font-size:22px;color:var(--danger)">${rp(L.pengeluaran)}</span>`, '', 'r')}${kpiCard('bank', 'Saldo akhir', `<span class="mono" style="font-size:22px">${rp(L.saldoAkhir)}</span>`, 'per ' + tgl(L.sampai, true), '', 'dark')}</div>
        <div class="card flush mt-3"><div class="card-h"><div><h3>Buku ${esc(L.kasLabel)}: rincian transaksi</h3><div class="sub">${esc(tgl(L.dari))} – ${esc(tgl(L.sampai))} · hanya transaksi terkonfirmasi</div></div></div>
          <div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Tanggal</th><th>Uraian</th><th class="right">Pemasukan</th><th class="right">Pengeluaran</th><th class="right">Saldo</th></tr></thead><tbody>
          <tr><td data-l="Tanggal">${esc(tgl(L.dari, true))}</td><td data-l="Uraian"><i>Saldo awal</i></td><td data-l="Pemasukan" class="money">-</td><td data-l="Pengeluaran" class="money">-</td><td data-l="Saldo" class="money">${rp(L.saldoAwal)}</td></tr>
          ${L.transaksi.map(t => `<tr><td data-l="Tanggal" class="nowrap">${esc(tgl(t.tanggal, true))}<div class="sub mono">${esc(t.id)}</div></td><td data-l="Uraian">${esc(t.uraian)}<div class="sub">${esc(t.kategori)} · ${esc(t.oleh)}</div></td><td data-l="Pemasukan" class="money plus">${t.masuk ? '+' + rp(t.masuk) : '-'}</td><td data-l="Pengeluaran" class="money minus">${t.keluar ? '−' + rp(t.keluar) : '-'}</td><td data-l="Saldo" class="money">${rp(t.saldo)}</td></tr>`).join('')}
          <tr style="background:#F8FAFC"><td colspan="2" data-l=""><b>Total</b></td><td data-l="Pemasukan" class="money"><b>${rp(L.pemasukan)}</b></td><td data-l="Pengeluaran" class="money"><b>${rp(L.pengeluaran)}</b></td><td data-l="Saldo akhir" class="money"><b>${rp(L.saldoAkhir)}</b></td></tr></tbody></table></div></div>
        <div id="lp-tambah"></div>
        <div class="card mt-3"><div class="card-h"><h3>${ikon('shield')} Lembar pengesahan</h3></div><div class="grid g-2"><div class="center"><div class="small muted">Petugas pencatat (${esc(L.jabatanPetugas)})</div><div style="height:56px"></div><b style="text-decoration:underline">${esc(L.petugas || '(belum diatur)')}</b></div><div class="center"><div class="small muted">Mengesahkan, Ketua RT</div><div style="height:56px"></div><b style="text-decoration:underline">${esc(L.ketua || '(belum diatur)')}</b></div></div><p class="small muted center mt-2 mb-0">Tanda tangan dibubuhkan manual pada dokumen cetak.</p></div>`;
        muatTambahanLaporan(kas, dari, sampai);
      } catch (e) { $('#lp-isi').innerHTML = errorBox(e); }
    };
    el.innerHTML = kepala('Laporan Keuangan', bend ? 'Laporan ' + esc(LABEL_KAS[u.kas]) + ' siap cetak dan unduh.' : 'Laporan empat kas lingkungan.' + (u.peran === 'sekretaris' ? ' (baca saja)' : ''),
      `<button class="btn btn-outline" id="lp-pdf">${ikon('printer')} Unduh PDF</button><button class="btn btn-accent" id="lp-xls">${ikon('download')} Unduh Excel</button>`) + `
    ${!bend ? `<div class="tabs mb-2">${Object.keys(LABEL_KAS).map(k => `<button class="tab ${k === kas ? 'on' : ''}" data-k="${k}">${LABEL_KAS[k]}</button>`).join('')}</div>` : ''}
    <div class="card mb-2"><div class="row"><div class="tabs">${[['bulan', 'Bulan ini'], ['lalu', 'Bulan lalu'], ['triwulan', 'Triwulan ini'], ['tahun', 'Tahun ini']].map(([k, l]) => `<button class="tab ${k === 'bulan' ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}</div>
      <div class="row grow rentang"><input type="date" class="input" id="lp-dari" value="${dari}" aria-label="Dari tanggal"><span>s.d.</span><input type="date" class="input" id="lp-sampai" value="${sampai}" aria-label="Sampai tanggal"><button class="btn btn-primary" id="lp-go">${ikon('search')} Terapkan</button></div></div>
      <div class="row mt-1 ${kas === 'sosial' ? '' : 'hidden'}" id="lp-sos-w"><label for="lp-sos" class="small muted">Periode Kas Sosial (Juli–Juni)</label><select id="lp-sos" class="input" style="width:auto;min-height:40px"><option value="">Pilih periode…</option>${opsiPeriodeSosial().map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div></div>
    <div id="lp-isi"></div>`;
    $$('[data-k]', el).forEach(b => b.onclick = () => { kas = b.dataset.k; $$('[data-k]', el).forEach(x => x.classList.toggle('on', x === b)); $('#lp-sos-w').classList.toggle('hidden', kas !== 'sosial'); muat(); });
    $('#lp-sos').onchange = e => { if (!e.target.value) return; [dari, sampai] = e.target.value.split('|'); $('#lp-dari').value = dari; $('#lp-sampai').value = sampai; $$('[data-p]', el).forEach(x => x.classList.remove('on')); muat(); };
    $$('[data-p]', el).forEach(b => b.onclick = () => { [dari, sampai] = preset[b.dataset.p]; $('#lp-dari').value = dari; $('#lp-sampai').value = sampai; $$('[data-p]', el).forEach(x => x.classList.toggle('on', x === b)); muat(); });
    $('#lp-go').onclick = () => { dari = $('#lp-dari').value; sampai = $('#lp-sampai').value; $$('[data-p]', el).forEach(x => x.classList.remove('on')); muat(); };
    $('#lp-pdf').onclick = () => sibuk($('#lp-pdf'), async () => { try { const f = await api('laporanKasPdf', { kas, dari, sampai }); unduhBlob(b64Blob(f.base64, f.mime), f.nama); } catch (e) { gagal(e); } });
    $('#lp-xls').onclick = () => {
      const L = window._lap; if (!L) return;
      eksporExcel(L.transaksi.map(t => ({ Tanggal: t.tanggal, 'No. Ref': t.id, Uraian: t.uraian, Kategori: t.kategori, Pemasukan: t.masuk, Pengeluaran: t.keluar, Saldo: t.saldo, Pencatat: t.oleh })), `Laporan_${L.kasLabel.replace(/ /g, '_')}_${L.dari}_${L.sampai}.xlsx`, L.kasLabel,
        [[L.namaRTPanjang || L.namaRT], [L.alamatRT], ['LAPORAN ' + L.kasLabel.toUpperCase()], ['Periode', L.dari + ' s.d. ' + L.sampai, 'Dicetak', L.dicetak], ['Saldo awal', L.saldoAwal, 'Pemasukan', L.pemasukan, 'Pengeluaran', L.pengeluaran, 'Saldo akhir', L.saldoAkhir], ['Petugas pencatat', L.petugas, 'Ketua RT', L.ketua], []]);
    };
    muat();
  }
});

// ============================================================
// v1.5 — TAMBAHAN LAPORAN: periode Kas Sosial, rekap penjengukan, rekap iuran pembangunan per rumah
// ============================================================
function opsiPeriodeSosial() {
  const kini = periodeSosial(hariIni());
  const a0 = Number(kini[0].substr(0, 4));
  const out = [];
  for (let a = a0 + 1; a >= Math.max(2024, a0 - 3); a--) out.push([a + '-07-01|' + (a + 1) + '-06-30', 'Juli ' + a + ' – Juni ' + (a + 1) + (a === a0 ? ' (berjalan)' : '')]);
  return out;
}
async function muatTambahanLaporan(kas, dari, sampai) {
  const box = $('#lp-tambah'); if (!box) return;
  const p = Sesi.user.peran;
  if (kas === 'sosial' && (p === 'bend_sosial' || p === 'ketua')) return rekapSosialLaporan(box, dari, sampai);
  if (kas === 'pembangunan' && (p === 'bend_pembangunan' || p === 'ketua' || p === 'sekretaris')) return rekapIuranLaporan(box, kas);
  box.innerHTML = '';
}
async function rekapSosialLaporan(box, dari, sampai) {
  let rumah = '', blokSel = '';
  const daftar = await daftarRumah().catch(() => []);
  const blok = [...new Set(daftar.map(r => r.blok))];
  const muat = async () => {
    $('#rs-isi', box).innerHTML = loader();
    try {
      const d = await api('listRekapSosial', { dari, sampai, rumah, blok: blokSel });
      window._rs = d;
      $('#rs-isi', box).innerHTML = (rumah ? '' : `<div class="small muted" style="padding:0 20px 10px">${d.perRumah.length} rumah · ${d.data.length} penyaluran · total ${rp(d.total)}${d.perRumah.some(x => x.jenguk > d.batas) ? ` · <span class="badge danger">${d.perRumah.filter(x => x.jenguk > d.batas).length} rumah melebihi ${d.batas}x</span>` : ''}</div>`)
        + (d.data.length ? `<div class="table-wrap"><table class="tbl responsive"><thead><tr><th>#</th><th>Tanggal</th><th>Rumah</th><th>Penerima & keperluan</th><th class="right">Nominal</th><th>Penjengukan</th></tr></thead><tbody>
        ${d.data.map((x, i) => `<tr><td data-l="#">${i + 1}</td><td data-l="Tanggal" class="nowrap">${esc(tgl(x.tanggal, true))}</td><td data-l="Rumah"><b>${esc(x.rumahLabel)}</b><div class="sub">${esc(x.kepala)}</div></td><td data-l="Penerima">${esc(x.penerima)}<div class="sub">${esc(x.jenis)}${x.keterangan ? ' · ' + esc(x.keterangan) : ''}</div></td><td data-l="Nominal" class="money">${rp(x.nominal)}</td><td data-l="Penjengukan">${x.ke ? `<span class="badge ${x.lewatBatas ? 'danger' : 'info'}">ke-${x.ke} ${x.lewatBatas ? '(lewat batas)' : ''}</span><div class="sub">${esc(x.periode)}</div>` : '—'}</td></tr>`).join('')}</tbody></table></div>`
          : kosong('Belum ada penyaluran pada rentang ini.', 'heart'));
    } catch (e) { $('#rs-isi', box).innerHTML = errorBox(e); }
  };
  box.innerHTML = `<div class="card flush mt-3"><div class="card-h"><div><h3>${ikon('heart')} Rekap penjengukan & santunan</h3><div class="sub">${esc(tgl(dari))} – ${esc(tgl(sampai))} · urut tanggal · maksimal 2x per rumah per periode Juli–Juni</div></div>
    <div class="row"><select class="input" id="rs-blok" style="width:auto;min-height:40px"><option value="">Semua rumah</option>${blok.map(b => `<option value="${esc(b)}">Blok ${esc(b)}</option>`).join('')}</select>
    <select class="input hidden" id="rs-no" style="width:auto;min-height:40px"></select><button class="btn btn-outline btn-sm" id="rs-xls">${ikon('download', 'sm')} Excel</button></div></div><div id="rs-isi"></div></div>`;
  $('#rs-blok', box).onchange = e => {
    blokSel = e.target.value; const no = $('#rs-no', box);
    no.classList.toggle('hidden', !blokSel);
    no.innerHTML = '<option value="">Semua nomor</option>' + daftar.filter(r => r.blok === blokSel).map(r => `<option value="${esc(r.id)}">No. ${esc(r.no)}${r.kepala ? ' — ' + esc(r.kepala) : ''}</option>`).join('');
    rumah = ''; muat();
  };
  $('#rs-no', box).onchange = e => { rumah = e.target.value; muat(); };
  $('#rs-xls', box).onclick = () => { const d = window._rs; if (!d) return; eksporExcel(d.data.map((x, i) => ({ No: i + 1, Tanggal: x.tanggal, Rumah: x.rumahLabel, 'Kepala Keluarga': x.kepala, Penerima: x.penerima, Keperluan: x.jenis, Keterangan: x.keterangan, Nominal: x.nominal, 'Penjengukan ke': x.ke || '', Periode: x.periode })), 'Rekap_Kas_Sosial_' + dari + '_' + sampai + '.xlsx', 'Rekap'); };
  muat();
}
async function rekapIuranLaporan(box, kas) {
  let iuran = '', fSt = '';
  const muat = async () => {
    $('#ri-isi', box).innerHTML = loader();
    try {
      const d = await api('listRekapIuran', { kas, iuran });
      window._ri = d;
      if ($('#ri-iur', box).options.length <= 1) $('#ri-iur', box).innerHTML = `<option value="">Semua tagihan ${esc(d.kasLabel)}</option>` + d.iuran.map(i => `<option value="${esc(i.id)}" ${i.id === iuran ? 'selected' : ''}>${esc(i.nama)}${i.status !== 'Aktif' ? ' (' + esc(i.status) + ')' : ''}</option>`).join('');
      const rows = d.data.filter(r => !fSt || (fSt === 'sudah' ? r.status !== 'Belum bayar' : r.status === fSt));
      const g = d.ringkasan;
      $('#ri-isi', box).innerHTML = `<div class="grid g-4" style="padding:0 20px 12px">${kpiCard('home', 'Rumah ditagih', g.rumah, '')}${kpiCard('check', 'Lunas', g.lunas, '', 'g')}${kpiCard('clock', 'Cicil', g.cicil, '', 'y')}${kpiCard('alert', 'Belum bayar', g.belum, '', 'r')}</div>
        <div class="small muted" style="padding:0 20px 10px">Terkumpul <b class="mono">${rp(g.terkumpul)}</b> dari target ${rp(g.target)} · ditampilkan ${rows.length} rumah</div>
        ${rows.length ? `<div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Rumah</th><th class="right">Nominal</th><th class="right">Terbayar</th><th class="right">Sisa</th><th>Bayar</th><th>Status</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td data-l="Rumah"><b>${esc(r.label)}</b><div class="sub">${esc(r.kepala || '-')}</div></td><td data-l="Nominal" class="money">${rp(r.nominal)}</td><td data-l="Terbayar" class="money">${rp(r.terbayar)}</td><td data-l="Sisa" class="money">${rp(r.sisa)}</td>
          <td data-l="Bayar"><b>${r.kaliBayar}x</b>${r.terakhir ? `<div class="sub">terakhir ${esc(tgl(r.terakhir, true))}</div>` : ''}${r.riwayat.length ? `<details class="small"><summary style="cursor:pointer">rincian</summary>${r.riwayat.map(b => `<div>${esc(tgl(b.tanggal, true))} · ${rp(b.nominal)}${b.sumber === 'saldo_muka' ? ' (saldo di muka)' : ''}</div>`).join('')}</details>` : ''}</td>
          <td data-l="Status">${badge(r.status)}${r.beku ? ' <span class="badge">Dihentikan</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : kosong('Tidak ada rumah dengan status ini.', 'home')}`;
    } catch (e) { $('#ri-isi', box).innerHTML = errorBox(e); }
  };
  box.innerHTML = `<div class="card flush mt-3"><div class="card-h"><div><h3>${ikon('hammer')} Rekap pembayaran iuran per rumah</h3><div class="sub">Rumah yang sudah bayar, berapa kali, dan yang belum bayar</div></div>
    <div class="row"><select class="input" id="ri-iur" style="width:auto;min-height:40px"><option value="">Memuat…</option></select>
    <div class="seg" id="ri-st">${[['', 'Semua'], ['sudah', 'Sudah bayar'], ['Lunas', 'Lunas'], ['Cicil', 'Cicil'], ['Belum bayar', 'Belum bayar']].map(([k, l]) => `<button type="button" data-st="${k}" class="${k === fSt ? 'on' : ''}">${l}</button>`).join('')}</div>
    <button class="btn btn-outline btn-sm" id="ri-xls">${ikon('download', 'sm')} Excel</button></div></div><div id="ri-isi"></div></div>`;
  $('#ri-iur', box).onchange = e => { iuran = e.target.value; muat(); };
  $$('[data-st]', box).forEach(b => b.onclick = () => { fSt = b.dataset.st; $$('[data-st]', box).forEach(x => x.classList.toggle('on', x === b)); muat(); });
  $('#ri-xls', box).onclick = () => { const d = window._ri; if (!d) return; eksporExcel(d.data.filter(r => !fSt || (fSt === 'sudah' ? r.status !== 'Belum bayar' : r.status === fSt)).map(r => ({ Rumah: r.label, 'Kepala Keluarga': r.kepala, Nominal: r.nominal, Terbayar: r.terbayar, Sisa: r.sisa, 'Kali Bayar': r.kaliBayar, 'Terakhir Bayar': r.terakhir, Status: r.status, Dihentikan: r.beku ? 'Ya' : '' })), 'Rekap_Iuran_' + (iuran || kas) + '_' + hariIni() + '.xlsx', 'Rekap'); };
  muat();
}

// ============================================================
// KERINGANAN IPL (Ketua RT)
// ============================================================
daftarHalaman('keringanan', {
  judul: 'Keringanan IPL', ikon: 'heart', menu: 'Keringanan IPL',
  render: async el => {
    const [rows, rumah] = await Promise.all([api('listKeringanan'), daftarRumah()]);
    window._krg = rows;
    el.innerHTML = kepala('Keringanan IPL', 'Tetapkan nominal IPL khusus per rumah (tetap atau per rentang bulan). Tagihan yang sudah terbit tidak berubah. Iuran khusus tidak terpengaruh.', `<button class="btn btn-primary" id="kr-baru">${ikon('plus')} Tetapkan keringanan</button>`) + `
    <div class="card flush"><div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Rumah</th><th class="right">Nominal IPL</th><th>Berlaku</th><th>Alasan</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((k, i) => `<tr><td data-l="Rumah"><b>${esc(k.rumahLabel)}</b><div class="sub">${esc(k.kepala || '')}</div></td><td data-l="Nominal" class="money">${rp(k.nominal)}</td><td data-l="Berlaku">${esc(periodeLabel(k.mulai))} – ${k.sampai ? esc(periodeLabel(k.sampai)) : 'seterusnya'}</td><td data-l="Alasan">${esc(k.alasan || '-')}</td><td data-l="Status">${badge(k.aktif ? 'Aktif' : 'NONAKTIF', k.aktif ? 'Aktif' : 'Nonaktif')}</td><td data-l=""><button class="btn btn-ghost btn-sm" onclick="formKeringanan(_krg[${i}])">${ikon('edit', 'sm')}</button></td></tr>`).join('') || `<tr><td colspan="6">${kosong('Belum ada keringanan.', 'heart')}</td></tr>`}</tbody></table></div></div>`;
    window._rumahKr = rumah;
    $('#kr-baru').onclick = () => formKeringanan();
  }
});
function formKeringanan(k = {}) {
  const m = modal({ judul: k.id ? 'Ubah Keringanan' : 'Tetapkan Keringanan IPL', ikonJudul: 'heart', isi: `<form id="kr-f">${formHTML([
    { n: 'ID_Rumah', l: 'Rumah', t: 'select', o: opsiRumah(window._rumahKr), v: k.rumah, req: true }, { n: 'Nominal', l: 'Nominal IPL per bulan (Rp)', t: 'number', v: k.nominal, req: true, hint: 'Isi 0 untuk pembebasan penuh.' },
    { n: 'Mulai_Periode', l: 'Mulai bulan', t: 'month', v: k.mulai || periodeIni(), req: true }, { n: 'Sampai_Periode', l: 'Sampai bulan (opsional)', t: 'month', v: k.sampai },
    { n: 'Alasan', l: 'Alasan', t: 'textarea', v: k.alasan, full: true }, { n: 'Aktif', l: 'Aktif', t: 'check', v: k.id ? k.aktif : true }
  ])}</form>`, kaki: `<button class="btn btn-primary" id="kr-ok">${ikon('check')} Simpan</button>` });
  $('#kr-ok', m.el).onclick = () => { const f = $('#kr-f', m.el); if (!validasiForm(f)) return; sibuk($('#kr-ok', m.el), async () => { try { const d = await bacaForm(f); d.Nominal = Number(d.Nominal); if (k.id) d.ID_Keringanan = k.id; await api('simpanKeringanan', d); m.tutup(); toast('Keringanan disimpan.'); router(); } catch (e) { gagal(e); } }); };
}

// ============================================================
// RIWAYAT WHATSAPP (ketua & bendahara: lihat)
// ============================================================
daftarHalaman('riwayat-wa', {
  judul: 'Riwayat WhatsApp', ikon: 'wa', menu: 'Riwayat Notifikasi WA',
  render: async el => {
    let st = '';
    const muat = async () => {
      const r = await api('riwayatNotif', { status: st, batas: 200 });
      el.innerHTML = kepala('Riwayat Notifikasi WhatsApp', '“Terkirim” berarti pesan diterima API Fonnte, bukan berarti sudah dibaca warga.') + `
      <div class="tabs mb-2">${[['', 'Semua'], ['terkirim', 'Terkirim'], ['antre', 'Antre'], ['tertunda', 'Tertunda'], ['gagal', 'Gagal']].map(([k, l]) => `<button class="tab ${k === st ? 'on' : ''}" data-s="${k}">${l}${k ? ` <span class="n">${r.hitung[k] || 0}</span>` : ''}</button>`).join('')}</div>
      <div class="card flush">${tabelWA(r.data)}</div>`;
      $$('[data-s]', el).forEach(b => b.onclick = () => { st = b.dataset.s; el.innerHTML = loader(); muat(); });
    };
    await muat();
  }
});
function tabelWA(rows, aksi) {
  return rows.length ? `<div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Waktu</th><th>Tujuan</th><th>Jenis</th><th>Pesan</th><th>Status</th>${aksi ? '<th></th>' : ''}</tr></thead><tbody>
    ${rows.map(n => `<tr><td data-l="Waktu" class="mono nowrap">${esc(n.diproses || n.dibuat)}</td><td data-l="Tujuan"><b>${esc(n.nama || '-')}</b><div class="sub mono">${esc(n.nomor || '—')} · ${esc(n.rumahLabel)}</div></td><td data-l="Jenis"><span class="badge info">${esc(n.kode)}</span></td>
      <td data-l="Pesan"><div class="small" style="max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(n.pesan)}">${esc(n.pesan)}</div>${n.status !== 'terkirim' && n.respon ? `<div class="sub err">${esc(n.respon)}</div>` : ''}</td><td data-l="Status">${badge(n.status)}</td>${aksi ? `<td data-l="">${aksi(n)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : kosong('Belum ada riwayat pengiriman.', 'wa');
}

// ============================================================
// v1.5 — IURAN KAS PEMBANGUNAN (Bendahara Kas Pembangunan)
// Periode aktif, hentikan sementara kapan saja, aktifkan lagi kapan saja.
// ============================================================
daftarHalaman('iuran-pembangunan', {
  judul: 'Iuran Pembangunan', ikon: 'hammer', menu: 'Iuran Pembangunan',
  render: async el => {
    const [semua, rumah] = await Promise.all([api('listIuranKhusus'), daftarRumah()]);
    const rows = semua.filter(i => i.kas === 'pembangunan');
    window._iurP = rows; window._rmhP = rumah;
    const per = i => i.mulai && i.selesai ? periodeLabel(i.mulai) + ' – ' + periodeLabel(i.selesai) : (i.jatuhTempo ? 's.d. ' + tgl(i.jatuhTempo, true) : '-');
    el.innerHTML = kepala('Iuran Kas Pembangunan', 'Iuran sesuai kesepakatan rapat warga (nominal & periode). Warga boleh bayar tunai sekaligus atau dicicil tiap bulan, bisa digabung dengan pembayaran IPL lewat Bendahara Kas Umum. Iuran bisa <b>dihentikan sementara</b> dan <b>diaktifkan lagi</b> kapan saja.',
      `<button class="btn btn-primary" onclick="formIuranPembangunan()">${ikon('plus')} Iuran baru</button>`) + `
      ${rows.length ? rows.map((i, n) => `<div class="card mb-2"><div class="card-h"><div><h3>${ikon('hammer')} ${esc(i.nama)}</h3><div class="sub">${esc(per(i))} · ${rp(i.nominal)} per rumah · ${i.sasaran === 'SEMUA' ? 'semua rumah aktif' : i.sasaran.split(',').length + ' rumah'}</div></div>${badge(i.status)}</div>
        <div class="grid g-4">${kpiCard('receipt', 'Tagihan terbit', i.terbit, i.terbit ? '' : 'belum diterbitkan')}${kpiCard('check', 'Lunas', i.lunas || 0, '', 'g')}${kpiCard('alert', 'Belum bayar', i.belumBayar || 0, '', 'r')}${kpiCard('coins', 'Terkumpul', `<span class="mono" style="font-size:18px">${rp(i.terkumpul)}</span>`, 'dari ' + rp(i.target))}</div>
        <div class="bar g mt-2"><span style="width:${i.target ? Math.min(100, i.terkumpul / i.target * 100) : 0}%"></span></div>
        ${i.status === 'Dihentikan' ? `<div class="alert warn mt-2">${ikon('clock')}<div><b>Sedang dihentikan sementara.</b> Sisa tagihan warga dibekukan: tidak ditagih, tidak dihitung tunggakan, dan tidak bisa dibayar sampai diaktifkan lagi. Pembayaran yang sudah masuk tetap aman.</div></div>` : ''}
        ${(i.riwayatStatus || []).length ? `<details class="small mt-2"><summary style="cursor:pointer">Riwayat stop / aktif (${i.riwayatStatus.length})</summary>${i.riwayatStatus.map(r => `<div class="mt-1">${esc(tglJam(r.t))} · ${r.aksi === 'stop' ? 'Dihentikan' : 'Diaktifkan'} oleh ${esc(r.nama || r.oleh)}${r.alasan ? ' — ' + esc(r.alasan) : ''}</div>`).join('')}</details>` : ''}
        <div class="row mt-2">
          ${i.status === 'Aktif' ? `<button class="btn btn-primary btn-sm" onclick="pratinjauTerbit({jenis:'khusus',ID_Iuran:'${i.id}'})">${ikon('receipt', 'sm')} ${i.terbit ? 'Terbitkan untuk rumah baru' : 'Terbitkan tagihan'}</button>
            <button class="btn btn-danger btn-sm" onclick="statusIuran('${i.id}','stop')">${ikon('clock', 'sm')} Hentikan sementara</button>`
            : i.status === 'Dihentikan' ? `<button class="btn btn-accent btn-sm" onclick="statusIuran('${i.id}','aktif')">${ikon('refresh', 'sm')} Aktifkan lagi</button>` : `<button class="btn btn-outline btn-sm" onclick="statusIuran('${i.id}','aktif')">${ikon('refresh', 'sm')} Aktifkan</button>`}
          <button class="btn btn-outline btn-sm" onclick="formIuranPembangunan(_iurP[${n}])">${ikon('edit', 'sm')} Ubah</button>
          <a class="btn btn-ghost btn-sm" href="#/panel/laporan">${ikon('chart', 'sm')} Rekap per rumah</a></div></div>`).join('')
        : `<div class="card">${kosong('Belum ada iuran Kas Pembangunan. Buat iuran sesuai hasil rapat warga.', 'hammer')}</div>`}`;
  }
});
function formIuranPembangunan(i = {}) {
  const sas = i.sasaran && i.sasaran !== 'SEMUA' ? i.sasaran.split(',') : [];
  const m = modal({ judul: i.id ? 'Ubah Iuran Pembangunan' : 'Iuran Pembangunan Baru', ikonJudul: 'hammer', besar: true, isi: `<form id="ip-f">${formHTML([
    { n: 'Nama', l: 'Nama iuran', v: i.nama, req: true, full: true, ph: 'Contoh: Iuran Pembangunan Okt 2026 – Nov 2027' },
    { n: 'Nominal', l: 'Nominal per rumah (Rp)', t: 'number', v: i.nominal, req: true, attr: i.terbit ? 'readonly' : '', hint: i.terbit ? 'Tidak bisa diubah karena tagihan sudah terbit.' : 'Total yang disepakati, boleh dicicil warga.' },
    { n: 'Mulai_Periode', l: 'Mulai periode', t: 'month', v: i.mulai || periodeIni(), req: true },
    { n: 'Selesai_Periode', l: 'Selesai periode', t: 'month', v: i.selesai || (i.jatuhTempo ? String(i.jatuhTempo).substr(0, 7) : ''), req: true, hint: 'Jatuh tempo = akhir bulan ini.' }
  ])}
    <div class="field mt-2"><label>Sasaran</label><div class="seg"><button type="button" data-s="SEMUA" class="${!sas.length ? 'on' : ''}">Semua rumah aktif</button><button type="button" data-s="PILIH" class="${sas.length ? 'on' : ''}">Rumah tertentu</button></div>
    <div id="ip-pilih" class="${sas.length ? '' : 'hidden'} mt-1" style="max-height:220px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:8px">${(window._rmhP || []).map(r => `<label class="check" style="padding:4px"><input type="checkbox" class="ip-r" value="${esc(r.id)}" ${sas.includes(r.id) ? 'checked' : ''}> Blok ${esc(r.blok)} No. ${esc(r.no)} ${r.kepala ? '— ' + esc(r.kepala) : ''}</label>`).join('')}</div></div></form>`,
    kaki: `<button class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" id="ip-ok">${ikon('check')} Simpan</button>` });
  let mode = sas.length ? 'PILIH' : 'SEMUA';
  $('[data-x]', m.el).onclick = m.tutup;
  $$('[data-s]', m.el).forEach(b => b.onclick = () => { mode = b.dataset.s; $$('[data-s]', m.el).forEach(x => x.classList.toggle('on', x === b)); $('#ip-pilih', m.el).classList.toggle('hidden', mode === 'SEMUA'); });
  $('#ip-ok', m.el).onclick = () => { const f = $('#ip-f', m.el); if (!validasiForm(f)) return; sibuk($('#ip-ok', m.el), async () => {
    try {
      const d = await bacaForm(f); if (i.id) d.ID_Iuran = i.id; d.Nominal = Number(d.Nominal);
      d.Sasaran = mode === 'SEMUA' ? 'SEMUA' : $$('.ip-r:checked', m.el).map(c => c.value);
      if (mode === 'PILIH' && !d.Sasaran.length) throw new Error('Pilih minimal satu rumah.');
      const r = await api('simpanIuranPembangunan', d); m.tutup(); toast(r.pesan); router();
    } catch (e) { gagal(e); }
  }); };
}
async function statusIuran(id, aksi) {
  const i = (window._iurP || []).find(x => x.id === id) || {};
  const al = await mintaTeks(aksi === 'stop' ? 'Hentikan Sementara' : 'Aktifkan Lagi',
    aksi === 'stop' ? 'Alasan menghentikan "' + (i.nama || '') + '" (mis. hasil rapat warga)' : 'Catatan mengaktifkan lagi "' + (i.nama || '') + '"',
    { ya: aksi === 'stop' ? 'Hentikan' : 'Aktifkan', bahaya: aksi === 'stop', wajib: aksi === 'stop' });
  if (al === null) return;
  try { const r = await api('ubahStatusIuran', { id, aksi, alasan: al }); toast(r.pesan, 'ok', 6000); router(); } catch (e) { gagal(e); }
}

// ============================================================
// v1.5 — LOG REVISI KEUANGAN (Ketua RT & Sekretaris, baca saja)
// ============================================================
const LABEL_AKSI_KEU = {
  REVISI_TRANSAKSI: 'Revisi transaksi kas', KOREKSI_PEMBAYARAN: 'Koreksi pembayaran warga', BATAL_PEMBAYARAN: 'Pembatalan pembayaran',
  KOREKSI_TRANSAKSI: 'Pembatalan transaksi kas', BATALKAN_TAGIHAN: 'Pembatalan tagihan', ISI_SALDO_AWAL: 'Isi saldo awal', UBAH_SALDO_AWAL: 'Ubah saldo awal',
  STOP_IURAN: 'Iuran dihentikan sementara', AKTIFKAN_IURAN: 'Iuran diaktifkan lagi', SANTUNAN_LEWAT_BATAS: 'Santunan melebihi batas 2x', TOLAK_SERAH_TERIMA: 'Serah terima ditolak'
};
daftarHalaman('log-keuangan', {
  judul: 'Log Revisi Keuangan', ikon: 'history', menu: 'Log Revisi Keuangan',
  render: async el => {
    const f = { dari: '', sampai: '', aksi: '' };
    el.innerHTML = kepala('Log Revisi Keuangan', 'Jejak setiap koreksi, revisi, dan pembatalan yang dilakukan bendahara setelah data tercatat. Hanya baca; log tidak dapat diubah atau dihapus.', `<button class="btn btn-outline" id="lk-xls">${ikon('download')} Unduh Excel</button>`) + `
    <div class="card mb-2"><div class="row"><select class="input" id="lk-a" style="width:auto"><option value="">Semua jenis</option>${Object.keys(LABEL_AKSI_KEU).map(k => `<option value="${k}">${LABEL_AKSI_KEU[k]}</option>`).join('')}</select>
      <input type="date" class="input" id="lk-d" style="width:auto" aria-label="Dari"><input type="date" class="input" id="lk-s" style="width:auto" aria-label="Sampai"><button class="btn btn-primary" id="lk-go">${ikon('search')} Tampilkan</button></div></div>
    <div class="card flush" id="lk-tbl"></div>`;
    const fmt = s => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch (e) { return s || '—'; } };
    const alasan = l => { try { const b = JSON.parse(l.baru || '{}'); return b.alasan || ''; } catch (e) { return ''; } };
    const muat = async () => {
      $('#lk-tbl').innerHTML = loader();
      try {
        const r = await api('listLogKeuangan', f, { segar: true });
        window._lk = r.data;
        $('#lk-tbl').innerHTML = r.data.length ? `<div class="table-wrap"><table class="tbl responsive"><thead><tr><th>Waktu</th><th>Pelaku</th><th>Perubahan</th><th>Alasan</th><th></th></tr></thead><tbody>
          ${r.data.map(l => `<tr><td data-l="Waktu" class="mono nowrap">${esc(l.waktu)}</td><td data-l="Pelaku"><b>${esc(l.nama)}</b><div class="sub">${esc(l.peranLabel)}</div></td><td data-l="Perubahan"><span class="badge ${/BATAL|TOLAK|LEWAT/.test(l.aksi) ? 'danger' : 'info'}">${esc(LABEL_AKSI_KEU[l.aksi] || l.aksi)}</span><div class="sub mono">${esc(l.idData)}</div></td><td data-l="Alasan">${esc(alasan(l) || '—')}</td>
            <td data-l=""><button class="btn btn-ghost btn-sm" onclick="this.closest('tr').nextElementSibling.classList.toggle('hidden')">Lama / baru</button></td></tr>
            <tr class="hidden"><td colspan="5"><div class="diff"><pre class="old">${esc(fmt(l.lama))}</pre><pre class="new">${esc(fmt(l.baru))}</pre></div></td></tr>`).join('')}</tbody></table></div>` : kosong('Belum ada revisi keuangan.', 'history');
      } catch (e) { $('#lk-tbl').innerHTML = errorBox(e); }
    };
    $('#lk-go').onclick = () => { f.aksi = $('#lk-a').value; f.dari = $('#lk-d').value; f.sampai = $('#lk-s').value; muat(); };
    $('#lk-xls').onclick = () => eksporExcel((window._lk || []).map(l => ({ Waktu: l.waktu, Pelaku: l.nama, Peran: l.peranLabel, Perubahan: LABEL_AKSI_KEU[l.aksi] || l.aksi, 'ID Data': l.idData, Alasan: alasan(l), 'Nilai Lama': l.lama, 'Nilai Baru': l.baru })), 'Log_Revisi_Keuangan_' + hariIni() + '.xlsx', 'Log');
    muat();
  }
});
