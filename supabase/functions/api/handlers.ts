import { createClient } from "@supabase/supabase-js";
import type { User } from "./auth.ts";
import {
  AppError,
  DEFAULT_ACCESS,
  DEFAULT_ANNOUNCEMENT,
  evaluasiPG,
  FORMASI,
  formasiKey,
  MODE,
  modeKey,
  PAYMENT_CONFIG,
  type Skor,
  type Subtes,
} from "./config.ts";

// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;

// Kunci API baru (sb_secret_...) diutamakan; kunci service_role lama sebagai cadangan.
const secretKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(Deno.env.get("SUPABASE_URL")!, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/* ==================== UTILITAS ==================== */

// P0001 = pesan "raise exception" dari fungsi SQL kita; aman ditampilkan ke pengguna.
// deno-lint-ignore no-explicit-any
async function q(p: PromiseLike<{ data: any; error: any }>): Promise<any> {
  const { data, error } = await p;
  if (error) {
    if (error.code === "P0001") throw new AppError(error.message);
    throw Object.assign(new Error(`${error.code}: ${error.message}`), { code: error.code });
  }
  return data;
}

// PostgREST membatasi 1000 baris per permintaan, jadi ambil bertahap.
async function semua(tabel: string, kolom: string, urut = "id"): Promise<Obj[]> {
  const out: Obj[] = [];
  for (let i = 0;; i += 1000) {
    const rows = await q(db.from(tabel).select(kolom).order(urut).range(i, i + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const nat = (v: unknown, max = 1_000_000) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
const pad = (n: number) => String(n).padStart(2, "0");

const wib = (d: string | Date) =>
  new Date(new Date(d).getTime() + 7 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
const stempel = () => wib(new Date()).replace(/\D/g, ""); // yyyyMMddHHmmss
const acak3 = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 900 + 100);

const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(pad).join(":");
};

function gambarUrl(v: string) {
  if (!v.startsWith("soal/")) return v;
  const host = Deno.env.get("FIREBASE_STORAGE_URL") ?? "https://firebasestorage.googleapis.com";
  return `${host}/v0/b/${Deno.env.get("FIREBASE_STORAGE_BUCKET")}/o/${encodeURIComponent(v)}?alt=media`;
}
const opsiUrl = (o: Record<string, string>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, gambarUrl(v)]));

/* ==================== LOG AKTIVITAS ==================== */

// Gagal mencatat log tidak boleh mengganggu ujian peserta.
async function catat(
  user: User,
  jenis: "DAFTAR" | "MULAI" | "SELESAI" | "GAGAL",
  d: { nama?: unknown; identitas?: unknown; akses?: string; keterangan?: string },
) {
  try {
    await q(db.from("log_aktivitas").insert({
      firebase_uid: user.uid,
      jenis,
      nama: str(d.nama, 100).toUpperCase() || "-",
      identitas: str(d.identitas, 60) || "-",
      akses: d.akses || "-",
      keterangan: str(d.keterangan, 300),
    }));
  } catch (e) {
    console.error("Log aktivitas gagal dicatat:", e);
  }
}

// Mencatat percobaan masuk/daftar yang ditolak. Password tidak pernah ikut dicatat.
function denganLogGagal(akses: string, fn: (user: User, a: Obj) => Promise<unknown>) {
  return async (user: User, a: Obj) => {
    try {
      return await fn(user, a);
    } catch (e) {
      if (e instanceof AppError) {
        const identitas = a.username || a.nomorPeserta || user.email.split("@")[0];
        await catat(user, "GAGAL", { nama: a.nama, identitas, akses, keterangan: e.message });
      }
      throw e;
    }
  };
}

/* ==================== PENGATURAN ==================== */

async function getSettings() {
  const rows: Obj[] = await q(db.from("pengaturan").select("*"));
  const m = Object.fromEntries(rows.map((r) => [r.kunci, r.nilai]));
  return {
    requireToken: m.requireToken !== false,
    loginAccess: { ...DEFAULT_ACCESS, ...m.loginAccess } as typeof DEFAULT_ACCESS,
    announcement: { ...DEFAULT_ANNOUNCEMENT, ...m.announcement },
    pricing: { STANDAR: MODE.STANDAR.harga, CEPAT: MODE.CEPAT.harga, ...m.pricing } as Record<string, number>,
  };
}
const saveSetting = (kunci: string, nilai: unknown) => q(db.from("pengaturan").upsert({ kunci, nilai }));

async function requireAccess(key: keyof typeof DEFAULT_ACCESS, msg: string) {
  const s = await getSettings();
  if (!s.loginAccess[key]) throw new AppError(msg);
  return s;
}

/* ==================== PUBLIK ==================== */

async function getInitialInfo() {
  const [s, bankSummary, trials] = await Promise.all([
    getSettings(),
    q(db.rpc("ringkasan_bank")),
    semua("akun_ujicoba", "*"),
  ]);
  const showCards = s.loginAccess.showTrial && s.loginAccess.showTrialCards;
  return {
    ...s,
    payment: PAYMENT_CONFIG,
    bankSummary,
    publicTrials: !showCards ? [] : trials
      .filter((a) => a.aktif && a.tampil_publik && (a.batas_pakai === 0 || a.terpakai < a.batas_pakai))
      .map((a) => ({
        username: a.username,
        password: a.password,
        modeLabel: MODE[modeKey(a.mode, "TRIAL")].label,
        durasiMenit: a.durasi_menit || MODE[modeKey(a.mode, "TRIAL")].durasi ||
          FORMASI[formasiKey(a.formasi)].durasiMenit,
      })),
    formasiList: Object.entries(FORMASI).map(([kode, f]) => ({ kode, ...f })),
    modeList: ["STANDAR", "CEPAT"].map((kode) => ({ kode, ...MODE[kode], harga: s.pricing[kode] })),
  };
}

export const publicFns: Record<string, () => Promise<unknown>> = { getInitialInfo };

/* ==================== MASUK & MULAI UJIAN ==================== */

const pgLive = (mode: string, formasi: string, s: Skor) =>
  mode === "STANDAR"
    ? (evaluasiPG(formasi, s).isLulus ? "MEMENUHI PG" : "BELUM PG")
    : (mode === "TRIAL" ? "UJI COBA" : "LATIHAN");

function pesertaDari(r: Obj) {
  return {
    nama: r.nama,
    nomorPeserta: r.nomor_peserta,
    formasi: r.formasi,
    formasiLabel: FORMASI[formasiKey(r.formasi)].label,
    mode: r.mode,
    modeLabel: MODE[modeKey(r.mode)].label,
    token: r.token,
  };
}

async function mulaiUjian(user: User, cfg: {
  nama: string;
  nomorPeserta: string;
  formasi: unknown;
  mode: unknown;
  token: string;
  durasiMenit?: number;
}) {
  const formasi = formasiKey(cfg.formasi);
  const mode = modeKey(cfg.mode);
  const durasiMenit = cfg.durasiMenit || MODE[mode].durasi || FORMASI[formasi].durasiMenit;

  const parts: Obj[][] = await Promise.all(
    (["TWK", "TIU", "TKP"] as Subtes[]).map((s) =>
      q(db.rpc("acak_soal", { p_subtes: s, p_jumlah: MODE[mode].kuota[s] }))
    ),
  );
  const list = parts.flat();
  if (!list.length) throw new AppError("Bank soal kosong. Jalankan impor bank soal terlebih dahulu.");

  const sesi = await q(
    db.from("sesi_ujian").insert({
      firebase_uid: user.uid,
      nama: cfg.nama,
      nomor_peserta: cfg.nomorPeserta,
      formasi,
      mode,
      token: cfg.token,
      question_ids: list.map((s) => s.id_soal),
      durasi_detik: durasiMenit * 60,
      sisa_detik: durasiMenit * 60,
      pg_live: pgLive(mode, formasi, { TWK: 0, TIU: 0, TKP: 0 }),
    }).select().single(),
  );

  await catat(user, "MULAI", {
    nama: sesi.nama,
    identitas: sesi.nomor_peserta,
    akses: sesi.token,
    keterangan: `${MODE[mode].label}, ${durasiMenit} menit`,
  });

  return {
    sessionId: sesi.id,
    peserta: pesertaDari(sesi),
    durasiMenit,
    durasiDetik: durasiMenit * 60,
    passingGrade: FORMASI[formasi].pg,
    totalSoal: list.length,
    questions: list.map((s, i) => ({
      ...s,
      nomor: i + 1,
      gambar_soal: gambarUrl(s.gambar_soal),
      opsi: opsiUrl(s.opsi),
    })),
  };
}

async function loginTrialAccount(user: User, a: Obj) {
  await requireAccess("showTrial", "Akses Uji Coba Gratis sedang dinonaktifkan oleh Admin.");
  const username = str(a.username).toLowerCase();
  const password = str(a.password);
  if (!username || !password) throw new AppError("Masukkan Username dan Password uji coba.");
  const akun = await q(db.rpc("pakai_ujicoba", { p_username: username, p_password: password }));
  const kode = "TRIAL-" + username.toUpperCase();
  return mulaiUjian(user, {
    nama: str(a.nama, 100).toUpperCase() || akun.nama,
    nomorPeserta: `${kode}-${akun.terpakai}`,
    formasi: akun.formasi,
    mode: modeKey(akun.mode, "TRIAL"),
    durasiMenit: akun.durasi_menit,
    token: kode,
  });
}

async function generateExamPackage(user: User, a: Obj) {
  const s = await requireAccess("showToken", "Menu Masuk via Token Pengawas sedang dinonaktifkan oleh Admin.");
  const nama = str(a.nama, 100).toUpperCase();
  if (!nama) throw new AppError("Isi Nama Lengkap peserta.");
  let token = str(a.token, 50).toUpperCase();
  if (s.requireToken) {
    if (!token) throw new AppError("Token akses wajib diisi.");
    token = await q(db.rpc("pakai_token", { p_token: token }));
  }
  return mulaiUjian(user, {
    nama,
    nomorPeserta: str(a.nomorPeserta, 50) || stempel(),
    formasi: a.formasi,
    mode: a.mode === "CEPAT" ? "CEPAT" : "STANDAR",
    token: token || "TERBUKA",
  });
}

/* ==================== PENDAFTARAN ==================== */

// Nomor HP diambil dari akun Firebase yang sudah terverifikasi (<nomor>@...), bukan dari isian form,
// supaya seseorang tidak bisa mendaftar atas nama nomor akun lain.
function phoneDari(user: User) {
  const m = user.email.match(/^(\d{9,15})@/);
  if (!m) throw new AppError("Nomor HP / WhatsApp tidak valid.");
  return m[1];
}

async function registerPeserta(user: User, a: Obj) {
  const s = await requireAccess("showDaftar", "Pendaftaran akun baru sedang ditutup oleh Admin.");
  const phone = phoneDari(user);
  const nama = str(a.nama, 100).toUpperCase();
  const ref = str(a.pengirimRef);
  const bukti = str(a.buktiPath, 300);
  const mode = a.mode === "CEPAT" ? "CEPAT" : "STANDAR";
  const nominal = s.pricing[mode];

  if (!nama) throw new AppError("Nama lengkap wajib diisi.");
  if (bukti && !bukti.startsWith(`bukti/${user.uid}/`)) throw new AppError("Berkas bukti bayar tidak valid.");
  if (nominal > 0 && !ref && !bukti) {
    throw new AppError("Isi nama pengirim/referensi atau unggah bukti bayar.");
  }

  const ts = stempel();
  const id = `REG-${ts.slice(2)}-${acak3()}`;
  try {
    await q(db.from("pendaftar").insert({
      id,
      firebase_uid: user.uid,
      phone,
      nama,
      formasi: formasiKey(a.formasi),
      mode,
      nominal,
      metode_bayar: str(a.metodeBayar) || "QRIS GoPay (Aplikasi Wirdan)",
      pengirim_ref: ref || "-",
      bukti_path: bukti,
      nomor_peserta: ts + acak3(),
    }));
  } catch (e) {
    if ((e as Obj).code === "23505") {
      throw new AppError(`Nomor HP ${phone} sudah terdaftar. Silakan masuk lewat menu Login Peserta.`);
    }
    throw e;
  }
  await catat(user, "DAFTAR", {
    nama,
    identitas: phone,
    akses: "Pendaftaran",
    keterangan: `${id}, ${MODE[mode].label}, Rp${nominal.toLocaleString("id-ID")}`,
  });
  return { ok: true, regId: id, nama, phone, paketLabel: MODE[mode].label, nominal };
}

async function loginRegisteredPeserta(user: User) {
  await requireAccess("showAkun", "Menu Login Akun Peserta sedang dinonaktifkan oleh Admin.");
  const r = await q(
    db.from("pendaftar").select().eq("firebase_uid", user.uid)
      .order("dibuat", { ascending: false }).limit(1).maybeSingle(),
  );
  if (!r) throw new AppError("Akun belum terdaftar. Selesaikan pendaftaran lewat menu Daftar Akun Baru.");
  if (r.status === "MENUNGGU") {
    throw new AppError(
      `Akun menunggu verifikasi transfer Rp${r.nominal.toLocaleString("id-ID")}. ` +
        `Hubungi WA ${PAYMENT_CONFIG.gopayNumber} a.n. ${PAYMENT_CONFIG.gopayName}.`,
    );
  }
  if (r.status === "DITOLAK") {
    throw new AppError(`Pendaftaran ditolak (${r.catatan || "bukti tidak sesuai"}). Anda dapat mendaftar ulang.`);
  }
  return mulaiUjian(user, {
    nama: r.nama,
    nomorPeserta: r.nomor_peserta,
    formasi: r.formasi,
    mode: r.mode,
    token: "AKUN-" + r.mode,
  });
}

/* ==================== JAWABAN & PENILAIAN ==================== */

function jawabanSah(ids: string[], raw: unknown) {
  const src = (raw && typeof raw === "object" ? raw : {}) as Obj;
  const out: Record<string, string> = {};
  for (const id of ids) {
    const v = Object.hasOwn(src, id) ? String(src[id]).toUpperCase() : "";
    if (/^[A-E]$/.test(v)) out[id] = v;
  }
  return out;
}

async function sesiMilik(user: User, id: unknown) {
  const sid = str(id, 40);
  if (!/^[0-9a-f-]{36}$/i.test(sid)) throw new AppError("Sesi ujian tidak valid.");
  return await q(db.from("sesi_ujian").select().eq("id", sid).eq("firebase_uid", user.uid).maybeSingle());
}

const hitung = (ids: string[], jawaban: Obj) => q(db.rpc("hitung_skor", { p_ids: ids, p_jawaban: jawaban }));

async function syncLiveProgress(user: User, a: Obj) {
  const s = await sesiMilik(user, a.sessionId);
  if (!s || s.status !== "UJIAN") return { ok: false };
  const jawaban = jawabanSah(s.question_ids, a.answers);
  const n = await hitung(s.question_ids, jawaban);
  await q(
    db.from("sesi_ujian").update({
      jawaban,
      dijawab: n.dijawab,
      skor_twk: n.skor.TWK,
      skor_tiu: n.skor.TIU,
      skor_tkp: n.skor.TKP,
      sisa_detik: nat(a.remainingSec, s.durasi_detik),
      pg_live: pgLive(s.mode, s.formasi, n.skor),
      diperbarui: new Date().toISOString(),
    }).eq("id", s.id).eq("status", "UJIAN"),
  );
  return { ok: true };
}

function ringkasHasil(h: Obj, jumlah: Skor) {
  const skor: Skor = { TWK: h.skor_twk, TIU: h.skor_tiu, TKP: h.skor_tkp };
  const maks: Skor = { TWK: jumlah.TWK * 5, TIU: jumlah.TIU * 5, TKP: jumlah.TKP * 5 };
  const formasi = formasiKey(h.formasi);
  return {
    examId: h.id,
    waktuSelesai: wib(h.waktu_selesai),
    peserta: pesertaDari(h),
    durasiTerpakaiStr: clock(h.durasi_detik),
    skorSubtes: skor,
    maksSubtes: maks,
    jumlahSubtes: jumlah,
    totalSkor: h.total,
    totalMaks: maks.TWK + maks.TIU + maks.TKP,
    totalDijawab: h.dijawab,
    totalKosong: h.kosong,
    totalSoal: h.question_ids.length,
    passingGrade: FORMASI[formasi].pg,
    evaluasiPG: { isStandar: h.mode === "STANDAR", ...evaluasiPG(formasi, skor) },
  };
}

// Peserta hanya menerima nilai & status; kunci dan pembahasan khusus Admin.
async function submitExam(user: User, a: Obj) {
  const s = await sesiMilik(user, a.sessionId);
  const lama = await q(
    db.from("hasil_ujian").select().eq("sesi_id", str(a.sessionId, 40)).eq("firebase_uid", user.uid).maybeSingle(),
  );
  if (lama) return ringkasHasil(lama, (await hitung(lama.question_ids, lama.jawaban)).jumlah);
  if (!s) throw new AppError("Sesi ujian tidak ditemukan atau bukan milik akun ini.");

  const jawaban = jawabanSah(s.question_ids, a.answers);
  const n = await hitung(s.question_ids, jawaban);
  const lulus = evaluasiPG(s.formasi, n.skor).isLulus;
  const terpakai = Math.round((Date.now() - Date.parse(s.mulai)) / 1000);

  let hasil: Obj;
  try {
    hasil = await q(
      db.from("hasil_ujian").insert({
        id: `EXM-${stempel().slice(2)}-${acak3()}`,
        sesi_id: s.id,
        firebase_uid: user.uid,
        nomor_peserta: s.nomor_peserta,
        nama: s.nama,
        formasi: s.formasi,
        mode: s.mode,
        token: s.token,
        durasi_detik: Math.min(s.durasi_detik, Math.max(1, terpakai)),
        skor_twk: n.skor.TWK,
        skor_tiu: n.skor.TIU,
        skor_tkp: n.skor.TKP,
        lulus,
        dijawab: n.dijawab,
        kosong: n.kosong,
        question_ids: s.question_ids,
        jawaban,
      }).select().single(),
    );
    await catat(user, "SELESAI", {
      nama: s.nama,
      identitas: s.nomor_peserta,
      akses: s.token,
      keterangan: `Skor ${hasil.total}, ${lulus ? "lulus" : "tidak lulus"} passing grade, durasi ${clock(hasil.durasi_detik)}`,
    });
  } catch (e) {
    if ((e as Obj).code !== "23505") throw e;
    // Dua permintaan kirim bersamaan: pakai hasil yang lebih dulu tersimpan.
    hasil = await q(db.from("hasil_ujian").select().eq("sesi_id", s.id).single());
  }

  await q(
    db.from("sesi_ujian").update({
      status: "SELESAI",
      jawaban: hasil.jawaban,
      dijawab: hasil.dijawab,
      skor_twk: hasil.skor_twk,
      skor_tiu: hasil.skor_tiu,
      skor_tkp: hasil.skor_tkp,
      sisa_detik: 0,
      pg_live: hasil.lulus ? "LULUS PG" : "TIDAK LULUS",
      diperbarui: new Date().toISOString(),
    }).eq("id", s.id),
  );
  return ringkasHasil(hasil, n.jumlah);
}

export const userFns: Record<string, (user: User, arg: Obj) => Promise<unknown>> = {
  loginTrialAccount: denganLogGagal("Uji coba", loginTrialAccount),
  generateExamPackage: denganLogGagal("Token", generateExamPackage),
  registerPeserta: denganLogGagal("Pendaftaran", registerPeserta),
  loginRegisteredPeserta: denganLogGagal("Akun peserta", loginRegisteredPeserta),
  syncLiveProgress,
  submitExam,
};

/* ==================== ADMIN ==================== */

const terbaru = (a: Obj, b: Obj) => Date.parse(b.dibuat) - Date.parse(a.dibuat);

async function listRegs() {
  return (await semua("pendaftar", "*")).sort(terbaru).map((r) => ({
    regId: r.id,
    waktuDaftar: wib(r.dibuat),
    phone: r.phone,
    nama: r.nama,
    formasi: FORMASI[formasiKey(r.formasi)].label,
    paketLabel: MODE[modeKey(r.mode)].label,
    nominal: r.nominal,
    metodeBayar: r.metode_bayar,
    pengirimRef: r.pengirim_ref,
    buktiPath: r.bukti_path,
    status: r.status,
  }));
}

async function listTrials() {
  return (await semua("akun_ujicoba", "*")).sort((a, b) => terbaru(b, a)).map((a) => {
    const modeK = modeKey(a.mode, "TRIAL");
    const formasiK = formasiKey(a.formasi);
    return {
      trialId: a.id,
      username: a.username,
      password: a.password,
      nama: a.nama,
      formasiKey: formasiK,
      formasiLabel: FORMASI[formasiK].label,
      modeKey: modeK,
      modeLabel: MODE[modeK].label,
      durasiMenit: a.durasi_menit,
      batasPakai: a.batas_pakai,
      terpakai: a.terpakai,
      status: a.aktif ? "AKTIF" : "NONAKTIF",
      tampilPublik: a.tampil_publik,
    };
  });
}

async function listTokens() {
  return (await semua("token_ujian", "*", "token")).sort(terbaru).map((t) => ({
    token: t.token,
    namaSesi: t.nama_sesi,
    status: t.aktif ? "AKTIF" : "NONAKTIF",
    berlakuHingga: t.berlaku_hingga ? wib(t.berlaku_hingga).slice(0, 16) : "Tanpa Batas",
    isExpired: Boolean(t.berlaku_hingga && Date.parse(t.berlaku_hingga) < Date.now()),
    kuota: t.kuota,
    terpakai: t.terpakai,
  }));
}

async function listLogs() {
  const rows: Obj[] = await q(db.from("log_aktivitas").select().order("id", { ascending: false }).limit(500));
  return rows.map(({ firebase_uid: _, ...r }) => ({ ...r, waktu: wib(r.waktu) }));
}

// Hanya menghapus sampai log terakhir yang dilihat Admin; log yang baru masuk tetap ada.
async function clearActivityLogs(a: Obj) {
  const sampai = Number(a.sampaiId);
  if (!Number.isSafeInteger(sampai) || sampai < 1) throw new AppError("Tidak ada log yang dapat dibersihkan.");
  await q(db.from("log_aktivitas").delete().lte("id", sampai));
  return { ok: true, logs: await listLogs() };
}

async function getAdminDashboardData() {
  const [s, sesi, hasil, registrations, trials, tokens, logs] = await Promise.all([
    getSettings(),
    semua(
      "sesi_ujian",
      "id,nomor_peserta,nama,formasi,mode,token,question_ids,sisa_detik,status,dijawab,skor_twk,skor_tiu,skor_tkp,pg_live,diperbarui",
    ),
    semua(
      "hasil_ujian",
      "id,waktu_selesai,nomor_peserta,nama,formasi,token,durasi_detik,skor_twk,skor_tiu,skor_tkp,total,lulus",
    ),
    listRegs(),
    listTrials(),
    listTokens(),
    listLogs(),
  ]);

  const liveRows = sesi.map((r) => ({
    waktuUpdate: wib(r.diperbarui),
    isIdle: r.status === "UJIAN" && Date.now() - Date.parse(r.diperbarui) > 120_000,
    nomorPeserta: r.nomor_peserta,
    nama: r.nama,
    formasi: FORMASI[formasiKey(r.formasi)].label,
    token: r.token,
    status: r.status,
    dijawab: r.dijawab,
    totalSoal: r.question_ids.length,
    twk: r.skor_twk,
    tiu: r.skor_tiu,
    tkp: r.skor_tkp,
    total: r.skor_twk + r.skor_tiu + r.skor_tkp,
    sisaWaktu: clock(r.sisa_detik),
    statusPg: r.pg_live,
  })).sort((a, b) =>
    a.status !== b.status ? (a.status === "UJIAN" ? -1 : 1) : (b.total - a.total) || (b.dijawab - a.dijawab)
  );

  // Tie-breaker CAT BKN: Lulus PG -> Total -> TKP -> TIU -> TWK -> durasi tercepat
  const leaderboard = hasil.sort((a, b) =>
    (Number(b.lulus) - Number(a.lulus)) || (b.total - a.total) || (b.skor_tkp - a.skor_tkp) ||
    (b.skor_tiu - a.skor_tiu) || (b.skor_twk - a.skor_twk) || (a.durasi_detik - b.durasi_detik)
  ).map((r) => ({
    examId: r.id,
    waktuSelesai: wib(r.waktu_selesai),
    nomorPeserta: r.nomor_peserta,
    nama: r.nama,
    formasi: FORMASI[formasiKey(r.formasi)].label,
    durasi: clock(r.durasi_detik),
    twk: r.skor_twk,
    tiu: r.skor_tiu,
    tkp: r.skor_tkp,
    total: r.total,
    status: r.lulus ? "LULUS PASSING GRADE" : "TIDAK LULUS PASSING GRADE",
    isPass: r.lulus,
    token: r.token,
  }));

  return {
    serverTimeWib: wib(new Date()).slice(11) + " WIB",
    ...s,
    liveRows,
    leaderboard,
    registrations,
    trials,
    tokens,
    logs,
  };
}

async function getAdminExamDetail(a: Obj) {
  const h = await q(db.from("hasil_ujian").select().eq("id", str(a.examId, 60)).maybeSingle());
  if (!h) throw new AppError(`Rincian untuk ID "${str(a.examId, 60)}" tidak ditemukan.`);
  const soal: Obj[] = await q(db.from("soal").select().in("id_soal", h.question_ids));
  const map = new Map(soal.map((s) => [s.id_soal, s]));
  const jumlah: Skor = { TWK: 0, TIU: 0, TKP: 0 };
  const materi = new Map<string, Obj>();
  const reviewList: Obj[] = [];

  h.question_ids.forEach((id: string, i: number) => {
    const s = map.get(id);
    if (!s) return;
    const jwb: string = h.jawaban[id] ?? "";
    const skorOpsi: Obj = { A: s.skor_a, B: s.skor_b, C: s.skor_c, D: s.skor_d, E: s.skor_e };
    const skor = jwb ? skorOpsi[jwb] : 0;
    jumlah[s.subtes as Subtes]++;
    const k = s.subtes + "|" + s.sub_materi;
    const m = materi.get(k) ??
      { subtes: s.subtes, sub_materi: s.sub_materi, jumlah: 0, skor: 0, skorMaks: 0, persentase: 0 };
    m.jumlah++;
    m.skor += skor;
    m.skorMaks += 5;
    m.persentase = Math.round((m.skor / m.skorMaks) * 100);
    materi.set(k, m);
    reviewList.push({
      nomor: i + 1,
      id_soal: id,
      subtes: s.subtes,
      sub_materi: s.sub_materi,
      pertanyaan: s.pertanyaan,
      gambar_soal: gambarUrl(s.gambar_soal),
      opsi: opsiUrl({ A: s.opsi_a, B: s.opsi_b, C: s.opsi_c, D: s.opsi_d, E: s.opsi_e }),
      jawabanPeserta: jwb || "-",
      kunciJawaban: s.kunci,
      skorOpsi,
      skorDiperoleh: skor,
      pembahasan: s.pembahasan,
    });
  });
  return { ...ringkasHasil(h, jumlah), analitikSubMateri: [...materi.values()], reviewList };
}

async function clearFinishedLiveSessions() {
  await q(db.from("sesi_ujian").delete().eq("status", "SELESAI"));
  await q(
    db.from("sesi_ujian").delete().lt("diperbarui", new Date(Date.now() - 4 * 3600_000).toISOString()),
  );
  return { ok: true };
}

async function updateRegistrationStatus(a: Obj) {
  const status = str(a.status).toUpperCase();
  if (!["AKTIF", "DITOLAK", "MENUNGGU"].includes(status)) throw new AppError("Status tidak dikenal.");
  try {
    await q(db.from("pendaftar").update({ status, catatan: str(a.catatan, 500) }).eq("id", str(a.regId)));
  } catch (e) {
    if ((e as Obj).code === "23505") {
      throw new AppError("Nomor HP ini sudah punya pendaftaran lain yang masih berlaku. Tolak dulu yang lain.");
    }
    throw e;
  }
  return { ok: true, registrations: await listRegs() };
}

async function saveTrialAccount(a: Obj) {
  const id = str(a.trialId);
  const username = str(a.username, 50).toLowerCase().replace(/[^a-z0-9._-]/g, "");
  const password = str(a.password, 50);
  if (username.length < 3) throw new AppError("Username minimal 3 karakter.");
  if (password.length < 4) throw new AppError("Password minimal 4 karakter.");
  const row = {
    username,
    password,
    nama: (str(a.nama, 100) || "PESERTA UJI COBA " + username).toUpperCase(),
    formasi: formasiKey(a.formasi),
    mode: modeKey(a.mode, "TRIAL"),
    durasi_menit: nat(a.durasiMenit, 600),
    batas_pakai: nat(a.batasPakai),
    tampil_publik: Boolean(a.tampilPublik),
  };
  try {
    if (id) await q(db.from("akun_ujicoba").update(row).eq("id", id));
    else await q(db.from("akun_ujicoba").insert({ id: `TRL-${stempel().slice(2)}${acak3()}`, ...row }));
  } catch (e) {
    if ((e as Obj).code === "23505") throw new AppError(`Username "${username}" sudah dipakai.`);
    throw e;
  }
  return { ok: true, trials: await listTrials() };
}

async function toggleTrialAccountStatus(a: Obj) {
  const r = await q(db.from("akun_ujicoba").select("aktif").eq("id", str(a.trialId)).maybeSingle());
  if (r) await q(db.from("akun_ujicoba").update({ aktif: !r.aktif }).eq("id", str(a.trialId)));
  return { ok: true, trials: await listTrials() };
}

async function resetTrialAccountUsage(a: Obj) {
  await q(db.from("akun_ujicoba").update({ terpakai: 0 }).eq("id", str(a.trialId)));
  return { ok: true, trials: await listTrials() };
}

async function deleteTrialAccount(a: Obj) {
  await q(db.from("akun_ujicoba").delete().eq("id", str(a.trialId)));
  return { ok: true, trials: await listTrials() };
}

async function createAccessToken(a: Obj) {
  let token = str(a.token, 40).toUpperCase().replace(/[^A-Z0-9-]/g, "");
  if (!token) {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 huruf: modulo tidak bias
    token = "CAT-" + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => abc[b % 32]).join("");
  }
  const jam = Math.min(87600, Math.max(0, Number(a.durasiJam) || 0));
  try {
    await q(db.from("token_ujian").insert({
      token,
      nama_sesi: str(a.namaSesi, 100) || "Sesi CAT",
      berlaku_hingga: jam > 0 ? new Date(Date.now() + jam * 3600_000).toISOString() : null,
      kuota: nat(a.kuota),
    }));
  } catch (e) {
    if ((e as Obj).code === "23505") throw new AppError(`Token "${token}" sudah ada.`);
    throw e;
  }
  return { ok: true, token, tokens: await listTokens() };
}

async function toggleAccessTokenStatus(a: Obj) {
  const r = await q(db.from("token_ujian").select("aktif").eq("token", str(a.token)).maybeSingle());
  if (r) await q(db.from("token_ujian").update({ aktif: !r.aktif }).eq("token", str(a.token)));
  return { ok: true, tokens: await listTokens() };
}

async function deleteAccessToken(a: Obj) {
  await q(db.from("token_ujian").delete().eq("token", str(a.token)));
  return { ok: true, tokens: await listTokens() };
}

async function setTokenRequirement(a: Obj) {
  await saveSetting("requireToken", Boolean(a.required));
  return { requireToken: Boolean(a.required) };
}

async function saveLoginAccessSettings(a: Obj) {
  const loginAccess = Object.fromEntries(Object.keys(DEFAULT_ACCESS).map((k) => [k, Boolean(a[k])]));
  await saveSetting("loginAccess", loginAccess);
  return { ok: true, loginAccess };
}

async function saveAnnouncementSettings(a: Obj) {
  const announcement = {
    enabled: Boolean(a.enabled),
    text: str(a.text, 1000) || DEFAULT_ANNOUNCEMENT.text,
    speedSec: Math.max(8, Math.min(45, Number(a.speedSec) || 20)),
  };
  await saveSetting("announcement", announcement);
  return { ok: true, announcement };
}

async function savePricingSettings(a: Obj) {
  const harga = (v: unknown) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0) throw new AppError("Biaya harus berupa angka 0 atau lebih.");
    if (n > 10_000_000) throw new AppError("Biaya terlalu besar (maks. Rp10.000.000).");
    return n;
  };
  const pricing = { STANDAR: harga(a.STANDAR), CEPAT: harga(a.CEPAT) };
  await saveSetting("pricing", pricing);
  return { ok: true, pricing };
}

export const adminFns: Record<string, (arg: Obj) => Promise<unknown>> = {
  getAdminDashboardData,
  getAdminExamDetail,
  clearActivityLogs,
  clearFinishedLiveSessions,
  updateRegistrationStatus,
  saveTrialAccount,
  toggleTrialAccountStatus,
  resetTrialAccountUsage,
  deleteTrialAccount,
  createAccessToken,
  toggleAccessTokenStatus,
  deleteAccessToken,
  setTokenRequirement,
  saveLoginAccessSettings,
  saveAnnouncementSettings,
  savePricingSettings,
};
