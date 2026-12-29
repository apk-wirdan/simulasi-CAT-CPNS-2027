import { defineConfig, loadEnv } from 'vite';

const WAJIB = [
  'VITE_SUPABASE_URL', 'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_APP_ID'
];

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const kosong = WAJIB.filter(k => !env[k]);
  if (command === 'build' && kosong.length) {
    throw new Error('Konfigurasi belum diisi: ' + kosong.join(', ') + ' (lihat .env.example)');
  }
  return { build: { target: 'es2022' } };
});
