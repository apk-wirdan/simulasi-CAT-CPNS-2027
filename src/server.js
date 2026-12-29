// Penghubung aplikasi: Firebase Authentication + Storage dan Supabase Edge Function "api".
// Antarmuka CAT.run.withSuccessHandler(..).withFailureHandler(..).namaFungsi(arg)
// meniru google.script.run sehingga app.js tetap sama seperti versi Apps Script.
import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, createUserWithEmailAndPassword,
  getAuth, setPersistence, signInAnonymously, signInWithEmailAndPassword, signOut, updatePassword
} from 'firebase/auth';
import { connectStorageEmulator, getDownloadURL, getStorage, ref, uploadString } from 'firebase/storage';

const env = import.meta.env;

if (env.VITE_FIREBASE_API_KEY && env.VITE_SUPABASE_URL) {
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || env.VITE_FIREBASE_PROJECT_ID + '.firebaseapp.com',
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    appId: env.VITE_FIREBASE_APP_ID
  });
  const auth = getAuth(app);
  const storage = getStorage(app);
  if (env.VITE_USE_EMULATOR === 'true') {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectStorageEmulator(storage, '127.0.0.1', 9199);
  }

  const PESAN = {
    'auth/invalid-credential': 'Nomor HP/email atau password salah, atau akun belum terdaftar.',
    'auth/wrong-password': 'Password salah.',
    'auth/user-not-found': 'Akun belum terdaftar.',
    'auth/user-disabled': 'Akun ini dinonaktifkan oleh Admin.',
    'auth/invalid-email': 'Format nomor HP / email tidak valid.',
    'auth/weak-password': 'Password minimal 6 karakter.',
    'auth/too-many-requests': 'Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.',
    'auth/network-request-failed': 'Koneksi internet bermasalah. Silakan coba lagi.',
    'auth/requires-recent-login': 'Demi keamanan, keluar lalu masuk kembali sebelum mengubah password.',
    'auth/operation-not-allowed': 'Metode login ini belum diaktifkan di Firebase Authentication.',
    'auth/admin-restricted-operation': 'Login anonim belum diaktifkan di Firebase Authentication.',
    'storage/unauthorized': 'Akses file ditolak.',
    'storage/object-not-found': 'File tidak ditemukan.'
  };

  async function api(fn, arg) {
    await auth.authStateReady();
    const headers = { 'Content-Type': 'application/json' };
    if (auth.currentUser) headers.Authorization = 'Bearer ' + await auth.currentUser.getIdToken();
    let res;
    try {
      res = await fetch(env.VITE_SUPABASE_URL.replace(/\/+$/, '') + '/functions/v1/api', {
        method: 'POST', headers, body: JSON.stringify({ fn, arg })
      });
    } catch (e) {
      throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Server bermasalah (' + res.status + ').');
    return body.data;
  }

  // Firebase memakai email, jadi nomor HP dipetakan ke alamat internal di domain proyek sendiri.
  function phoneEmail(raw) {
    let s = String(raw || '').replace(/\D/g, '');
    if (s.startsWith('62')) s = '0' + s.slice(2);
    if (s.length < 9 || s.length > 15) throw new Error('Nomor HP / WhatsApp tidak valid.');
    return s + '@' + env.VITE_FIREBASE_PROJECT_ID + '.firebaseapp.com';
  }

  async function masukTamu() {
    await auth.authStateReady();
    if (!auth.currentUser) await signInAnonymously(auth);
  }

  // Fungsi yang butuh langkah Firebase sebelum/selain memanggil server
  const lokal = {
    async loginRegisteredPeserta({ phone, password }) {
      await setPersistence(auth, browserLocalPersistence);
      await signInWithEmailAndPassword(auth, phoneEmail(phone), password);
      return api('loginRegisteredPeserta');
    },
    async loginTrialAccount(p) { await masukTamu(); return api('loginTrialAccount', p); },
    async generateExamPackage(p) { await masukTamu(); return api('generateExamPackage', p); },

    async registerPeserta({ phone, password, buktiBase64, ...data }) {
      const email = phoneEmail(phone);
      await setPersistence(auth, browserLocalPersistence);
      try {
        await createUserWithEmailAndPassword(auth, email, password);
      } catch (e) {
        if (e.code !== 'auth/email-already-in-use') throw e;
        // Pendaftaran sebelumnya terputus atau ditolak: lanjutkan dengan akun yang sama.
        try {
          await signInWithEmailAndPassword(auth, email, password);
        } catch (e2) {
          if (e2.code !== 'auth/invalid-credential' && e2.code !== 'auth/wrong-password') throw e2;
          throw new Error('Nomor HP ini sudah punya akun. Gunakan password yang sama atau hubungi Admin.');
        }
      }
      let buktiPath = '';
      if (buktiBase64) {
        buktiPath = 'bukti/' + auth.currentUser.uid + '/' + Date.now() + '.jpg';
        await uploadString(ref(storage, buktiPath), buktiBase64, 'data_url');
      }
      return api('registerPeserta', { ...data, buktiPath });
    },

    async loginAdmin({ email, password }) {
      await setPersistence(auth, browserSessionPersistence);
      const { user } = await signInWithEmailAndPassword(auth, email, password);
      const { claims } = await user.getIdTokenResult(true);
      if (claims.admin !== true) {
        await signOut(auth);
        throw new Error('Akun ini tidak memiliki hak Admin.');
      }
      return api('getAdminDashboardData');
    },
    updateAdminPassword({ password }) { return updatePassword(auth.currentUser, password); },
    urlBukti({ path }) { return getDownloadURL(ref(storage, path)); }
  };

  function runner(ok = () => {}, fail = () => {}) {
    return new Proxy({}, {
      get(_, name) {
        if (name === 'withSuccessHandler') return f => runner(f, fail);
        if (name === 'withFailureHandler') return f => runner(ok, f);
        return async arg => {
          let data;
          try {
            data = await (Object.hasOwn(lokal, name) ? lokal[name](arg) : api(name, arg));
          } catch (e) {
            console.warn(name, e);
            fail(e.code ? new Error(PESAN[e.code] || 'Terjadi kesalahan (' + e.code + ').') : e);
            return;
          }
          ok(data);
        };
      }
    });
  }

  window.CAT = { get run() { return runner(); }, keluar: () => signOut(auth) };
}
