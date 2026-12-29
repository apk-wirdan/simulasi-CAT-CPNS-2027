import { createRemoteJWKSet, decodeJwt, type JWTPayload, jwtVerify, type JWTVerifyGetKey } from "jose";
import { AppError } from "./config.ts";

export type User = { uid: string; email: string; admin: boolean };

const JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

// Token Auth Emulator tidak bertanda tangan. Hanya diterima bila database juga lokal,
// sehingga tidak mungkin aktif di Supabase produksi.
function emulatorAktif() {
  if (!Deno.env.get("FIREBASE_AUTH_EMULATOR_HOST")) return false;
  const host = new URL(Deno.env.get("SUPABASE_URL")!).hostname;
  return host === "127.0.0.1" || host === "localhost";
}

export async function verifyFirebaseToken(
  token: string,
  projectId: string,
  keys: JWTVerifyGetKey = JWKS,
): Promise<User> {
  let p: JWTPayload;
  if (emulatorAktif()) {
    p = decodeJwt(token);
  } else {
    ({ payload: p } = await jwtVerify(token, keys, {
      algorithms: ["RS256"],
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    }));
  }
  if (!p.sub) throw new Error("Token tanpa sub");
  return { uid: p.sub, email: String(p.email ?? ""), admin: p.admin === true };
}

export async function getUser(req: Request): Promise<User | null> {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer (.+)$/i);
  if (!m) return null;
  try {
    return await verifyFirebaseToken(m[1], Deno.env.get("FIREBASE_PROJECT_ID")!);
  } catch (e) {
    console.warn("ID token ditolak:", (e as Error).message);
    throw new AppError("Sesi login tidak valid atau kedaluwarsa. Silakan masuk kembali.");
  }
}
