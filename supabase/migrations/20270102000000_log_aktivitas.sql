-- Log aktivitas peserta, ditampilkan dan dibersihkan dari Panel Admin.
create table public.log_aktivitas (
  id           bigint generated always as identity primary key,
  waktu        timestamptz not null default now(),
  jenis        text not null check (jenis in ('DAFTAR', 'MULAI', 'SELESAI', 'GAGAL')),
  nama         text not null default '-',
  identitas    text not null default '-',       -- nomor HP / nomor peserta / username
  akses        text not null default '-',       -- akun, token, atau uji coba
  keterangan   text not null default '',
  firebase_uid text not null
);
alter table public.log_aktivitas enable row level security;
revoke all on public.log_aktivitas from anon, authenticated;
grant all on public.log_aktivitas to service_role;
