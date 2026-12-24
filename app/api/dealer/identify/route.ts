import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { createDealerSession, setDealerSessionCookie } from "@/lib/dealerSession";

// [1] OTP on/off switch. Public launch pe true kar dena.
const OTP_ENABLED = false;

// [2] Brute-force rokne ke rules
const MAX_FAILS = 5;
const LOCK_MINUTES = 10;

function hashOtp(otp: string, phone: string): string {
  return crypto.createHash("sha256").update(`${otp}:${phone}`).digest("hex");
}

type OtpRow = { id: number; otp_hash: string; attempts: number };

function serviceDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

export async function POST(req: NextRequest) {
  // [3] Browser ne jo bheja use padho aur saaf karo
  let body: { name?: unknown; whatsapp?: unknown; otp?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const name = String(body.name ?? "").trim();
  const phone = String(body.whatsapp ?? "").replace(/\D/g, "").slice(-10);
  const otp = String(body.otp ?? "").replace(/\D/g, "");
  const password = typeof body.password === "string" ? body.password : "";

  if (!name) return NextResponse.json({ error: "Enter your name" }, { status: 400 });
  if (phone.length !== 10) {
    return NextResponse.json({ error: "Enter a valid 10-digit WhatsApp number" }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "Password kam se kam 6 character ka rakho" }, { status: 400 });
  }

  const db = serviceDb();

  // [4] OTP check — ab sirf tab chalega jab OTP_ENABLED true ho
  if (OTP_ENABLED) {
    if (otp.length !== 6) {
      return NextResponse.json({ error: "Enter the 6-digit OTP" }, { status: 400 });
    }

    const { data: otpRow } = await db
      .from("otp_verifications")
      .select("id, otp_hash, attempts")
      .eq("phone", phone)
      .eq("purpose", "owner_post")
      .is("verified_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle() as { data: OtpRow | null };

    if (!otpRow) {
      return NextResponse.json(
        { error: "OTP expired or not found. Please request a new OTP." },
        { status: 400 }
      );
    }
    if (otpRow.attempts >= 3) {
      return NextResponse.json({ error: "Too many attempts. Please request a new OTP." }, { status: 429 });
    }

    const computed = hashOtp(otp, phone);
    const storedBuf = Buffer.from(otpRow.otp_hash, "hex");
    const computedBuf = Buffer.from(computed, "hex");
    const match =
      storedBuf.length === computedBuf.length &&
      crypto.timingSafeEqual(storedBuf, computedBuf);

    if (!match) {
      const newAttempts = otpRow.attempts + 1;
      await db.from("otp_verifications").update({ attempts: newAttempts }).eq("id", otpRow.id);
      const rem = 3 - newAttempts;
      if (rem <= 0) {
        return NextResponse.json({ error: "Too many attempts. Please request a new OTP." }, { status: 429 });
      }
      return NextResponse.json(
        { error: `Incorrect OTP. ${rem} attempt${rem === 1 ? "" : "s"} remaining.` },
        { status: 400 }
      );
    }

    await db
      .from("otp_verifications")
      .update({ verified_at: new Date().toISOString() })
      .eq("id", otpRow.id);
  }

  // [5] Is number ka dealer dhoondo
  const { data: existing } = await db
    .from("dealers")
    .select("id,name,can_login,password_hash,failed_attempts,locked_until")
    .or(`phone.eq.${phone},phone.eq.91${phone}`)
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  let dealerId: number;
  let dealerName: string;

  if (existing) {
    // [5a] Admin ne is dealer ka login band kiya ho toh rok do
    if (existing.can_login === false) {
      return NextResponse.json({ error: "Is number se posting allowed nahi hai" }, { status: 403 });
    }

    if (existing.password_hash) {
      // [5b] Password pehle se set hai → match hona chahiye
      if (existing.locked_until && new Date(existing.locked_until) > new Date()) {
        return NextResponse.json(
          { error: "Bahut galat attempts. Kuch der baad try karo." },
          { status: 429 }
        );
      }

      const ok = await bcrypt.compare(password, existing.password_hash);
      if (!ok) {
        const fails = (existing.failed_attempts ?? 0) + 1;
        const update: { failed_attempts: number; locked_until?: string } = { failed_attempts: fails };
        if (fails >= MAX_FAILS) {
          update.locked_until = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString();
          update.failed_attempts = 0;
        }
        await db.from("dealers").update(update).eq("id", existing.id);
        return NextResponse.json({ error: "Password galat hai" }, { status: 401 });
      }

      if (existing.failed_attempts) {
        await db.from("dealers").update({ failed_attempts: 0, locked_until: null }).eq("id", existing.id);
      }
    } else {
      // [5c] Purana number, password abhi nahi → jo daala wahi set ho gaya
      const hash = await bcrypt.hash(password, 10);
      const { error } = await db.from("dealers").update({ password_hash: hash }).eq("id", existing.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    dealerId = existing.id;
    dealerName = existing.name;
  } else {
    // [5d] Bilkul naya number → dealer banao, password ke saath
    const hash = await bcrypt.hash(password, 10);
    dealerId = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    dealerName = name;
    const { error } = await db.from("dealers").insert({
      id: dealerId,
      name,
      role: "owner",
      phone,
      whatsapp_number: phone,
      areas_covered: [],
      years: 0,
      rating: 0,
      is_active: false,
      can_login: true,
      password_hash: hash,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // [6] Sab sahi → login session banao (cookie)
  const sessionId = await createDealerSession(dealerId, req.headers.get("user-agent"));
  const res = NextResponse.json({ name: dealerName });
  setDealerSessionCookie(res, sessionId);
  return res;
}