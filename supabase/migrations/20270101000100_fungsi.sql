-- Fungsi server. Hanya service_role (Edge Function) yang boleh menjalankannya.

create function public.ringkasan_bank() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'TWK', count(*) filter (where subtes = 'TWK'),
    'TIU', count(*) filter (where subtes = 'TIU'),
    'TKP', count(*) filter (where subtes = 'TKP'))
  from public.soal where aktif;
$$;

-- Acak merata per tab sub-materi. Hasil sengaja TIDAK memuat kunci, skor, maupun pembahasan.
create function public.acak_soal(p_subtes text, p_jumlah integer) returns jsonb
language sql volatile set search_path = '' as $$
  with urut as (
    select s.*, row_number() over (partition by s.tab order by random()) as rn
    from public.soal s where s.aktif and s.subtes = p_subtes
  ), terpilih as (
    select * from urut order by rn, random() limit p_jumlah
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id_soal', id_soal, 'subtes', subtes, 'sub_materi', sub_materi, 'topik', topik,
    'pertanyaan', pertanyaan, 'gambar_soal', gambar_soal,
    'opsi', jsonb_build_object('A', opsi_a, 'B', opsi_b, 'C', opsi_c, 'D', opsi_d, 'E', opsi_e)
  ) order by random()), '[]'::jsonb)
  from terpilih;
$$;

create function public.hitung_skor(p_ids text[], p_jawaban jsonb) returns jsonb
language sql stable set search_path = '' as $$
  with n as (
    select s.subtes, p_jawaban ->> s.id_soal as jwb,
      case p_jawaban ->> s.id_soal
        when 'A' then s.skor_a when 'B' then s.skor_b when 'C' then s.skor_c
        when 'D' then s.skor_d when 'E' then s.skor_e else 0 end as skor
    from public.soal s where s.id_soal = any (p_ids)
  )
  select jsonb_build_object(
    'skor', jsonb_build_object(
      'TWK', coalesce(sum(skor) filter (where subtes = 'TWK'), 0),
      'TIU', coalesce(sum(skor) filter (where subtes = 'TIU'), 0),
      'TKP', coalesce(sum(skor) filter (where subtes = 'TKP'), 0)),
    'jumlah', jsonb_build_object(
      'TWK', count(*) filter (where subtes = 'TWK'),
      'TIU', count(*) filter (where subtes = 'TIU'),
      'TKP', count(*) filter (where subtes = 'TKP')),
    'dijawab', count(jwb),
    'kosong', count(*) - count(jwb))
  from n;
$$;

-- Baris dikunci (for update) agar kuota tidak jebol saat banyak peserta masuk bersamaan.
create function public.pakai_token(p_token text) returns text
language plpgsql set search_path = '' as $$
declare t public.token_ujian;
begin
  select * into t from public.token_ujian where token = p_token for update;
  if not found then raise exception 'Token "%" tidak ditemukan.', p_token; end if;
  if not t.aktif then raise exception 'Token nonaktif.'; end if;
  if t.berlaku_hingga < now() then raise exception 'Token kedaluwarsa.'; end if;
  if t.kuota > 0 and t.terpakai >= t.kuota then raise exception 'Kuota token penuh.'; end if;
  update public.token_ujian set terpakai = terpakai + 1 where token = p_token;
  return t.token;
end $$;

create function public.pakai_ujicoba(p_username text, p_password text) returns jsonb
language plpgsql set search_path = '' as $$
declare a public.akun_ujicoba;
begin
  select * into a from public.akun_ujicoba where username = p_username for update;
  if not found then raise exception 'Username uji coba "%" tidak ditemukan.', p_username; end if;
  if a.password <> p_password then raise exception 'Password akun uji coba salah.'; end if;
  if not a.aktif then raise exception 'Akun uji coba "%" sedang nonaktif.', p_username; end if;
  if a.batas_pakai > 0 and a.terpakai >= a.batas_pakai then
    raise exception 'Kuota akun uji coba "%" sudah habis.', p_username;
  end if;
  update public.akun_ujicoba set terpakai = terpakai + 1 where id = a.id returning * into a;
  return to_jsonb(a) - 'password';
end $$;

revoke execute on function public.ringkasan_bank(), public.acak_soal(text, integer),
  public.hitung_skor(text[], jsonb), public.pakai_token(text), public.pakai_ujicoba(text, text)
  from public, anon, authenticated;
grant execute on function public.ringkasan_bank(), public.acak_soal(text, integer),
  public.hitung_skor(text[], jsonb), public.pakai_token(text), public.pakai_ujicoba(text, text)
  to service_role;
