// Memberi hak Admin pada pengguna Firebase yang sudah dibuat di Firebase Console.
// Pakai: npm run jadikan-admin -- email@contoh.com
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const email = process.argv[2];
if (!email) throw new Error('Sebutkan email: npm run jadikan-admin -- email@contoh.com');
initializeApp({
  ...(process.env.FIREBASE_AUTH_EMULATOR_HOST ? {} : { credential: applicationDefault() }),
  projectId: process.env.FIREBASE_PROJECT_ID
});
const user = await getAuth().getUserByEmail(email);
await getAuth().setCustomUserClaims(user.uid, { ...user.customClaims, admin: true });
console.log('Hak Admin diberikan. Silakan masuk lewat menu Login Admin.');
