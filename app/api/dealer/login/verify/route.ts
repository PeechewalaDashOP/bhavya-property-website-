import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import { createDealerSession, setDealerSessionCookie } from "@/lib/dealerSession";

const MAX_FAILS = 5;
const LOCK_MINUTES = 10;

type DealerRow = {
  id: number;
  name: string;
  can_login: boolean;
  password_hash: string | null;
  failed_attempts: number | null;
  locked_until: string | null;
};

/* Existing-dealer login only — unknown number reject hota hai, kabhi auto-create nahi.
   (Naye owner ka account /api/dealer/identify se banta hai.) */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const phone = String(body.phone ?? "").replace(/\D/g, "").slice(-10);
  const password = typeof body.password === "string" ? body.password : "";

  if (phone.length !== 10) {
    return NextResponse.json({ error: "Invalid phone number" }, { status: 400 });
  }
  if (!password) {
    return NextResponse.json({ error: "Enter your password" }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRole) {
    return NextResponse.json({ error: "Service not configured" }, { status: 503 });
  }

  const db = createClient(url, serviceRole, { auth: { persistSession: false } });

  const { data: dealer } = await db
    .from("dealers")
    .select("id, name, can_login, password_hash, failed_attempts, locked_until")
    .or(`phone.eq.${phone},phone.eq.91${phone}`)
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle() as { data: DealerRow | null };

  if (!dealer) {
    return NextResponse.json(
      { error: "This number is not registered as a partner.", code: "not_registered" },
      { status: 403 }
    );
  }
  if (!dealer.can_login) {
    return NextResponse.json(
      { error: "This account's login has been disabled. Contact admin." },
      { status: 403 }
    );
  }
  if (!dealer.password_hash) {
    return NextResponse.json(
      { error: "Is number pe abhi password set nahi hai. Admin se contact karo." },
      { status: 403 }
    );
  }

  if (dealer.locked_until && new Date(dealer.locked_until) > new Date()) {
    return NextResponse.json(
      { error: "Bahut galat attempts. Kuch der baad try karo." },
      { status: 429 }
    );
  }

  const ok = await bcrypt.compare(password, dealer.password_hash);
  if (!ok) {
    const fails = (dealer.failed_attempts ?? 0) + 1;
    const update: { failed_attempts: number; locked_until?: string } = { failed_attempts: fails };
    if (fails >= MAX_FAILS) {
      update.locked_until = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString();
      update.failed_attempts = 0;
    }
    await db.from("dealers").update(update).eq("id", dealer.id);
    return NextResponse.json({ error: "Number ya password galat hai" }, { status: 401 });
  }

  if (dealer.failed_attempts) {
    await db.from("dealers").update({ failed_attempts: 0, locked_until: null }).eq("id", dealer.id);
  }

  const sessionId = await createDealerSession(dealer.id, req.headers.get("user-agent"));
  const res = NextResponse.json({ dealer: { id: dealer.id, name: dealer.name } });
  setDealerSessionCookie(res, sessionId);
  return res;
}