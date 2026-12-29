import { getUser } from "./auth.ts";
import { AppError } from "./config.ts";
import { adminFns, publicFns, userFns } from "./handlers.ts";

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: HEADERS });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  if (req.method !== "POST") return reply(405, { error: "Gunakan metode POST." });
  try {
    const body = await req.json().catch(() => null);
    const fn = String(body?.fn ?? "");
    const arg = body?.arg && typeof body.arg === "object" ? body.arg : {};

    if (Object.hasOwn(publicFns, fn)) return reply(200, { data: await publicFns[fn]() });

    const isAdminFn = Object.hasOwn(adminFns, fn);
    if (!isAdminFn && !Object.hasOwn(userFns, fn)) return reply(404, { error: "Fungsi tidak dikenal." });

    const user = await getUser(req);
    if (!user) return reply(401, { error: "Silakan masuk terlebih dahulu." });
    if (isAdminFn) {
      if (!user.admin) return reply(403, { error: "Akses ditolak: akun ini bukan Admin." });
      return reply(200, { data: await adminFns[fn](arg) });
    }
    return reply(200, { data: await userFns[fn](user, arg) });
  } catch (e) {
    if (e instanceof AppError) return reply(400, { error: e.message });
    console.error(e);
    return reply(500, { error: "Terjadi gangguan pada server. Silakan coba lagi." });
  }
});
