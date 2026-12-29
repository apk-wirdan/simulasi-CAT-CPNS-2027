-- Simulasi CAT CPNS 2027 — skema PostgreSQL (Supabase)
-- Semua tabel mengaktifkan RLS TANPA policy: browser tidak bisa membaca apa pun secara
-- langsung (kunci jawaban aman). Akses hanya lewat Edge Function "api" (service_role).

create table public.pengaturan (
  kunci text primary key,
  nilai jsonb not null
);

create table public.soal (
  id_soal           text primary key,
  tab               text not null,              -- mis. TWK_Nasionalisme
  subtes            text not null check (subtes in ('TWK', 'TIU', 'TKP')),
  sub_materi        text not null,
  topik             text not null default '',
  referensi_tren    text not null default '',
  tingkat_kesulitan text not null default '',
  pertanyaan        text not null check (pertanyaan <> ''),
  gambar_soal       text not null default '',   -- path Firebase Storage, mis. soal/TIU-FAN-001.svg
  opsi_a text not null default '',
  opsi_b text not null default '',
  opsi_c text not null default '',
  opsi_d text not null default '',
  opsi_e text not null default '',
  kunci  text not null check (kunci in ('A', 'B', 'C', 'D', 'E')),
  skor_a smallint not null default 0 check (skor_a between 0 and 5),
  skor_b smallint not null default 0 check (skor_b between 0 and 5),
  skor_c smallint not null default 0 check (skor_c between 0 and 5),
  skor_d smallint not null default 0 check (skor_d between 0 and 5),
  skor_e smallint not null default 0 check (skor_e between 0 and 5),
  pembahasan text not null default '',
  aktif      boolean not null default true,     -- false = tidak ikut diacak
  diperbarui timestamptz not null default now()
);
create index soal_subtes_tab_idx on public.soal (subtes, tab) where aktif;

create table public.akun_ujicoba (
  id            text primary key,
  username      text not null unique check (username = lower(username)),
  password      text not null,                  -- akun demo; memang ditampilkan ke publik/admin
  nama          text not null,
  formasi       text not null default 'UMUM',
  mode          text not null default 'TRIAL',
  durasi_menit  integer not null default 0 check (durasi_menit >= 0),
  batas_pakai   integer not null default 0 check (batas_pakai >= 0),
  terpakai      integer not null default 0,
  aktif         boolean not null default true,
  tampil_publik boolean not null default true,
  dibuat        timestamptz not null default now()
);

create table public.token_ujian (
  token          text primary key check (token = upper(token)),
  nama_sesi      text not null,
  aktif          boolean not null default true,
  berlaku_hingga timestamptz,
  kuota          integer not null default 0 check (kuota >= 0),
  terpakai       integer not null default 0,
  dibuat         timestamptz not null default now()
);

create table public.pendaftar (
  id            text primary key,
  firebase_uid  text not null,                  -- password dikelola Firebase Authentication
  phone         text not null,
  nama          text not null,
  formasi       text not null,
  mode          text not null,
  nominal       integer not null,
  metode_bayar  text not null,
  pengirim_ref  text not null default '-',
  bukti_path    text not null default '',       -- path Firebase Storage, mis. bukti/<uid>/<file>.jpg
  status        text not null default 'MENUNGGU' check (status in ('MENUNGGU', 'AKTIF', 'DITOLAK')),
  nomor_peserta text not null,
  catatan       text not null default '',
  dibuat        timestamptz not null default now()
);
create unique index pendaftar_phone_uniq on public.pendaftar (phone) where status <> 'DITOLAK';
create index pendaftar_uid_idx on public.pendaftar (firebase_uid, dibuat desc);

create table public.sesi_ujian (
  id            uuid primary key default gen_random_uuid(),
  firebase_uid  text not null,
  nomor_peserta text not null,
  nama          text not null,
  formasi       text not null,
  mode          text not null,
  token         text not null,
  question_ids  text[] not null,
  jawaban       jsonb not null default '{}',
  durasi_detik  integer not null,
  sisa_detik    integer not null,
  status        text not null default 'UJIAN' check (status in ('UJIAN', 'SELESAI')),
  dijawab       integer not null default 0,
  skor_twk      integer not null default 0,
  skor_tiu      integer not null default 0,
  skor_tkp      integer not null default 0,
  pg_live       text not null,
  mulai         timestamptz not null default now(),
  diperbarui    timestamptz not null default now()
);

create table public.hasil_ujian (
  id            text primary key,
  sesi_id       uuid unique,                    -- mencegah nilai ganda bila tombol kirim terulang
  firebase_uid  text,
  waktu_selesai timestamptz not null default now(),
  nomor_peserta text not null,
  nama          text not null,
  formasi       text not null,
  mode          text not null,
  token         text not null,
  durasi_detik  integer not null,
  skor_twk      integer not null,
  skor_tiu      integer not null,
  skor_tkp      integer not null,
  total         integer generated always as (skor_twk + skor_tiu + skor_tkp) stored,
  lulus         boolean not null,
  dijawab       integer not null,
  kosong        integer not null,
  question_ids  text[] not null,
  jawaban       jsonb not null
);

alter table public.pengaturan   enable row level security;
alter table public.soal         enable row level security;
alter table public.akun_ujicoba enable row level security;
alter table public.token_ujian  enable row level security;
alter table public.pendaftar    enable row level security;
alter table public.sesi_ujian   enable row level security;
alter table public.hasil_ujian  enable row level security;

revoke all on public.pengaturan, public.soal, public.akun_ujicoba, public.token_ujian,
  public.pendaftar, public.sesi_ujian, public.hasil_ujian from anon, authenticated;
grant all on public.pengaturan, public.soal, public.akun_ujicoba, public.token_ujian,
  public.pendaftar, public.sesi_ujian, public.hasil_ujian to service_role;
