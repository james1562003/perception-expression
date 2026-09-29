/**
 * POST /api/session-token
 * Mints a scoped, short-lived ephemeral token for the browser to connect
 * directly to the Gemini Live API (client-to-server approach).
 * The API key never leaves the server.
 *
 * Docs: https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens
 */
import { NextResponse } from "next/server";
import { AUTH_TOKENS_URL, TOKEN_EXPIRE_MIN, TOKEN_NEW_SESSION_MIN } from "@/lib/shared/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "GEMINI_API_KEY not configured on server" }, { status: 500 });
  }

  // Optional app-level authn for the learner session goes here (JWT/cookie).
  // MVP: open endpoint; add auth + rate limiting before production.
  const body = await req.json().catch(() => ({}));
  const uses = typeof body.uses === "number" ? Math.min(Math.max(body.uses, 1), 5) : 1;

  const now = Date.now();
  const expireTime = new Date(now + TOKEN_EXPIRE_MIN * 60_000).toISOString();
  const newSessionExpireTime = new Date(now + TOKEN_NEW_SESSION_MIN * 60_000).toISOString();

  try {
    const res = await fetch(AUTH_TOKENS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ uses, expireTime, newSessionExpireTime }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error("[session-token] mint failed:", res.status, detail);
      return NextResponse.json({ error: "token_mint_failed", detail }, { status: 502 });
    }
    const data = await res.json();
    // The token value is returned in `name`.
    return NextResponse.json(
      {
        token: data.name,
        expireTime: data.expireTime ?? expireTime,
        newSessionExpireTime: data.newSessionExpireTime ?? newSessionExpireTime,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[session-token] error:", err);
    return NextResponse.json({ error: "token_mint_error" }, { status: 500 });
  }
}
