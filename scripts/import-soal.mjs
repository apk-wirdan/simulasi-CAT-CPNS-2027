// Impor bank soal: data/bank-soal.xlsx -> gambar ke Firebase Storage, soal ke PostgreSQL Supabase.
// Aman dijalankan berulang: soal diperbarui berdasarkan id_soal, gambar yang sama tidak diunggah ulang,
// dan soal yang dihapus dari Excel dinonaktifkan (aktif = false).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import ExcelJS from 'exceljs';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';

const CEK_SAJA = process.argv.includes('--cek');
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const HURUF = ['a', 'b', 'c', 'd', 'e'];

const gambar = new Map(); // path Storage -> { isi, mime }
const galat = [];

function siapkanGambar(nilai, id, akhiran) {
  let isi, ext;
  if (/^<svg[\s\S]*<\/svg>$/i.test(nilai)) {
    if (!/\sxmlns=/.test(nilai)) nilai = nilai.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    isi = Buffer.from(nilai);
    ext = '.svg';
  } else if (/^[\w. -]+\.(svg|png|jpe?g|webp)$/i.test(nilai)) {
    if (!existsSync('data/gambar/' + nilai)) {
      galat.push(`${id}: file data/gambar/${nilai} tidak ditemukan`);
      return '';
    }
    isi = readFileSync('data/gambar/' + nilai);
    ext = extname(nilai).toLowerCase();
  } else {
    return nilai; // teks biasa atau URL https
  }
  const hash = createHash('sha256').update(isi).digest('hex').slice(0, 10);
  const path = `soal/${id}${akhiran}-${hash}${ext}`;
  gambar.set(path, { isi, mime: MIME[ext] });
  return path;
}

async function bacaExcel() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile('data/bank-soal.xlsx');
  const soal = new Map();
  for (const ws of wb.worksheets) {
    const subtes = ws.name.match(/^(TWK|TIU|TKP)_/)?.[1];
    if (!subtes) continue;
    const kolom = {};
    ws.getRow(1).eachCell((c, i) => { kolom[c.text.trim()] = i; });
    const hilang = ['id_soal', 'sub_materi', 'pertanyaan', 'gambar_soal', 'kunci_jawaban', 'pembahasan',
      ...HURUF.flatMap(h => ['opsi_' + h, 'skor_' + h])].filter(k => !kolom[k]);
    if (hilang.length) { galat.push(`Tab ${ws.name}: kolom hilang ${hilang.join(', ')}`); continue; }

    ws.eachRow((row, n) => {
      if (n === 1) return;
      const v = k => (kolom[k] ? row.getCell(kolom[k]).text.trim() : '');
      const id = v('id_soal');
      if (!id && !v('pertanyaan')) return;
      const lokasi = `${ws.name} baris ${n}`;
      if (!/^[\w-]+$/.test(id)) { galat.push(`${lokasi}: id_soal "${id}" tidak valid`); return; }
      if (soal.has(id)) { galat.push(`${lokasi}: id_soal ${id} ganda`); return; }
      const kunci = v('kunci_jawaban').toUpperCase();
      if (!/^[A-E]$/.test(kunci)) galat.push(`${lokasi} (${id}): kunci_jawaban harus A-E`);
      if (!v('pertanyaan')) galat.push(`${lokasi} (${id}): pertanyaan kosong`);
      const r = {
        id_soal: id, tab: ws.name, subtes, sub_materi: v('sub_materi') || ws.name, topik: v('topik_spesifik'),
        referensi_tren: v('referensi_tren'), tingkat_kesulitan: v('tingkat_kesulitan'), pertanyaan: v('pertanyaan'),
        gambar_soal: siapkanGambar(v('gambar_soal'), id, ''), kunci, pembahasan: v('pembahasan'),
        aktif: true, diperbarui: new Date().toISOString()
      };
      for (const h of HURUF) {
        r['opsi_' + h] = siapkanGambar(v('opsi_' + h), id, '-' + h);
        r['skor_' + h] = Number(v('skor_' + h));
        if (!r['opsi_' + h]) galat.push(`${lokasi} (${id}): opsi_${h} kosong`);
        if (!Number.isInteger(r['skor_' + h]) || r['skor_' + h] < 0 || r['skor_' + h] > 5) {
          galat.push(`${lokasi} (${id}): skor_${h} harus 0-5`);
        }
      }
      soal.set(id, r);
    });
  }
  return [...soal.values()];
}

async function unggahGambar() {
  initializeApp({
    ...(process.env.FIREBASE_STORAGE_EMULATOR_HOST ? {} : { credential: applicationDefault() }),
    projectId: process.env.FIREBASE_PROJECT_ID
  });
  const bucket = getStorage().bucket(process.env.FIREBASE_STORAGE_BUCKET);
  const [ada] = await bucket.getFiles({ prefix: 'soal/' });
  const sudah = new Set(ada.map(f => f.name));
  const antre = [...gambar].filter(([p]) => !sudah.has(p));
  console.log(`Gambar: ${gambar.size} total, ${antre.length} perlu diunggah.`);
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let item; (item = antre.pop());) {
      const [path, { isi, mime }] = item;
      await bucket.file(path).save(isi, {
        resumable: false,
        metadata: { contentType: mime, cacheControl: 'public, max-age=31536000, immutable' }
      });
    }
  }));
}

const cek = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

async function simpanSoal(db, soal) {
  for (let i = 0; i < soal.length; i += 200) cek(await db.from('soal').upsert(soal.slice(i, i + 200)));
  const ids = new Set(soal.map(s => s.id_soal));
  const lama = [];
  for (let i = 0; ; i += 1000) {
    const rows = cek(await db.from('soal').select('id_soal').eq('aktif', true).order('id_soal').range(i, i + 999));
    lama.push(...rows.map(r => r.id_soal).filter(id => !ids.has(id)));
    if (rows.length < 1000) break;
  }
  for (let i = 0; i < lama.length; i += 100) {
    cek(await db.from('soal').update({ aktif: false }).in('id_soal', lama.slice(i, i + 100)));
  }
  console.log(`Soal: ${soal.length} tersimpan, ${lama.length} dinonaktifkan karena tidak ada lagi di Excel.`);
}

// Data awal dari spreadsheet lama; baris yang sudah ada tidak ditimpa.
async function simpanDataAwal(db) {
  if (!existsSync('data/data-awal.json')) return;
  const awal = JSON.parse(readFileSync('data/data-awal.json', 'utf8'));
  for (const [tabel, kunci] of [['akun_ujicoba', 'id'], ['token_ujian', 'token'], ['hasil_ujian', 'id']]) {
    cek(await db.from(tabel).upsert(awal[tabel], { onConflict: kunci, ignoreDuplicates: true }));
  }
}

const soal = await bacaExcel();
if (galat.length) {
  console.error(`Impor dibatalkan, ${galat.length} masalah pada data:\n- ` + galat.slice(0, 50).join('\n- '));
  process.exit(1);
}
if (!soal.length) throw new Error('Tidak ada soal di data/bank-soal.xlsx.');
console.log(`Excel valid: ${soal.length} soal, ${gambar.size} gambar.`);

if (!CEK_SAJA) {
  const kosong = ['FIREBASE_PROJECT_ID', 'FIREBASE_STORAGE_BUCKET', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY']
    .filter(k => !process.env[k]);
  if (kosong.length) throw new Error('Variabel lingkungan belum diisi: ' + kosong.join(', '));
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  await unggahGambar(); // gambar dulu, supaya soal tidak pernah menunjuk file yang belum ada
  await simpanSoal(db, soal);
  if (process.argv.includes('--data-awal')) await simpanDataAwal(db);
  console.log('Selesai.');
}
