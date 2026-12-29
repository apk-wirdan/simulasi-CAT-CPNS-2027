export class AppError extends Error {}

type PG = { TWK: number; TIU: number; TKP: number; TOTAL: number };

export const PAYMENT_CONFIG = {
  gopayNumber: "082281661514",
  gopayName: "Wira",
  qrisMerchant: "APLIKASI WIRDAN",
  qrisNmid: "ID1026645650015",
  waAdmin: "6282281661514",
};

export const FORMASI: Record<string, { label: string; durasiMenit: number; pg: PG }> = {
  UMUM: { label: "Formasi Umum", durasiMenit: 100, pg: { TWK: 65, TIU: 80, TKP: 166, TOTAL: 0 } },
  CUMLAUDE: { label: "Cumlaude / Diaspora", durasiMenit: 100, pg: { TWK: 0, TIU: 85, TKP: 0, TOTAL: 311 } },
  DISABILITAS: { label: "Penyandang Disabilitas", durasiMenit: 130, pg: { TWK: 0, TIU: 60, TKP: 0, TOTAL: 286 } },
  PAPUA: { label: "Putra/Putri Papua & 3T", durasiMenit: 100, pg: { TWK: 0, TIU: 60, TKP: 0, TOTAL: 286 } },
};

export const MODE: Record<
  string,
  { label: string; kuota: Record<Subtes, number>; durasi: number; harga: number }
> = {
  STANDAR: { label: "Simulasi Tes SKD (110 Soal)", kuota: { TWK: 30, TIU: 35, TKP: 45 }, durasi: 0, harga: 50000 },
  CEPAT: { label: "Latihan Cepat (30 Soal)", kuota: { TWK: 10, TIU: 10, TKP: 10 }, durasi: 30, harga: 30000 },
  TRIAL: { label: "Uji Coba Gratis (15 Soal)", kuota: { TWK: 5, TIU: 5, TKP: 5 }, durasi: 15, harga: 0 },
};

export type Subtes = "TWK" | "TIU" | "TKP";
export type Skor = Record<Subtes, number>;

export const DEFAULT_ACCESS = {
  showAkun: true,
  showTrial: true,
  showTrialCards: true,
  showToken: true,
  showDaftar: true,
  showAdmin: true,
};

export const DEFAULT_ANNOUNCEMENT = {
  enabled: true,
  text:
    "✦ Selamat Datang di Simulasi CAT CPNS 2027 Berbasis AI! • Tersedia Paket Simulasi Penuh (110 Soal), Latihan Cepat (30 Soal) & Uji Coba Gratis • Pastikan koneksi internet stabil sebelum memulai ujian ✦",
  speedSec: 20,
};

export const formasiKey = (k: unknown) => Object.hasOwn(FORMASI, String(k)) ? String(k) : "UMUM";
export const modeKey = (k: unknown, d = "STANDAR") => Object.hasOwn(MODE, String(k)) ? String(k) : d;

export function evaluasiPG(formasi: string, s: Skor) {
  const pg = FORMASI[formasi].pg;
  const total = s.TWK + s.TIU + s.TKP;
  const lulusTWK = s.TWK >= pg.TWK;
  const lulusTIU = s.TIU >= pg.TIU;
  const lulusTKP = s.TKP >= pg.TKP;
  const lulusTotal = total >= pg.TOTAL;
  const isLulus = lulusTWK && lulusTIU && lulusTKP && lulusTotal;
  return {
    lulusTWK,
    lulusTIU,
    lulusTKP,
    lulusTotal,
    isLulus,
    statusText: isLulus ? "LULUS PASSING GRADE" : "TIDAK LULUS PASSING GRADE",
  };
}
