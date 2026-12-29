/* Simulasi CAT CPNS 2027 — antarmuka. Panggilan server: CAT.run (lihat src/server.js) */
const STORAGE_KEY = 'cat_cpns_2027_v1';
const THEME_KEY = 'cat_cpns_2027_theme';

const STATE = {
  meta: null,
  exam: null,
  currentIdx: 0,
  answers: {},
  skipped: {},
  navFilter: 'ALL',
  regMode: 'STANDAR',
  regProofBase64: '',
  fontSize: 15.5,
  bottomGrid: false,
  logoTapCount: 0,
  logoTapTimer: null,
  endTimeMs: 0,
  timerHandle: null,
  heartbeatHandle: null,
  dirty: false,
  isSubmitting: false
};

const ADMIN = {
  data: null,
  detailData: null,
  countdownSec: 10,
  countdownHandle: null,
  isFetching: false
};

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
// Gambar soal/opsi adalah URL file di Firebase Storage
function isImg(s) { return /^https?:\/\/\S+$/i.test(String(s || '').trim()); }
function imgTag(s, alt) { return '<img src="' + esc(String(s).trim()) + '" alt="' + esc(alt) + '" draggable="false">'; }
function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map(v => (v < 10 ? '0' : '') + v).join(':');
}
function fmtRp(n) { return 'Rp' + (Number(n) || 0).toLocaleString('id-ID'); }
function fmtRpShort(n) {
  const v = Number(n) || 0;
  if (v <= 0) return 'Gratis';
  if (v >= 1000 && v % 1000 === 0) return 'Rp' + (v / 1000).toLocaleString('id-ID') + 'rb';
  return fmtRp(v);
}
function fmtPrice(n) { return (Number(n) || 0) <= 0 ? 'GRATIS' : fmtRp(n); }

/* ==================== TOMBOL LIHAT / SEMBUNYIKAN PASSWORD ==================== */
const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1"/><path d="M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

function setupPasswordToggles() {
  document.querySelectorAll('input[type="password"]').forEach(function (inp) {
    if (inp.dataset.pwToggle === '1') return;
    inp.dataset.pwToggle = '1';
    const wrap = document.createElement('div');
    wrap.className = 'pw-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    btn.tabIndex = 0;
    btn.setAttribute('aria-label', 'Tampilkan password');
    btn.title = 'Tampilkan password';
    btn.innerHTML = EYE_OPEN_SVG;
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); }); // fokus tetap di input
    btn.addEventListener('click', function () {
      const show = inp.type === 'password';
      setPasswordVisible(inp, show);
      inp.focus();
      try { const len = inp.value.length; inp.setSelectionRange(len, len); } catch (e) {}
    });
    wrap.appendChild(btn);
  });
}

function setPasswordVisible(inp, show) {
  if (!inp) return;
  inp.type = show ? 'text' : 'password';
  const btn = inp.parentNode && inp.parentNode.querySelector('.pw-eye');
  if (!btn) return;
  btn.innerHTML = show ? EYE_OFF_SVG : EYE_OPEN_SVG;
  btn.classList.toggle('is-on', show);
  btn.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
  btn.title = show ? 'Sembunyikan password' : 'Tampilkan password';
}

// Kembalikan semua password ke mode bintang (dipanggil saat pindah halaman)
function hideAllPasswords() {
  document.querySelectorAll('input[data-pw-toggle="1"]').forEach(function (inp) { setPasswordVisible(inp, false); });
}
function getInitials(name) {
  const p = String(name || 'PS').trim().split(/\s+/).filter(Boolean);
  return p.length === 1 ? p[0].slice(0, 2).toUpperCase() : (p[0][0] + p[1][0]).toUpperCase();
}
function showLoading(m) {
  document.getElementById('loadingText').textContent = m || 'Memproses...';
  document.getElementById('loadingOverlay').classList.remove('hidden');
}
function hideLoading() { document.getElementById('loadingOverlay').classList.add('hidden'); }
function showToast(m) {
  const el = document.getElementById('toastBox');
  el.textContent = m;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 3000);
}

function switchView(id) {
  document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
  const target = document.getElementById(id);
  if (target) target.classList.add('active');

  const hideTop = (id === 'viewExam' || id === 'viewAdmin');
  const hdr = document.getElementById('topAppHeader');
  if (hdr) hdr.classList.toggle('hidden', hideTop);

  // Sembunyikan ticker info saat ujian aktif / panel admin; tampilkan lagi di portal/login sesuai setting admin
  const bar = document.getElementById('announcementBar');
  if (bar) {
    const annEnabled = !STATE.meta || !STATE.meta.announcement || STATE.meta.announcement.enabled !== false;
    bar.classList.toggle('hidden', hideTop || !annEnabled);
  }
  window.scrollTo(0, 0);
}

/* ==================== TEMA, INFO BERJALAN, HURUF & LAYOUT ==================== */
function setTheme(t) {
  const v = ['light', 'dark', 'bw'].includes(t) ? t : 'light';
  document.documentElement.setAttribute('data-theme', v);
  try { localStorage.setItem(THEME_KEY, v); } catch (e) {}
  document.querySelectorAll('.theme-btn').forEach(b => b.classList.toggle('active', b.dataset.setTheme === v));
}

function applyAnnouncement(ann) {
  const bar = document.getElementById('announcementBar');
  const txtEl = document.getElementById('announcementText');
  if (!bar || !txtEl) return;
  const cfg = ann || { enabled: true, text: txtEl.textContent, speedSec: 20 };
  txtEl.textContent = cfg.text || '';
  const sec = Math.max(8, Math.min(45, Number(cfg.speedSec) || 20));
  document.documentElement.style.setProperty('--ticker-speed', sec + 's');
  const inExamOrAdmin = document.getElementById('viewExam').classList.contains('active') ||
                        document.getElementById('viewAdmin').classList.contains('active');
  bar.classList.toggle('hidden', inExamOrAdmin || cfg.enabled === false || !cfg.text);
}

function adjustFont(d) {
  STATE.fontSize = Math.max(13, Math.min(20, STATE.fontSize + d));
  document.documentElement.style.setProperty('--q-font', STATE.fontSize + 'px');
}

function toggleExamLayout() {
  STATE.bottomGrid = !STATE.bottomGrid;
  document.getElementById('examLayoutRoot').classList.toggle('bottom-grid', STATE.bottomGrid);
  document.getElementById('btnLayoutToggle').textContent = STATE.bottomGrid ? 'Panel Kanan' : 'Grid Bawah';
}

/* ==================== NAVIGASI PORTAL & HAK AKSES LOGIN ==================== */
window.addEventListener('DOMContentLoaded', function () {
  let savedTheme = 'light';
  try { savedTheme = localStorage.getItem(THEME_KEY) || 'light'; } catch (e) {}
  setTheme(savedTheme);
  setupPasswordToggles();

  document.getElementById('loginPass').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitLoginAkun(); } });
  document.getElementById('trialPassInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitLoginTrial(); } });
  document.getElementById('inputToken').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitLoginToken(); } });
  document.getElementById('adminPinInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitAdminLogin(); } });

  loadInitialMeta(function () {
    if (new URLSearchParams(location.search).get('page') === 'admin') openAuthPage('viewPageAdminLogin');
  });
});

function handleSecretLogoTap() {
  STATE.logoTapCount++;
  clearTimeout(STATE.logoTapTimer);
  if (STATE.logoTapCount >= 3) {
    STATE.logoTapCount = 0;
    openAuthPage('viewPageAdminLogin');
    return;
  }
  STATE.logoTapTimer = setTimeout(() => { STATE.logoTapCount = 0; }, 900);
}

function openAuthPage(viewId) {
  ['errPageAkun', 'errPageTrial', 'errPageToken', 'errPageDaftar', 'errPageAdmin'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
  hideAllPasswords();
  switchView(viewId);
}

function backToPortal() {
  stopTimers();
  STATE.exam = null;
  switchView('viewPortal');
  loadInitialMeta();
}

function togglePinVis() {
  const el = document.getElementById('adminPinInput');
  setPasswordVisible(el, el.type === 'password');
}

function applyPortalAccess(acc) {
  const a = acc || { showAkun: true, showTrial: true, showToken: true, showDaftar: true, showAdmin: true };
  document.getElementById('menuBtnAkun').classList.toggle('hidden', !a.showAkun);
  document.getElementById('menuBtnTrial').classList.toggle('hidden', !a.showTrial);
  document.getElementById('menuBtnToken').classList.toggle('hidden', !a.showToken);
  document.getElementById('menuBtnDaftar').classList.toggle('hidden', !a.showDaftar);
  document.getElementById('menuBtnAdmin').classList.toggle('hidden', !a.showAdmin);
  document.getElementById('portalEmptyNotice').classList.toggle('hidden', (a.showAkun || a.showTrial || a.showToken || a.showDaftar));
}

function loadInitialMeta(onReady) {
  if (!window.CAT) {
    document.getElementById('bankStatusBar').textContent = 'Konfigurasi Firebase / Supabase belum diisi.';
    return;
  }
  CAT.run
    .withSuccessHandler(function (info) {
      STATE.meta = info;
      const b = info.bankSummary;
      document.getElementById('bankStatusBar').textContent =
        (b.TWK + b.TIU + b.TKP) + ' Soal Siap (TWK ' + b.TWK + ' • TIU ' + b.TIU + ' • TKP ' + b.TKP + ')';
      applyPortalAccess(info.loginAccess);
      if (info.announcement) applyAnnouncement(info.announcement);
      applyPricing(info.pricing);

      const fOpts = info.formasiList.map(f => '<option value="' + esc(f.kode) + '">' + esc(f.label) + ' (' + f.durasiMenit + ' mnt)</option>').join('');
      document.getElementById('selectFormasi').innerHTML = fOpts;
      document.getElementById('regFormasi').innerHTML = fOpts;
      document.getElementById('selectMode').innerHTML = info.modeList.map(m => '<option value="' + esc(m.kode) + '">' + esc(m.label) + '</option>').join('');
      document.getElementById('tokenInputGroup').classList.toggle('hidden', !info.requireToken);

      const trialBox = document.getElementById('trialPublicCards');
      if (info.publicTrials && info.publicTrials.length) {
        trialBox.innerHTML = info.publicTrials.map(a =>
          '<button type="button" class="trial-chip-card" onclick="pickTrialPreset(\'' + esc(a.username) + '\',\'' + esc(a.password) + '\')"><strong>Akun: ' + esc(a.username) + ' (Gratis)</strong><span>' + esc(a.modeLabel) + ' • ' + a.durasiMenit + ' mnt</span></button>'
        ).join('');
      } else {
        trialBox.innerHTML = '<div class="info-strip" style="grid-column:1/-1;margin-bottom:0;">Masukkan username &amp; password uji coba dari Admin.</div>';
      }
      updatePgPreview();
      checkSavedSession();
      if (typeof onReady === 'function') onReady();
    })
    .withFailureHandler(err => {
      document.getElementById('bankStatusBar').textContent = (err && err.message) || 'Gagal terhubung.';
    })
    .getInitialInfo();
}

function pickTrialPreset(u, p) {
  document.getElementById('trialUserInput').value = u;
  document.getElementById('trialPassInput').value = p;
  showToast('Akun "' + u + '" terisi. Klik Lanjutkan ke Uji Coba Gratis.');
}

function updatePgPreview() {
  if (!STATE.meta) return;
  const f = STATE.meta.formasiList.find(x => x.kode === document.getElementById('selectFormasi').value);
  const m = STATE.meta.modeList.find(x => x.kode === document.getElementById('selectMode').value);
  if (!f || !m) return;
  const dur = m.durasi || f.durasiMenit;
  const pgTxt = f.pg.TOTAL
    ? ('TIU ≥ ' + f.pg.TIU + ' & Total ≥ ' + f.pg.TOTAL)
    : ('TWK ≥ ' + f.pg.TWK + ' • TIU ≥ ' + f.pg.TIU + ' • TKP ≥ ' + f.pg.TKP);
  document.getElementById('pgPreviewBox').innerHTML =
    '<strong>' + (m.kuota.TWK + m.kuota.TIU + m.kuota.TKP) + ' Soal</strong> • <strong>' + dur + ' Menit</strong><br>Ambang Batas: ' + pgTxt;
}

/* ==================== SUBMIT MASING-MASING HALAMAN LOGIN ==================== */
function submitLoginAkun() {
  const err = document.getElementById('errPageAkun'); err.classList.add('hidden');
  const phone = document.getElementById('loginPhone').value.trim();
  const password = document.getElementById('loginPass').value.trim();
  if (!phone || !password) { err.textContent = 'Masukkan No. HP/WA dan Password akun.'; err.classList.remove('hidden'); return; }
  const btn = document.getElementById('btnSubmitAkun'); btn.disabled = true; showLoading('Memverifikasi akun peserta...');
  CAT.run
    .withSuccessHandler(pkg => { btn.disabled = false; onExamReady(pkg, err); })
    .withFailureHandler(e => { btn.disabled = false; hideLoading(); err.textContent = (e && e.message) || 'Login gagal.'; err.classList.remove('hidden'); })
    .loginRegisteredPeserta({ phone, password });
}

function submitLoginTrial() {
  const err = document.getElementById('errPageTrial'); err.classList.add('hidden');
  const username = document.getElementById('trialUserInput').value.trim();
  const password = document.getElementById('trialPassInput').value.trim();
  const nama = document.getElementById('trialNamaInput').value.trim();
  if (!username || !password) { err.textContent = 'Pilih kartu akun gratis atau isi Username & Password.'; err.classList.remove('hidden'); return; }
  const btn = document.getElementById('btnSubmitTrial'); btn.disabled = true; showLoading('Membuka Uji Coba Gratis...');
  CAT.run
    .withSuccessHandler(pkg => { btn.disabled = false; onExamReady(pkg, err); })
    .withFailureHandler(e => { btn.disabled = false; hideLoading(); err.textContent = (e && e.message) || 'Gagal membuka uji coba.'; err.classList.remove('hidden'); })
    .loginTrialAccount({ username, password, nama });
}

function submitLoginToken() {
  const err = document.getElementById('errPageToken'); err.classList.add('hidden');
  const nama = document.getElementById('inputNama').value.trim();
  const nomorPeserta = document.getElementById('inputNomor').value.trim();
  const formasi = document.getElementById('selectFormasi').value || 'UMUM';
  const mode = document.getElementById('selectMode').value || 'STANDAR';
  const token = document.getElementById('inputToken').value.trim();
  if (!nama) { err.textContent = 'Isi Nama Lengkap peserta.'; err.classList.remove('hidden'); return; }
  if (STATE.meta && STATE.meta.requireToken && !token) { err.textContent = 'Kode token pengawas wajib diisi.'; err.classList.remove('hidden'); return; }
  const btn = document.getElementById('btnSubmitToken'); btn.disabled = true; showLoading('Memverifikasi token & mengacak soal...');
  CAT.run
    .withSuccessHandler(pkg => { btn.disabled = false; onExamReady(pkg, err); })
    .withFailureHandler(e => { btn.disabled = false; hideLoading(); err.textContent = (e && e.message) || 'Gagal memulai ujian.'; err.classList.remove('hidden'); })
    .generateExamPackage({ nama, nomorPeserta, formasi, mode, token });
}

function onExamReady(pkg, errEl) {
  hideLoading();
  if (!pkg || !pkg.questions || !pkg.questions.length) {
    if (errEl) { errEl.textContent = 'Soal gagal dimuat.'; errEl.classList.remove('hidden'); }
    return;
  }
  STATE.exam = pkg;
  STATE.currentIdx = 0;
  STATE.answers = {};
  STATE.skipped = {};
  STATE.navFilter = 'ALL';
  STATE.isSubmitting = false;
  STATE.dirty = false;
  STATE.endTimeMs = Date.now() + pkg.durasiDetik * 1000;
  saveLocal();
  launchExamUI();
}

/* ==================== REGISTRASI GOPAY / QRIS ==================== */
function getPricing() {
  const p = (STATE.meta && STATE.meta.pricing) || {};
  return {
    STANDAR: p.STANDAR !== undefined ? Number(p.STANDAR) : 50000,
    CEPAT: p.CEPAT !== undefined ? Number(p.CEPAT) : 30000
  };
}

// Terapkan harga dari Admin ke kartu paket, label nominal & tombol Daftar di portal
function applyPricing(pr) {
  if (pr && STATE.meta) STATE.meta.pricing = pr;
  const p = getPricing();
  const elS = document.getElementById('pkgPriceStandar');
  const elC = document.getElementById('pkgPriceCepat');
  if (elS) elS.textContent = fmtPrice(p.STANDAR);
  if (elC) elC.textContent = fmtPrice(p.CEPAT);
  const tile = document.getElementById('menuDaftarPriceText');
  if (tile) tile.textContent = 'SKD Penuh ' + fmtRpShort(p.STANDAR) + ' • Cepat ' + fmtRpShort(p.CEPAT);
  selectRegPackage(STATE.regMode || 'STANDAR');
}

function selectRegPackage(m) {
  STATE.regMode = m;
  const price = getPricing()[m] || 0;
  document.getElementById('pkgCardStandar').classList.toggle('active', m === 'STANDAR');
  document.getElementById('pkgCardCepat').classList.toggle('active', m === 'CEPAT');
  document.getElementById('regNominalLabel').textContent = fmtPrice(price);
  // Paket gratis: sembunyikan kotak pembayaran & isian bukti bayar
  const free = price <= 0;
  const payBox = document.querySelector('#regFormWrap .pay-box');
  if (payBox) payBox.classList.toggle('hidden', free);
  ['regMetode', 'regPengirim', 'regBuktiFile'].forEach(id => {
    const f = document.getElementById(id);
    const fieldEl = f && f.closest('.field');
    if (fieldEl) fieldEl.classList.toggle('hidden', free);
  });
}
function copyGopayNumber() {
  if (navigator.clipboard) navigator.clipboard.writeText('082281661514').then(() => showToast('GoPay 082281661514 (a.n. Wira) disalin.'));
  else prompt('Salin nomor GoPay:', '082281661514');
}
function downloadQrisImage() {
  const a = document.createElement('a');
  a.href = document.getElementById('qrisImgEl').src;
  a.download = 'QRIS_GoPay_Aplikasi_Wirdan.png';
  a.click();
}
function handleProofFileSelect(e) {
  const file = e.target.files && e.target.files[0];
  const prev = document.getElementById('regBuktiPreview');
  STATE.regProofBase64 = '';
  if (!file) { prev.textContent = ''; return; }
  prev.textContent = 'Memproses gambar...';
  const reader = new FileReader();
  reader.onload = ev => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      if (w > 820 || h > 820) {
        const r = Math.min(820 / w, 820 / h);
        w = Math.round(w * r);
        h = Math.round(h * r);
      }
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      STATE.regProofBase64 = cv.toDataURL('image/jpeg', 0.72);
      prev.textContent = '✔ Bukti siap (' + file.name + ')';
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}
function submitRegistration() {
  const err = document.getElementById('errPageDaftar'); err.classList.add('hidden');
  const nama = document.getElementById('regNama').value.trim();
  const phone = document.getElementById('regPhone').value.trim();
  const password = document.getElementById('regPass').value.trim();
  const formasi = document.getElementById('regFormasi').value || 'UMUM';
  const metodeBayar = document.getElementById('regMetode').value;
  const pengirimRef = document.getElementById('regPengirim').value.trim();
  if (!nama || !phone || password.length < 6) { err.textContent = 'Lengkapi Nama, No. HP/WA, dan Password (min. 6 karakter).'; err.classList.remove('hidden'); return; }
  if ((getPricing()[STATE.regMode] || 0) > 0 && !pengirimRef && !STATE.regProofBase64) { err.textContent = 'Isi nama pengirim/referensi atau unggah screenshot bukti bayar.'; err.classList.remove('hidden'); return; }
  const btn = document.getElementById('btnRegister'); btn.disabled = true; showLoading('Mengirim pendaftaran...');
  CAT.run
    .withSuccessHandler(res => {
      btn.disabled = false; hideLoading();
      document.getElementById('regFormWrap').classList.add('hidden');
      document.getElementById('regSuccessWrap').classList.remove('hidden');
      document.getElementById('regSuccessDetail').innerHTML =
        'ID: <strong>' + esc(res.regId) + '</strong> • ' + esc(res.nama) +
        '<br>' + esc(res.paketLabel) + ' — <strong>' + fmtPrice(res.nominal) + '</strong>';
      const msg = encodeURIComponent(
        'Halo Kak Wira, saya daftar Simulasi CAT CPNS 2027.\nID: ' + res.regId +
        '\nNama: ' + res.nama + '\nWA: ' + res.phone +
        '\nPaket: ' + res.paketLabel + ' (' + fmtRp(res.nominal) + ')'
      );
      document.getElementById('regWaLink').href = 'https://wa.me/6282281661514?text=' + msg;
    })
    .withFailureHandler(e => { btn.disabled = false; hideLoading(); err.textContent = (e && e.message) || 'Pendaftaran gagal.'; err.classList.remove('hidden'); })
    .registerPeserta({ nama, phone, password, formasi, mode: STATE.regMode, metodeBayar, pengirimRef, buktiBase64: STATE.regProofBase64 });
}
function resetRegistrationForm() {
  ['regNama', 'regPhone', 'regPass', 'regPengirim', 'regBuktiFile'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('regBuktiPreview').textContent = '';
  STATE.regProofBase64 = '';
  document.getElementById('regSuccessWrap').classList.add('hidden');
  document.getElementById('regFormWrap').classList.remove('hidden');
  backToPortal();
}

/* ==================== AUTO-SAVE & LAYAR CAT BKN ==================== */
function saveLocal() {
  if (!STATE.exam) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      exam: STATE.exam, currentIdx: STATE.currentIdx,
      answers: STATE.answers, skipped: STATE.skipped, endTimeMs: STATE.endTimeMs
    }));
  } catch (e) {}
}
function checkSavedSession() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!s || !s.exam || Date.now() >= s.endTimeMs) {
      localStorage.removeItem(STORAGE_KEY);
      document.getElementById('resumeBanner').classList.add('hidden');
      return;
    }
    document.getElementById('resumeDetail').textContent =
      s.exam.peserta.nama + ' • ' + Object.keys(s.answers || {}).length + '/' + s.exam.totalSoal + ' terjawab';
    document.getElementById('resumeBanner').classList.remove('hidden');
  } catch (e) {}
}
function resumeSavedExam() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!s || !s.exam) return;
    STATE.exam = s.exam;
    STATE.currentIdx = s.currentIdx || 0;
    STATE.answers = s.answers || {};
    STATE.skipped = s.skipped || {};
    STATE.endTimeMs = s.endTimeMs;
    STATE.navFilter = 'ALL';
    STATE.isSubmitting = false;
    launchExamUI();
  } catch (e) { clearSavedExam(); }
}
function clearSavedExam() {
  localStorage.removeItem(STORAGE_KEY);
  document.getElementById('resumeBanner').classList.add('hidden');
}

function getSubtestFull(code) {
  if (code === 'TWK') return 'TES WAWASAN KEBANGSAAN (TWK)';
  if (code === 'TIU') return 'TES INTELEGENSI UMUM (TIU)';
  if (code === 'TKP') return 'TES KARAKTERISTIK PRIBADI (TKP)';
  return code;
}

function launchExamUI() {
  const p = STATE.exam.peserta;
  document.getElementById('hdrNama').textContent = p.nama;
  document.getElementById('hdrNomor').textContent = p.nomorPeserta;
  document.getElementById('hdrDurasi').textContent = STATE.exam.durasiMenit + ' Menit';
  document.getElementById('hdrInitials').textContent = getInitials(p.nama);
  document.getElementById('statTotal').textContent = STATE.exam.totalSoal;
  document.getElementById('qFormasiPill').textContent = p.formasiLabel;
  switchView('viewExam');
  renderQuestion();
  renderNavGrid();
  updateCounters();
  startTimer();
  startHeartbeat();
}

function startTimer() {
  if (STATE.timerHandle) clearInterval(STATE.timerHandle);
  function tick() {
    const rem = Math.max(0, Math.ceil((STATE.endTimeMs - Date.now()) / 1000));
    const box = document.getElementById('timerBoxWrap');
    box.textContent = fmtClock(rem);
    box.classList.toggle('warn5', rem <= 300);
    box.classList.toggle('warn10', rem > 300 && rem <= 600);
    if (rem <= 0) { clearInterval(STATE.timerHandle); finishExamNow(true); }
  }
  tick();
  STATE.timerHandle = setInterval(tick, 1000);
}

function startHeartbeat() {
  if (STATE.heartbeatHandle) clearInterval(STATE.heartbeatHandle);
  let t = 0;
  STATE.heartbeatHandle = setInterval(function () {
    if (!STATE.exam || STATE.isSubmitting) return;
    if (!STATE.dirty && (++t % 3 !== 0)) return;
    STATE.dirty = false;
    CAT.run.withSuccessHandler(() => {}).withFailureHandler(() => {}).syncLiveProgress({
      sessionId: STATE.exam.sessionId,
      peserta: STATE.exam.peserta,
      questionIds: STATE.exam.questions.map(q => q.id_soal),
      answers: STATE.answers,
      remainingSec: Math.max(0, Math.ceil((STATE.endTimeMs - Date.now()) / 1000))
    });
  }, 10000);
}

function stopTimers() {
  if (STATE.timerHandle) { clearInterval(STATE.timerHandle); STATE.timerHandle = null; }
  if (STATE.heartbeatHandle) { clearInterval(STATE.heartbeatHandle); STATE.heartbeatHandle = null; }
}

document.addEventListener('keydown', function (e) {
  if (!STATE.exam || STATE.isSubmitting || !document.getElementById('viewExam').classList.contains('active')) return;
  if (!document.getElementById('confirmModal').classList.contains('hidden')) return;
  const k = e.key.toUpperCase();
  if (['A', 'B', 'C', 'D', 'E'].includes(k)) selectOption(k);
  else if (e.key === 'ArrowRight') { e.preventDefault(); saveAndNext(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); prevQuestion(); }
});

function renderQuestion() {
  const q = STATE.exam.questions[STATE.currentIdx];
  const sel = STATE.answers[q.id_soal] || '';
  document.getElementById('qSubtestTitle').textContent = getSubtestFull(q.subtes) + ' — ' + q.sub_materi.toUpperCase();
  document.getElementById('qNumberLabel').textContent = 'Soal No. ' + q.nomor + ' dari ' + STATE.exam.totalSoal;
  document.getElementById('qSkippedTag').classList.toggle('hidden', !(STATE.skipped[q.id_soal] && !sel));
  document.getElementById('qPrefixNum').textContent = q.nomor + '.';
  document.getElementById('qStemText').textContent = q.pertanyaan;

  const svgWrap = document.getElementById('qSvgContainer');
  if (isImg(q.gambar_soal)) {
    svgWrap.innerHTML = imgTag(q.gambar_soal, 'Gambar soal nomor ' + q.nomor);
    svgWrap.classList.remove('hidden');
  } else {
    svgWrap.innerHTML = '';
    svgWrap.classList.add('hidden');
  }

  const keys = ['A', 'B', 'C', 'D', 'E'];
  const isFig = keys.some(k => isImg(q.opsi[k]));
  const box = document.getElementById('optionsContainer');
  box.className = isFig ? 'opt-list figural-grid' : 'opt-list';
  box.innerHTML = keys.map(k => {
    const raw = q.opsi[k] || '';
    const chk = sel === k ? 'checked' : '';
    const cls = sel === k ? ' selected' : '';
    const body = isImg(raw) ? '<div class="opt-svg">' + imgTag(raw, 'Opsi ' + k) + '</div>' : '<span>' + esc(raw) + '</span>';
    return isFig
      ? '<label class="opt-item' + cls + '"><div class="row-gap"><input type="radio" name="optRadio" value="' + k + '" ' + chk + ' onchange="selectOption(\'' + k + '\')"><span class="opt-key">' + k + '</span></div>' + body + '</label>'
      : '<label class="opt-item' + cls + '"><input type="radio" name="optRadio" value="' + k + '" ' + chk + ' onchange="selectOption(\'' + k + '\')"><span class="opt-key">' + k + '.</span>' + body + '</label>';
  }).join('');

  // Muat lebih awal gambar soal berikutnya
  const next = STATE.exam.questions[STATE.currentIdx + 1];
  if (next) [next.gambar_soal].concat(keys.map(k => next.opsi[k])).filter(isImg).forEach(u => { new Image().src = u; });
}

function selectOption(k) {
  const id = STATE.exam.questions[STATE.currentIdx].id_soal;
  STATE.answers[id] = k;
  delete STATE.skipped[id];
  STATE.dirty = true;
  saveLocal(); renderQuestion(); renderNavGrid(); updateCounters();
}
function clearCurrentAnswer() {
  delete STATE.answers[STATE.exam.questions[STATE.currentIdx].id_soal];
  STATE.dirty = true;
  saveLocal(); renderQuestion(); renderNavGrid(); updateCounters();
}
function skipQuestion() {
  const q = STATE.exam.questions[STATE.currentIdx];
  if (!STATE.answers[q.id_soal]) STATE.skipped[q.id_soal] = true;
  STATE.currentIdx = (STATE.currentIdx + 1) % STATE.exam.questions.length;
  saveLocal(); renderQuestion(); renderNavGrid();
}
function saveAndNext() {
  STATE.currentIdx = (STATE.currentIdx + 1) % STATE.exam.questions.length;
  saveLocal(); renderQuestion(); renderNavGrid();
}
function prevQuestion() {
  if (STATE.currentIdx > 0) {
    STATE.currentIdx--;
    saveLocal(); renderQuestion(); renderNavGrid();
  }
}
function jumpToQuestion(i) { STATE.currentIdx = i; saveLocal(); renderQuestion(); renderNavGrid(); }
function setNavFilter(c) {
  STATE.navFilter = c;
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.toggle('active', b.dataset.filter === c));
  renderNavGrid();
}
function updateCounters() {
  const t = STATE.exam.totalSoal;
  const d = Object.keys(STATE.answers).length;
  document.getElementById('statDijawab').textContent = d;
  document.getElementById('statBelum').textContent = t - d;
}

function renderNavGrid() {
  const out = [];
  STATE.exam.questions.forEach((q, i) => {
    if (STATE.navFilter !== 'ALL' && q.subtes !== STATE.navFilter) return;
    const a = STATE.answers[q.id_soal];
    const cur = i === STATE.currentIdx;
    out.push(a
      ? '<button type="button" class="nav-tile answered' + (cur ? ' current' : '') + '" onclick="jumpToQuestion(' + i + ')"><span class="t-n">' + q.nomor + '</span><span class="t-a">' + esc(a) + '</span></button>'
      : '<button type="button" class="nav-tile ' + (cur ? 'current' : 'unanswered') + '" onclick="jumpToQuestion(' + i + ')">' + q.nomor + '</button>');
  });
  document.getElementById('navGrid').innerHTML = out.join('');
}

/* ==================== SLIP HASIL PESERTA (HANYA NILAI, PG & STATUS) ==================== */
function openConfirmModal() {
  const t = STATE.exam.totalSoal, d = Object.keys(STATE.answers).length;
  document.getElementById('confirmMessage').innerHTML =
    'Terjawab: <strong>' + d + '</strong> dari <strong>' + t + '</strong> soal (belum dijawab: <strong>' + (t - d) + '</strong>). Akhiri ujian dan tampilkan hasil nilai SKD sekarang?';
  document.getElementById('confirmModal').classList.remove('hidden');
}
function closeConfirmModal() { document.getElementById('confirmModal').classList.add('hidden'); }

function finishExamNow(isTimeUp) {
  if (STATE.isSubmitting) return;
  STATE.isSubmitting = true;
  closeConfirmModal();
  stopTimers();
  const rem = Math.max(0, Math.ceil((STATE.endTimeMs - Date.now()) / 1000));
  showLoading(isTimeUp ? 'Waktu habis! Menghitung nilai SKD...' : 'Menghitung nilai SKD & passing grade...');
  CAT.run
    .withSuccessHandler(function (res) {
      STATE.exam = null;
      localStorage.removeItem(STORAGE_KEY);
      renderParticipantSlip(res);
      switchView('viewResult');
      hideLoading();
    })
    .withFailureHandler(e => { STATE.isSubmitting = false; hideLoading(); showToast((e && e.message) || 'Gagal mengirim jawaban.'); })
    .submitExam({
      sessionId: STATE.exam.sessionId,
      peserta: STATE.exam.peserta,
      questionIds: STATE.exam.questions.map(q => q.id_soal),
      answers: STATE.answers,
      durasiTerpakaiDetik: Math.max(1, STATE.exam.durasiDetik - rem)
    });
}

function renderParticipantSlip(res) {
  const ev = res.evaluasiPG, pg = res.passingGrade;
  document.getElementById('resultBanner').className = 'result-hero ' + (ev.isLulus ? 'pass' : 'fail');
  document.getElementById('resStatusText').textContent = ev.statusText;
  document.getElementById('resParticipantInfo').textContent =
    res.peserta.nama + ' (' + res.peserta.nomorPeserta + ') • ' + res.peserta.formasiLabel +
    ' • Durasi ' + res.durasiTerpakaiStr + ' • ID: ' + res.examId;

  const rows = [
    { c: 'TWK', n: 'Tes Wawasan Kebangsaan (TWK)', j: res.jumlahSubtes.TWK, v: res.skorSubtes.TWK, m: res.maksSubtes.TWK, pg: pg.TWK, ok: ev.lulusTWK },
    { c: 'TIU', n: 'Tes Intelegensi Umum (TIU)', j: res.jumlahSubtes.TIU, v: res.skorSubtes.TIU, m: res.maksSubtes.TIU, pg: pg.TIU, ok: ev.lulusTIU },
    { c: 'TKP', n: 'Tes Karakteristik Pribadi (TKP)', j: res.jumlahSubtes.TKP, v: res.skorSubtes.TKP, m: res.maksSubtes.TKP, pg: pg.TKP, ok: ev.lulusTKP }
  ];

  document.getElementById('scoreCardsGrid').innerHTML = rows.map(r =>
    '<div class="kpi-card"><div class="kpi-top"><span>' + r.c + '</span><span class="badge ' + (r.ok ? 'badge-green' : 'badge-red') + '">' + (r.ok ? 'LULUS PG' : 'TIDAK LULUS') + '</span></div><div class="kpi-val">' + r.v + ' <span>/ ' + r.m + '</span></div><div class="kpi-sub">Passing Grade: <strong>' + (r.pg || '-') + '</strong></div></div>'
  ).join('') +
    '<div class="kpi-card"><div class="kpi-top"><span>TOTAL SKD</span><span class="badge ' + (ev.isLulus ? 'badge-green' : 'badge-red') + '">' + (ev.isLulus ? 'LULUS' : 'TIDAK LULUS') + '</span></div><div class="kpi-val">' + res.totalSkor + ' <span>/ ' + res.totalMaks + '</span></div><div class="kpi-sub">' + (pg.TOTAL ? ('Ambang Total: <strong>' + pg.TOTAL + '</strong>') : ('Dijawab: ' + res.totalDijawab + '/' + res.totalSoal)) + '</div></div>';

  document.getElementById('slipSummaryBody').innerHTML = rows.map(r =>
    '<tr><td><strong>' + r.n + '</strong></td><td>' + r.j + '</td><td><strong>' + r.v + '</strong></td><td>' + (r.pg || 'Bebas') + '</td><td>' + r.m + '</td><td><span class="badge ' + (r.ok ? 'badge-green' : 'badge-red') + '">' + (r.ok ? 'MEMENUHI PG' : 'BELUM MEMENUHI') + '</span></td></tr>'
  ).join('') +
    '<tr style="background:var(--surface-2);"><td><strong>TOTAL NILAI SKD</strong></td><td><strong>' + res.totalSoal + '</strong></td><td><strong style="font-size:15px;">' + res.totalSkor + '</strong></td><td><strong>' + (pg.TOTAL || (pg.TWK + pg.TIU + pg.TKP)) + '</strong></td><td><strong>' + res.totalMaks + '</strong></td><td><span class="badge ' + (ev.isLulus ? 'badge-green' : 'badge-red') + '">' + esc(ev.statusText) + '</span></td></tr>';
}

/* ==================== PANEL ADMIN ==================== */
function submitAdminLogin() {
  const err = document.getElementById('errPageAdmin'); err.classList.add('hidden');
  const user = document.getElementById('adminUserInput').value.trim();
  const pin = document.getElementById('adminPinInput').value.trim();
  if (!user || !pin) { err.textContent = 'Masukkan email dan password Admin.'; err.classList.remove('hidden'); return; }
  const btn = document.getElementById('btnAdminLogin'); btn.disabled = true; showLoading('Memverifikasi login Admin...');
  CAT.run
    .withSuccessHandler(res => {
      btn.disabled = false; hideLoading();
      ADMIN.data = res;
      document.getElementById('adminPinInput').value = '';
      applyAdminData(res);
      switchView('viewAdmin');
      switchAdminTab('live');
      restartAdminAutoPoll();
    })
    .withFailureHandler(e => { btn.disabled = false; hideLoading(); err.textContent = (e && e.message) || 'Gagal masuk Admin.'; err.classList.remove('hidden'); })
    .loginAdmin({ email: user, password: pin });
}

function exitAdminPanel() {
  if (ADMIN.countdownHandle) { clearInterval(ADMIN.countdownHandle); ADMIN.countdownHandle = null; }
  window.CAT.keluar(); ADMIN.data = null; ADMIN.detailData = null;
  closeAdminDetailModal();
  backToPortal();
}

function switchAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  ['live', 'leaderboard', 'regs', 'trials', 'logs', 'settings'].forEach(k => {
    document.getElementById('adminTab' + k.charAt(0).toUpperCase() + k.slice(1)).classList.toggle('active', k === tab);
  });
}

function restartAdminAutoPoll() {
  if (ADMIN.countdownHandle) { clearInterval(ADMIN.countdownHandle); ADMIN.countdownHandle = null; }
  const sec = Number(document.getElementById('adminRefreshInterval').value) || 0;
  const lbl = document.getElementById('adminCountdownLabel');
  if (sec <= 0) { lbl.textContent = 'Manual'; return; }
  ADMIN.countdownSec = sec;
  lbl.textContent = 'Auto ' + sec + ' dtk';
  ADMIN.countdownHandle = setInterval(function () {
    if (!document.getElementById('viewAdmin').classList.contains('active')) return;
    if (--ADMIN.countdownSec <= 0) { ADMIN.countdownSec = sec; fetchAdminData(false); }
    lbl.textContent = 'Auto ' + ADMIN.countdownSec + ' dtk';
  }, 1000);
}

function fetchAdminData(showLoader) {
  if (!ADMIN.data || ADMIN.isFetching) return;
  ADMIN.isFetching = true;
  if (showLoader) showLoading('Memuat data realtime...');
  CAT.run
    .withSuccessHandler(d => { ADMIN.isFetching = false; if (!ADMIN.data) return; ADMIN.data = d; applyAdminData(d); if (showLoader) hideLoading(); })
    .withFailureHandler(e => { ADMIN.isFetching = false; if (showLoader) hideLoading(); showToast((e && e.message) || 'Gagal refresh.'); })
    .getAdminDashboardData();
}

function applyAdminData(d) {
  document.getElementById('adminLastSync').textContent = d.serverTimeWib;
  document.getElementById('toggleRequireToken').checked = Boolean(d.requireToken);

  // Hak Akses Login
  const acc = d.loginAccess || {};
  document.getElementById('accShowAkun').checked = acc.showAkun !== false;
  document.getElementById('accShowTrial').checked = acc.showTrial !== false;
  document.getElementById('accShowToken').checked = acc.showToken !== false;
  document.getElementById('accShowDaftar').checked = acc.showDaftar !== false;
  document.getElementById('accShowAdmin').checked = acc.showAdmin !== false;

  // Biaya Pendaftaran Paket
  if (d.pricing) {
    if (STATE.meta) STATE.meta.pricing = d.pricing;
    const pS = document.getElementById('priceStandarInput');
    const pC = document.getElementById('priceCepatInput');
    if (pS && document.activeElement !== pS) pS.value = d.pricing.STANDAR;
    if (pC && document.activeElement !== pC) pC.value = d.pricing.CEPAT;
    previewPriceInputs();
  }

  // Pengaturan Info / Pemberitahuan Berjalan
  if (d.announcement) {
    applyAnnouncement(d.announcement);
    const enEl = document.getElementById('annEnabledInput');
    const txEl = document.getElementById('annTextInput');
    const spEl = document.getElementById('annSpeedInput');
    if (enEl) enEl.checked = d.announcement.enabled !== false;
    if (txEl && document.activeElement !== txEl) txEl.value = d.announcement.text || '';
    if (spEl) spEl.value = d.announcement.speedSec || 20;
  }

  const pending = (d.registrations || []).filter(r => r.status === 'MENUNGGU').length;
  const pb = document.getElementById('pendingBadge');
  pb.textContent = pending;
  pb.classList.toggle('hidden', pending === 0);

  const sel = document.getElementById('lbFormasiFilter'), prev = sel.value || 'ALL';
  const uniq = Array.from(new Set((d.leaderboard || []).map(r => r.formasi).filter(Boolean)));
  sel.innerHTML = '<option value="ALL">Semua Formasi</option>' + uniq.map(f => '<option value="' + esc(f) + '">' + esc(f) + '</option>').join('');
  sel.value = uniq.includes(prev) ? prev : 'ALL';

  renderAdminLiveTable();
  renderAdminLeaderboard();
  renderAdminRegs();
  renderAdminTrials();
  renderAdminTokens();
  renderAdminLogs();
}

function handleSaveLoginAccess() {
  const cfg = {
    showAkun: document.getElementById('accShowAkun').checked,
    showTrial: document.getElementById('accShowTrial').checked,
    showToken: document.getElementById('accShowToken').checked,
    showDaftar: document.getElementById('accShowDaftar').checked,
    showAdmin: document.getElementById('accShowAdmin').checked
  };
  CAT.run
    .withSuccessHandler(res => { if (ADMIN.data) ADMIN.data.loginAccess = res.loginAccess; showToast('Hak akses halaman login disimpan.'); })
    .withFailureHandler(e => showToast((e && e.message) || 'Gagal menyimpan.'))
    .saveLoginAccessSettings(cfg);
}

function previewPriceInputs() {
  const s = document.getElementById('priceStandarInput');
  const c = document.getElementById('priceCepatInput');
  const ps = document.getElementById('priceStandarPreview');
  const pc = document.getElementById('priceCepatPreview');
  if (s && ps) ps.textContent = fmtPrice(s.value);
  if (c && pc) pc.textContent = fmtPrice(c.value);
}

function handleSavePricing() {
  const s = document.getElementById('priceStandarInput').value.trim();
  const c = document.getElementById('priceCepatInput').value.trim();
  if (s === '' || c === '' || Number(s) < 0 || Number(c) < 0) { showToast('Isi biaya dengan angka 0 atau lebih.'); return; }
  showLoading('Menyimpan biaya pendaftaran...');
  CAT.run
    .withSuccessHandler(res => {
      hideLoading();
      if (ADMIN.data) ADMIN.data.pricing = res.pricing;
      if (STATE.meta) STATE.meta.pricing = res.pricing;
      applyPricing(res.pricing);
      showToast('Biaya disimpan: SKD ' + fmtPrice(res.pricing.STANDAR) + ' • Cepat ' + fmtPrice(res.pricing.CEPAT));
    })
    .withFailureHandler(e => { hideLoading(); showToast((e && e.message) || 'Gagal menyimpan biaya.'); })
    .savePricingSettings({ STANDAR: Number(s), CEPAT: Number(c) });
}

function handleSaveAnnouncement() {
  const enEl = document.getElementById('annEnabledInput');
  const txEl = document.getElementById('annTextInput');
  const spEl = document.getElementById('annSpeedInput');
  if (!txEl) return;
  const cfg = {
    enabled: enEl ? enEl.checked : true,
    text: txEl.value.trim(),
    speedSec: spEl ? (Number(spEl.value) || 20) : 20
  };
  showLoading('Menyimpan info pemberitahuan...');
  CAT.run
    .withSuccessHandler(res => {
      hideLoading();
      if (ADMIN.data) ADMIN.data.announcement = res.announcement;
      if (STATE.meta) STATE.meta.announcement = res.announcement;
      applyAnnouncement(res.announcement);
      showToast('Info pemberitahuan berjalan berhasil diperbarui.');
    })
    .withFailureHandler(e => { hideLoading(); showToast((e && e.message) || 'Gagal menyimpan info.'); })
    .saveAnnouncementSettings(cfg);
}

/* --- MODAL RINCIAN EKSKLUSIF ADMIN --- */
function openAdminExamDetail(examId) {
  if (!ADMIN.data || !examId) return;
  showLoading('Memuat rincian jawaban peserta...');
  CAT.run
    .withSuccessHandler(det => {
      hideLoading();
      ADMIN.detailData = det;
      const ev = det.evaluasiPG, pg = det.passingGrade;
      document.getElementById('admDetSub').textContent = 'ID: ' + det.examId + ' • ' + det.waktuSelesai;
      document.getElementById('admDetBanner').className = 'result-hero ' + (ev.isLulus ? 'pass' : 'fail');
      document.getElementById('admDetStatus').textContent = ev.statusText;
      document.getElementById('admDetInfo').textContent =
        det.peserta.nama + ' (' + det.peserta.nomorPeserta + ') • ' + det.peserta.formasiLabel + ' • Durasi ' + det.durasiTerpakaiStr;

      const cards = [
        { t: 'TWK', v: det.skorSubtes.TWK, m: det.maksSubtes.TWK, p: pg.TWK ? 'PG ' + pg.TWK : '-', ok: ev.lulusTWK },
        { t: 'TIU', v: det.skorSubtes.TIU, m: det.maksSubtes.TIU, p: pg.TIU ? 'PG ' + pg.TIU : '-', ok: ev.lulusTIU },
        { t: 'TKP', v: det.skorSubtes.TKP, m: det.maksSubtes.TKP, p: pg.TKP ? 'PG ' + pg.TKP : '-', ok: ev.lulusTKP },
        { t: 'TOTAL', v: det.totalSkor, m: det.totalMaks, p: pg.TOTAL ? 'Min ' + pg.TOTAL : 'Dijawab ' + det.totalDijawab, ok: ev.isLulus }
      ];
      document.getElementById('admDetKpi').innerHTML = cards.map(c =>
        '<div class="kpi-card"><div class="kpi-top"><span>' + c.t + '</span><span class="badge ' + (c.ok ? 'badge-green' : 'badge-red') + '">' + (c.ok ? 'LULUS' : 'BELUM') + '</span></div><div class="kpi-val">' + c.v + ' <span>/ ' + c.m + '</span></div><div class="kpi-sub">' + c.p + '</div></div>'
      ).join('');
      document.getElementById('admDetAnalytics').innerHTML = (det.analitikSubMateri || []).slice().sort((a, b) => a.persentase - b.persentase).map(r => {
        const cls = r.persentase >= 75 ? 'badge-green' : (r.persentase >= 55 ? 'badge-yellow' : 'badge-red');
        return '<tr><td><strong>' + esc(r.subtes) + '</strong></td><td>' + esc(r.sub_materi) + '</td><td>' + r.jumlah + '</td><td>' + r.skor + '/' + r.skorMaks + '</td><td><span class="badge ' + cls + '">' + r.persentase + '%</span></td></tr>';
      }).join('');
      renderAdminDetailReview('ALL', document.querySelector('#adminDetailModal .chip'));
      document.getElementById('adminDetailModal').classList.remove('hidden');
    })
    .withFailureHandler(e => { hideLoading(); showToast((e && e.message) || 'Gagal memuat rincian.'); })
    .getAdminExamDetail({ examId });
}
function closeAdminDetailModal() { document.getElementById('adminDetailModal').classList.add('hidden'); }
function renderAdminDetailReview(filter, btnEl) {
  if (!ADMIN.detailData) return;
  if (btnEl) { document.querySelectorAll('#adminDetailModal .chip').forEach(b => b.classList.remove('active')); btnEl.classList.add('active'); }
  const list = (ADMIN.detailData.reviewList || []).filter(it => filter === 'ALL' ? true : (filter === 'WRONG' ? it.skorDiperoleh < 5 : it.subtes === filter));
  const box = document.getElementById('admDetReview');
  if (!list.length) { box.innerHTML = '<p class="muted">Tidak ada soal pada filter ini.</p>'; return; }
  box.innerHTML = list.map(it => {
    const bCls = it.skorDiperoleh === 5 ? 'badge-green' : (it.skorDiperoleh > 0 ? 'badge-yellow' : 'badge-red');
    const keys = ['A', 'B', 'C', 'D', 'E'], isFig = keys.some(k => isImg(it.opsi[k]));
    const stemSvg = isImg(it.gambar_soal) ? '<div class="svg-wrap">' + imgTag(it.gambar_soal, 'Gambar soal nomor ' + it.nomor) + '</div>' : '';
    const opts = keys.map(k => {
      const best = k === it.kunciJawaban, usr = k === it.jawabanPeserta;
      const cls = 'rev-opt' + (best ? ' best' : (usr && it.skorDiperoleh < 5 ? ' wrong' : ''));
      const tag = (it.subtes === 'TKP' ? ' [' + it.skorOpsi[k] + ']' : (best ? ' [Kunci]' : '')) + (usr ? ' (Peserta)' : '');
      const val = isImg(it.opsi[k]) ? imgTag(it.opsi[k], 'Opsi ' + k) : esc(it.opsi[k]);
      return '<div class="' + cls + '"><strong>' + k + '.</strong>' + tag + (isFig ? val : ' ' + val) + '</div>';
    }).join('');
    return '<div class="rev-item"><div class="rev-head"><strong>No. ' + it.nomor + ' • ' + esc(it.subtes) + ' — ' + esc(it.sub_materi) + '</strong><span class="badge ' + bCls + '">Peserta: ' + esc(it.jawabanPeserta) + ' | Kunci: ' + esc(it.kunciJawaban) + ' | +' + it.skorDiperoleh + '</span></div><div class="q-text">' + esc(it.pertanyaan) + '</div>' + stemSvg + '<div class="rev-opts' + (isFig ? ' figural-grid' : '') + '">' + opts + '</div><div class="rev-exp"><strong>Pembahasan:</strong> ' + esc(it.pembahasan) + '</div></div>';
  }).join('');
}

/* --- LIVE, LEADERBOARD, PENDAFTAR, TRIAL & TOKEN --- */
function renderAdminLiveTable() {
  if (!ADMIN.data) return;
  const rows = ADMIN.data.liveRows || [];
  const active = rows.filter(r => r.status === 'UJIAN').length;
  const done = rows.filter(r => r.status === 'SELESAI').length;
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.total, 0) / rows.length) : 0;
  const pass = rows.filter(r => r.statusPg === 'MEMENUHI PG' || r.statusPg === 'LULUS PG').length;
  document.getElementById('liveKpiGrid').innerHTML =
    '<div class="kpi-card"><div class="kpi-top"><span>SEDANG UJIAN</span><span class="pulse-dot"></span></div><div class="kpi-val">' + active + '</div><div class="kpi-sub">Peserta aktif</div></div>' +
    '<div class="kpi-card"><div class="kpi-top"><span>SELESAI</span><span>✔</span></div><div class="kpi-val">' + done + '</div><div class="kpi-sub">Sesi selesai</div></div>' +
    '<div class="kpi-card"><div class="kpi-top"><span>RATA-RATA LIVE</span><span>SKD</span></div><div class="kpi-val">' + avg + '</div><div class="kpi-sub">Dari ' + rows.length + ' sesi</div></div>' +
    '<div class="kpi-card"><div class="kpi-top"><span>MEMENUHI PG</span><span>PASS</span></div><div class="kpi-val">' + pass + '</div><div class="kpi-sub">Ambang batas</div></div>';

  const q = document.getElementById('liveSearchInput').value.trim().toLowerCase();
  const st = document.getElementById('liveStatusFilter').value;
  const list = rows.filter(r => (st === 'ALL' || r.status === st) && (!q || (r.nama + ' ' + r.nomorPeserta + ' ' + r.token).toLowerCase().includes(q)));
  const tbody = document.getElementById('adminLiveBody');
  if (!list.length) { tbody.innerHTML = '<tr><td colspan="10" class="muted" style="text-align:center;padding:20px;">Belum ada sesi ujian terpantau.</td></tr>'; return; }
  tbody.innerHTML = list.map(r => {
    const pct = r.totalSoal ? Math.min(100, Math.round((r.dijawab / r.totalSoal) * 100)) : 0;
    const sb = r.status === 'SELESAI' ? '<span class="badge badge-green">✔ SELESAI</span>' : (r.isIdle ? '<span class="badge badge-yellow">IDLE</span>' : '<span class="badge badge-blue">● UJIAN</span>');
    const pgCls = (r.statusPg === 'MEMENUHI PG' || r.statusPg === 'LULUS PG') ? 'badge-green' : ((r.statusPg === 'LATIHAN' || r.statusPg === 'UJI COBA') ? 'badge-blue' : 'badge-red');
    return '<tr><td>' + sb + '<div class="muted">' + esc(r.waktuUpdate.slice(11)) + '</div></td><td><strong>' + esc(r.nama) + '</strong><div class="muted">' + esc(r.nomorPeserta) + ' • ' + esc(r.formasi) + '</div></td><td><span class="token-chip">' + esc(r.token) + '</span></td><td><strong>' + r.dijawab + '/' + r.totalSoal + '</strong><div class="prog-track"><div class="prog-fill" style="width:' + pct + '%"></div></div></td><td>' + r.twk + '</td><td>' + r.tiu + '</td><td>' + r.tkp + '</td><td><strong>' + r.total + '</strong></td><td><code>' + esc(r.sisaWaktu) + '</code></td><td><span class="badge ' + pgCls + '">' + esc(r.statusPg) + '</span></td></tr>';
  }).join('');
}
function clearAdminFinishedLive() {
  if (!confirm('Bersihkan sesi SELESAI dari papan monitor?')) return;
  showLoading('Membersihkan...');
  CAT.run.withSuccessHandler(() => { fetchAdminData(true); showToast('Sesi selesai dibersihkan.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).clearFinishedLiveSessions();
}

function getFilteredLeaderboard() {
  if (!ADMIN.data) return [];
  const q = document.getElementById('lbSearchInput').value.trim().toLowerCase();
  const f = document.getElementById('lbFormasiFilter').value;
  const s = document.getElementById('lbStatusFilter').value;
  return (ADMIN.data.leaderboard || []).filter(r =>
    (f === 'ALL' || r.formasi === f) &&
    (s === 'ALL' || (s === 'PASS' ? r.isPass : !r.isPass)) &&
    (!q || (r.nama + ' ' + r.nomorPeserta + ' ' + r.token).toLowerCase().includes(q))
  );
}
function renderAdminLeaderboard() {
  const rows = getFilteredLeaderboard();
  document.getElementById('podiumGrid').innerHTML = rows.slice(0, 3).map((r, i) =>
    '<div class="podium-card r' + (i + 1) + '"><div class="muted"><strong>Peringkat #' + (i + 1) + '</strong> • ' + esc(r.formasi) + '</div><div style="font-weight:800;font-size:15px;margin:4px 0;">' + esc(r.nama) + '</div><div style="font-size:24px;font-weight:800;">' + r.total + ' <span class="muted">poin</span></div><div class="muted">TWK ' + r.twk + ' • TIU ' + r.tiu + ' • TKP ' + r.tkp + ' • ' + esc(r.durasi) + '</div></div>'
  ).join('');
  const tbody = document.getElementById('adminLeaderboardBody');
  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="10" class="muted" style="text-align:center;padding:20px;">Belum ada data peringkat.</td></tr>'; return; }
  tbody.innerHTML = rows.map((r, i) => {
    const cls = r.isPass ? 'badge-green' : 'badge-red';
    const detBtn = r.examId ? '<button type="button" class="btn btn-bkn btn-xs" onclick="openAdminExamDetail(\'' + esc(r.examId) + '\')">Rincian</button>' : '<span class="muted">-</span>';
    return '<tr><td><strong>#' + (i + 1) + '</strong></td><td><strong>' + esc(r.nama) + '</strong><div class="muted">' + esc(r.nomorPeserta) + '</div></td><td>' + esc(r.formasi) + '<div class="muted">' + esc(r.token) + '</div></td><td><code>' + esc(r.durasi) + '</code></td><td>' + r.twk + '</td><td>' + r.tiu + '</td><td>' + r.tkp + '</td><td><strong>' + r.total + '</strong></td><td><span class="badge ' + cls + '">' + esc(r.status) + '</span></td><td>' + detBtn + '</td></tr>';
  }).join('');
}
function exportLeaderboardCsv() {
  const rows = getFilteredLeaderboard();
  if (!rows.length) { showToast('Belum ada data.'); return; }
  const lines = ['Rank,Waktu,Nomor,Nama,Formasi,Akses,Durasi,TWK,TIU,TKP,Total,Status,ID_Ujian'];
  rows.forEach((r, i) => lines.push([i + 1, r.waktuSelesai, r.nomorPeserta, r.nama, r.formasi, r.token, r.durasi, r.twk, r.tiu, r.tkp, r.total, r.status, r.examId].map(v => '"' + String(v || '').replace(/"/g, '""') + '"').join(',')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'Peringkat_Simulasi_CAT_CPNS_2027.csv';
  a.click();
}

function renderAdminRegs() {
  if (!ADMIN.data) return;
  const q = document.getElementById('regSearchInput').value.trim().toLowerCase();
  const st = document.getElementById('regStatusFilter').value;
  const list = (ADMIN.data.registrations || []).filter(r => (st === 'ALL' || r.status === st) && (!q || (r.nama + ' ' + r.phone + ' ' + r.regId).toLowerCase().includes(q)));
  const tbody = document.getElementById('adminRegsBody');
  if (!list.length) { tbody.innerHTML = '<tr><td colspan="6" class="muted" style="text-align:center;padding:20px;">Belum ada pendaftar.</td></tr>'; return; }
  tbody.innerHTML = list.map(r => {
    const bCls = r.status === 'AKTIF' ? 'badge-green' : (r.status === 'DITOLAK' ? 'badge-red' : 'badge-yellow');
    const bukti = r.buktiPath ? '<button type="button" class="btn btn-ghost btn-xs" onclick="openBukti(\'' + esc(r.regId) + '\')">Lihat Bukti ↗</button>' : '<span class="muted">Tanpa file</span>';
    return '<tr><td><strong>' + esc(r.regId) + '</strong><div class="muted">' + esc(r.waktuDaftar) + '</div></td><td><strong>' + esc(r.nama) + '</strong><div class="muted">' + esc(r.phone) + ' • ' + esc(r.formasi) + '</div></td><td><strong>' + esc(r.paketLabel) + '</strong><div class="muted">' + fmtRp(r.nominal) + '</div></td><td>' + esc(r.metodeBayar) + '<div class="muted">Ref: ' + esc(r.pengirimRef) + ' • ' + bukti + '</div></td><td><span class="badge ' + bCls + '">' + esc(r.status) + '</span></td><td class="row-gap">' + (r.status !== 'AKTIF' ? '<button type="button" class="btn btn-green btn-xs" onclick="handleRegStatus(\'' + esc(r.regId) + '\',\'AKTIF\')">Setujui</button>' : '') + (r.status !== 'DITOLAK' ? '<button type="button" class="btn btn-danger btn-xs" onclick="handleRegStatus(\'' + esc(r.regId) + '\',\'DITOLAK\')">Tolak</button>' : '') + '</td></tr>';
  }).join('');
}
function handleRegStatus(regId, status) {
  let note = '';
  if (status === 'DITOLAK') { note = prompt('Alasan penolakan:', 'Bukti transfer belum sesuai'); if (note === null) return; }
  showLoading('Memperbarui...');
  CAT.run.withSuccessHandler(res => { ADMIN.data.registrations = res.registrations; applyAdminData(ADMIN.data); hideLoading(); showToast('Status diperbarui.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).updateRegistrationStatus({ regId, status, catatan: note });
}

const LOG_JENIS = {
  DAFTAR: ['badge-yellow', 'DAFTAR AKUN'],
  MULAI: ['badge-blue', 'MULAI UJIAN'],
  SELESAI: ['badge-green', 'SELESAI UJIAN'],
  GAGAL: ['badge-red', 'GAGAL']
};
function renderAdminLogs() {
  if (!ADMIN.data) return;
  const all = ADMIN.data.logs || [];
  const q = document.getElementById('logSearchInput').value.trim().toLowerCase();
  const j = document.getElementById('logJenisFilter').value;
  const list = all.filter(r => (j === 'ALL' || r.jenis === j) && (!q || [r.nama, r.identitas, r.akses, r.keterangan].join(' ').toLowerCase().includes(q)));
  document.getElementById('btnClearLogs').disabled = !all.length;
  document.getElementById('adminLogsBody').innerHTML = list.length
    ? list.map(r => {
      const [cls, label] = LOG_JENIS[r.jenis] || ['badge-blue', r.jenis];
      return '<tr><td>' + esc(r.waktu) + '</td><td><span class="badge ' + cls + '">' + esc(label) + '</span></td><td><strong>' + esc(r.nama) + '</strong><div class="muted">' + esc(r.identitas) + '</div></td><td>' + esc(r.akses) + '</td><td>' + esc(r.keterangan) + '</td></tr>';
    }).join('')
    : '<tr><td colspan="5" class="muted" style="text-align:center;padding:20px;">' + (all.length ? 'Tidak ada aktivitas yang cocok.' : 'Belum ada aktivitas.') + '</td></tr>';
}
function clearAdminLogs() {
  const all = ADMIN.data.logs || [];
  if (!all.length || !confirm('Bersihkan semua log aktivitas, termasuk yang tidak tampil di tabel? Nilai dan data peserta tidak ikut terhapus.')) return;
  showLoading('Membersihkan log...');
  CAT.run
    .withSuccessHandler(res => { hideLoading(); ADMIN.data.logs = res.logs; renderAdminLogs(); showToast('Log aktivitas dibersihkan.'); })
    .withFailureHandler(e => { hideLoading(); showToast(e.message); })
    .clearActivityLogs({ sampaiId: all[0].id });
}

function renderAdminTrials() {
  if (!ADMIN.data) return;
  const list = ADMIN.data.trials || [], tbody = document.getElementById('adminTrialsBody');
  if (!list.length) { tbody.innerHTML = '<tr><td colspan="5" class="muted" style="text-align:center;padding:18px;">Belum ada akun uji coba.</td></tr>'; return; }
  tbody.innerHTML = list.map(a =>
    '<tr><td><span class="token-chip">' + esc(a.username) + '</span><div class="muted">Pass: ' + esc(a.password) + ' • ' + (a.tampilPublik ? 'Publik' : 'Privat') + '</div></td><td><strong>' + esc(a.modeLabel) + '</strong><div class="muted">' + (a.durasiMenit || 'Default') + ' mnt</div></td><td><strong>' + a.terpakai + '</strong>/' + (a.batasPakai || '∞') + '</td><td><span class="badge ' + (a.status === 'AKTIF' ? 'badge-green' : 'badge-red') + '">' + esc(a.status) + '</span></td><td class="row-gap" style="flex-wrap:wrap;"><button type="button" class="btn btn-ghost btn-xs" onclick="startEditTrial(\'' + esc(a.trialId) + '\')">Edit</button><button type="button" class="btn btn-ghost btn-xs" onclick="handleResetTrialUsage(\'' + esc(a.trialId) + '\')">Reset</button><button type="button" class="btn btn-bkn btn-xs" onclick="handleToggleTrial(\'' + esc(a.trialId) + '\')">' + (a.status === 'AKTIF' ? 'Off' : 'On') + '</button><button type="button" class="btn btn-danger btn-xs" onclick="handleDeleteTrial(\'' + esc(a.trialId) + '\')">Hapus</button></td></tr>'
  ).join('');
}
function startEditTrial(id) {
  const a = (ADMIN.data.trials || []).find(x => x.trialId === id); if (!a) return;
  document.getElementById('trialFormTitle').textContent = 'Edit Akun (' + a.username + ')';
  document.getElementById('editTrialId').value = a.trialId;
  document.getElementById('admTrialUser').value = a.username;
  document.getElementById('admTrialPass').value = a.password;
  document.getElementById('admTrialNama').value = a.nama;
  document.getElementById('admTrialMode').value = a.modeKey;
  document.getElementById('admTrialFormasi').value = a.formasiKey;
  document.getElementById('admTrialDurasi').value = a.durasiMenit;
  document.getElementById('admTrialBatas').value = a.batasPakai;
  document.getElementById('admTrialPublik').checked = Boolean(a.tampilPublik);
  document.getElementById('btnCancelTrialEdit').classList.remove('hidden');
}
function cancelEditTrial() {
  document.getElementById('trialFormTitle').textContent = 'Tambah Akun Uji Coba Gratis';
  document.getElementById('editTrialId').value = '';
  document.getElementById('admTrialUser').value = '';
  document.getElementById('admTrialPass').value = '123456';
  document.getElementById('admTrialNama').value = '';
  document.getElementById('admTrialMode').value = 'TRIAL';
  document.getElementById('admTrialFormasi').value = 'UMUM';
  document.getElementById('admTrialDurasi').value = 15;
  document.getElementById('admTrialBatas').value = 0;
  document.getElementById('admTrialPublik').checked = true;
  document.getElementById('btnCancelTrialEdit').classList.add('hidden');
}
function handleSaveTrial() {
  showLoading('Menyimpan...');
  CAT.run.withSuccessHandler(r => { ADMIN.data.trials = r.trials; renderAdminTrials(); cancelEditTrial(); hideLoading(); showToast('Akun uji coba disimpan.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).saveTrialAccount({
    trialId: document.getElementById('editTrialId').value.trim(),
    username: document.getElementById('admTrialUser').value.trim(),
    password: document.getElementById('admTrialPass').value.trim(),
    nama: document.getElementById('admTrialNama').value.trim(),
    mode: document.getElementById('admTrialMode').value,
    formasi: document.getElementById('admTrialFormasi').value,
    durasiMenit: Number(document.getElementById('admTrialDurasi').value) || 0,
    batasPakai: Number(document.getElementById('admTrialBatas').value) || 0,
    tampilPublik: document.getElementById('admTrialPublik').checked
  });
}
function handleToggleTrial(id) { showLoading('Memperbarui...'); CAT.run.withSuccessHandler(r => { ADMIN.data.trials = r.trials; renderAdminTrials(); hideLoading(); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).toggleTrialAccountStatus({ trialId: id }); }
function handleResetTrialUsage(id) { showLoading('Mereset...'); CAT.run.withSuccessHandler(r => { ADMIN.data.trials = r.trials; renderAdminTrials(); hideLoading(); showToast('Terpakai direset.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).resetTrialAccountUsage({ trialId: id }); }
function handleDeleteTrial(id) { if (!confirm('Hapus akun uji coba ini?')) return; showLoading('Menghapus...'); CAT.run.withSuccessHandler(r => { ADMIN.data.trials = r.trials; renderAdminTrials(); hideLoading(); showToast('Akun dihapus.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).deleteTrialAccount({ trialId: id }); }

function renderAdminTokens() {
  if (!ADMIN.data) return;
  const list = ADMIN.data.tokens || [], tbody = document.getElementById('adminTokenBody');
  if (!list.length) { tbody.innerHTML = '<tr><td colspan="6" class="muted" style="text-align:center;padding:18px;">Belum ada token.</td></tr>'; return; }
  tbody.innerHTML = list.map(t => {
    const b = t.status !== 'AKTIF' ? '<span class="badge badge-red">NONAKTIF</span>' : (t.isExpired ? '<span class="badge badge-yellow">EXPIRED</span>' : '<span class="badge badge-green">AKTIF</span>');
    return '<tr><td><span class="token-chip">' + esc(t.token) + '</span></td><td><strong>' + esc(t.namaSesi) + '</strong></td><td>' + b + '</td><td>' + esc(t.berlakuHingga) + '</td><td>' + t.terpakai + '/' + (t.kuota || 'Bebas') + '</td><td class="row-gap"><button type="button" class="btn btn-ghost btn-xs" onclick="copyToken(\'' + esc(t.token) + '\')">Salin</button><button type="button" class="btn btn-bkn btn-xs" onclick="handleToggleToken(\'' + esc(t.token) + '\')">' + (t.status === 'AKTIF' ? 'Off' : 'On') + '</button><button type="button" class="btn btn-danger btn-xs" onclick="handleDeleteToken(\'' + esc(t.token) + '\')">Hapus</button></td></tr>';
  }).join('');
}
function fillRandomToken() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = 'CAT-';
  for (let i = 0; i < 6; i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
  document.getElementById('newTokenCode').value = s;
}
function copyToken(c) {
  if (navigator.clipboard) navigator.clipboard.writeText(c).then(() => showToast('Token "' + c + '" disalin.'));
  else prompt('Salin token:', c);
}
function handleToggleRequireToken() {
  const c = document.getElementById('toggleRequireToken').checked;
  CAT.run.withSuccessHandler(() => showToast(c ? 'Wajib token aktif.' : 'Akses bebas aktif.')).withFailureHandler(e => { document.getElementById('toggleRequireToken').checked = !c; showToast(e.message); }).setTokenRequirement({ required: c });
}
function handleCreateToken() {
  showLoading('Membuat token...');
  CAT.run.withSuccessHandler(r => { ADMIN.data.tokens = r.tokens; renderAdminTokens(); document.getElementById('newTokenSesi').value = ''; document.getElementById('newTokenCode').value = ''; hideLoading(); showToast('Token "' + r.token + '" dibuat.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).createAccessToken({
    namaSesi: document.getElementById('newTokenSesi').value.trim(),
    token: document.getElementById('newTokenCode').value.trim(),
    durasiJam: Number(document.getElementById('newTokenHours').value) || 0,
    kuota: Number(document.getElementById('newTokenQuota').value) || 0
  });
}
function handleToggleToken(c) { showLoading('Memperbarui...'); CAT.run.withSuccessHandler(r => { ADMIN.data.tokens = r.tokens; renderAdminTokens(); hideLoading(); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).toggleAccessTokenStatus({ token: c }); }
function handleDeleteToken(c) { if (!confirm('Hapus token "' + c + '"?')) return; showLoading('Menghapus...'); CAT.run.withSuccessHandler(r => { ADMIN.data.tokens = r.tokens; renderAdminTokens(); hideLoading(); showToast('Token dihapus.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).deleteAccessToken({ token: c }); }
function handleChangeAdminPassword() {
  const el = document.getElementById('newAdminPinInput');
  const np = el.value.trim();
  if (np.length < 6) { showToast('Password minimal 6 karakter.'); return; }
  showLoading('Menyimpan password...');
  CAT.run.withSuccessHandler(() => { el.value = ''; hideLoading(); showToast('Password Admin diperbarui.'); }).withFailureHandler(e => { hideLoading(); showToast(e.message); }).updateAdminPassword({ password: np });
}
// Bukti bayar hanya bisa dibuka Admin (dijaga Firebase Storage Rules)
function openBukti(regId) {
  const r = (ADMIN.data.registrations || []).find(x => x.regId === regId);
  if (!r) return;
  const w = window.open('', '_blank');
  CAT.run
    .withSuccessHandler(url => { if (w) { w.opener = null; w.location.href = url; } else location.href = url; })
    .withFailureHandler(e => { if (w) w.close(); showToast(e.message); })
    .urlBukti({ path: r.buktiPath });
}
/* =========================================================
   MODUL BROWSER FULLSCREEN & EXAM LOCKDOWN (ANTI-FALSE POSITIVE)
========================================================== */
const EXAM_LOCK = {
  active: false,
  violations: 0,
  maxViolations: 3, // Ubah ke 0 jika hanya ingin mengunci tanpa auto-submit
  lastViolationMs: 0,
  ignoreUntilMs: 0,
  blurTimer: null,

  isFullscreenSupported() {
    const el = document.documentElement;
    return Boolean(el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen);
  },

  isFullscreen() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement);
  },

  isOverlayVisible() {
    const ov = document.getElementById('examLockOverlay');
    return Boolean(ov && !ov.classList.contains('hidden'));
  },

  canTriggerViolation() {
    if (!this.active || !STATE.exam || STATE.isSubmitting) return false;
    if (Date.now() < this.ignoreUntilMs) return false;
    if (this.isOverlayVisible()) return false;
    return true;
  },

  enterFullscreen() {
    const el = document.documentElement;
    try {
      if (this.isFullscreen()) return Promise.resolve();
      if (el.requestFullscreen) return el.requestFullscreen().catch(() => {});
      if (el.webkitRequestFullscreen) return Promise.resolve(el.webkitRequestFullscreen());
      if (el.msRequestFullscreen) return Promise.resolve(el.msRequestFullscreen());
    } catch (e) {}
    return Promise.resolve();
  },

  exitFullscreen() {
    try {
      if (!this.isFullscreen()) return;
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      else if (document.msExitFullscreen) document.msExitFullscreen();
    } catch (e) {}
  },

  activate() {
    clearTimeout(this.blurTimer);
    this.active = true;
    this.violations = 0;
    this.lastViolationMs = 0;
    // Jeda aman 3,5 detik agar transisi masuk ujian & fullscreen tidak pernah terhitung pelanggaran
    this.ignoreUntilMs = Date.now() + 3500;
    document.body.classList.add('exam-locked');

    try { window.focus(); } catch (e) {}
    try { history.pushState({ examLock: true }, '', location.href); } catch (e) {}

    // Jika browser menolak fullscreen otomatis, minta klik sekali (TIDAK dihitung pelanggaran)
    setTimeout(() => {
      if (this.active && STATE.exam && !STATE.isSubmitting && this.isFullscreenSupported() && !this.isFullscreen()) {
        this.showLockOverlay(
          'Aktifkan Mode Layar Penuh',
          'Klik tombol di bawah untuk masuk ke mode layar penuh dan mulai mengerjakan soal ujian.',
          false
        );
      }
    }, 700);
  },

  deactivate() {
    clearTimeout(this.blurTimer);
    this.active = false;
    this.violations = 0;
    this.ignoreUntilMs = 0;
    document.body.classList.remove('exam-locked');
    const ov = document.getElementById('examLockOverlay');
    if (ov) ov.classList.add('hidden');
    this.exitFullscreen();
  },

  registerViolation(reason) {
    if (!this.canTriggerViolation()) return;

    const now = Date.now();
    if (now - this.lastViolationMs < 1800) return;
    this.lastViolationMs = now;

    this.violations++;
    this.showLockOverlay('Layar Ujian Terkunci!', reason, true);

    if (this.maxViolations > 0 && this.violations >= this.maxViolations) {
      const btn = document.getElementById('btnReenterLock');
      if (btn) btn.disabled = true;
      document.getElementById('lockMessage').textContent =
        'Batas pelanggaran (' + this.maxViolations + 'x) telah tercapai. Ujian akan otomatis diakhiri dan dinilai dalam 2 detik...';
      setTimeout(() => {
        if (STATE.exam && !STATE.isSubmitting) finishExamNow(false);
      }, 2000);
    }
  },

  showLockOverlay(title, msg, showCount) {
    const ov = document.getElementById('examLockOverlay');
    if (!ov) return;
    document.getElementById('lockTitle').textContent = title;
    document.getElementById('lockMessage').textContent = msg;
    const badge = document.getElementById('lockViolationBadge');
    if (showCount && this.maxViolations > 0) {
      badge.textContent = 'Pelanggaran: ' + this.violations + ' / ' + this.maxViolations;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
    const btn = document.getElementById('btnReenterLock');
    if (btn) btn.disabled = (this.maxViolations > 0 && this.violations >= this.maxViolations);
    ov.classList.remove('hidden');
  },

  resumeFullscreen() {
    if (this.maxViolations > 0 && this.violations >= this.maxViolations) return;
    clearTimeout(this.blurTimer);
    // Jeda aman 2,5 detik saat kembali ke layar penuh agar transisi tidak memicu blur palsu
    this.ignoreUntilMs = Date.now() + 2500;
    this.enterFullscreen();
    try { window.focus(); } catch (e) {}

    setTimeout(() => {
      if (!this.isFullscreenSupported() || this.isFullscreen()) {
        const ov = document.getElementById('examLockOverlay');
        if (ov) ov.classList.add('hidden');
        try { window.focus(); } catch (e) {}
      } else {
        showToast('Izinkan mode layar penuh di browser untuk melanjutkan ujian.');
      }
    }, 280);
  },

  finishFromLock() {
    if (STATE.exam && !STATE.isSubmitting) {
      const modal = document.getElementById('confirmModal');
      if (modal) modal.style.zIndex = '9950';
      openConfirmModal();
    }
  }
};

/* --- 1. Deteksi Keluar Fullscreen, Pindah Tab & Pindah Aplikasi (Terkalibrasi untuk Iframe GAS) --- */
function handleFsChange() {
  if (EXAM_LOCK.canTriggerViolation() && !EXAM_LOCK.isFullscreen()) {
    clearTimeout(EXAM_LOCK.blurTimer);
    EXAM_LOCK.registerViolation('Anda keluar dari mode layar penuh. Kembalilah ke layar penuh untuk melanjutkan ujian.');
  }
}
document.addEventListener('fullscreenchange', handleFsChange);
document.addEventListener('webkitfullscreenchange', handleFsChange);

document.addEventListener('visibilitychange', function () {
  if (document.hidden && EXAM_LOCK.canTriggerViolation()) {
    clearTimeout(EXAM_LOCK.blurTimer);
    EXAM_LOCK.registerViolation('Terdeteksi perpindahan tab atau jendela browser selama ujian berlangsung.');
  }
});

window.addEventListener('blur', function () {
  if (!EXAM_LOCK.canTriggerViolation()) return;
  clearTimeout(EXAM_LOCK.blurTimer);
  // Verifikasi 750 ms agar kedipan fokus iframe / notifikasi browser tidak dihitung pelanggaran
  EXAM_LOCK.blurTimer = setTimeout(function () {
    if (!EXAM_LOCK.canTriggerViolation()) return;
    if (!document.hasFocus()) {
      EXAM_LOCK.registerViolation('Fokus layar ujian berpindah ke aplikasi atau jendela lain.');
    }
  }, 750);
});

window.addEventListener('focus', function () {
  clearTimeout(EXAM_LOCK.blurTimer);
});

window.addEventListener('popstate', function () {
  if (EXAM_LOCK.active && STATE.exam && !STATE.isSubmitting) {
    try { history.pushState({ examLock: true }, '', location.href); } catch (e) {}
    showToast('Tombol Kembali dinonaktifkan selama ujian berlangsung.');
  }
});

window.addEventListener('beforeunload', function (e) {
  if (EXAM_LOCK.active && STATE.exam && !STATE.isSubmitting) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* --- 2. Blokir Klik Kanan, Copy/Paste & Pintasan Keyboard Saat Ujian --- */
['contextmenu', 'copy', 'cut', 'paste'].forEach(evt => {
  document.addEventListener(evt, function (e) {
    if (EXAM_LOCK.active) {
      e.preventDefault();
      showToast('Aksi ini dinonaktifkan selama ujian berlangsung.');
    }
  });
});

document.addEventListener('keydown', function (e) {
  if (!EXAM_LOCK.active) return;
  const key = e.key.toUpperCase();
  const blockedCombo = (e.ctrlKey || e.metaKey) && ['C', 'V', 'X', 'U', 'S', 'P', 'R', 'W', 'T', 'N', 'A', 'I', 'J'].includes(key);
  const blockedFn = ['F5', 'F11', 'F12'].includes(key) || (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'));
  if (blockedCombo || blockedFn) {
    e.preventDefault();
    e.stopPropagation();
    showToast('Pintasan keyboard dinonaktifkan selama ujian.');
  }
}, true);

/* --- 3. Kaitkan Otomatis ke Login Peserta, Mulai Ujian & Selesai Ujian --- */
(function hookExamLockLifecycle() {
  const _openAuthPage = window.openAuthPage;
  if (typeof _openAuthPage === 'function') {
    window.openAuthPage = function (viewId) {
      if (['viewPageAkun', 'viewPageTrial', 'viewPageToken'].includes(viewId)) {
        EXAM_LOCK.enterFullscreen();
      }
      return _openAuthPage.apply(this, arguments);
    };
  }

  ['submitLoginAkun', 'submitLoginTrial', 'submitLoginToken', 'resumeSavedExam'].forEach(fnName => {
    const orig = window[fnName];
    if (typeof orig === 'function') {
      window[fnName] = function () {
        EXAM_LOCK.enterFullscreen();
        return orig.apply(this, arguments);
      };
    }
  });

  const _launchExamUI = window.launchExamUI;
  if (typeof _launchExamUI === 'function') {
    window.launchExamUI = function () {
      const res = _launchExamUI.apply(this, arguments);
      EXAM_LOCK.activate();
      return res;
    };
  }

  const _renderParticipantSlip = window.renderParticipantSlip;
  if (typeof _renderParticipantSlip === 'function') {
    window.renderParticipantSlip = function () {
      EXAM_LOCK.deactivate();
      return _renderParticipantSlip.apply(this, arguments);
    };
  }

  const _backToPortal = window.backToPortal;
  if (typeof _backToPortal === 'function') {
    window.backToPortal = function () {
      EXAM_LOCK.deactivate();
      return _backToPortal.apply(this, arguments);
    };
  }
})();
/* =========================================================
   HAK AKSES KARTU PINTAS LOGIN UJI COBA GRATIS (ADMIN)
========================================================== */
(function hookTrialCardsAccessControl() {
  const _applyPortalAccess = window.applyPortalAccess;
  if (typeof _applyPortalAccess === 'function') {
    window.applyPortalAccess = function (acc) {
      const res = _applyPortalAccess.apply(this, arguments);
      const showCards = !acc || acc.showTrialCards !== false;

      const cardsWrap = document.getElementById('trialPublicCards');
      if (cardsWrap) cardsWrap.classList.toggle('hidden', !showCards);

      const helperP = document.querySelector('#viewPageTrial p.muted');
      if (helperP) {
        helperP.textContent = showCards
          ? 'Klik salah satu kartu akun gratis untuk mengisi otomatis, lalu mulai simulasi.'
          : 'Masukkan Username dan Password akun uji coba gratis yang diberikan oleh Admin.';
      }
      return res;
    };
  }

  const _applyAdminData = window.applyAdminData;
  if (typeof _applyAdminData === 'function') {
    window.applyAdminData = function (d) {
      const res = _applyAdminData.apply(this, arguments);
      const acc = (d && d.loginAccess) || {};
      const el = document.getElementById('accShowTrialCards');
      if (el) el.checked = acc.showTrialCards !== false;
      return res;
    };
  }

  window.handleSaveLoginAccess = function () {
    const elCards = document.getElementById('accShowTrialCards');
    const cfg = {
      showAkun: document.getElementById('accShowAkun').checked,
      showTrial: document.getElementById('accShowTrial').checked,
      showTrialCards: elCards ? elCards.checked : true,
      showToken: document.getElementById('accShowToken').checked,
      showDaftar: document.getElementById('accShowDaftar').checked,
      showAdmin: document.getElementById('accShowAdmin').checked
    };
    CAT.run
      .withSuccessHandler(function (res) {
        if (ADMIN.data) ADMIN.data.loginAccess = res.loginAccess;
        showToast('Hak akses halaman login & kartu pintas disimpan.');
      })
      .withFailureHandler(function (e) {
        showToast((e && e.message) || 'Gagal menyimpan pengaturan.');
      })
      .saveLoginAccessSettings(cfg);
  };
})();
