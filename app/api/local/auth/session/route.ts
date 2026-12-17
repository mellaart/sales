import { NextResponse, type NextRequest } from "next/server";
import { getLocalSessionFromRequest, setLocalSessionCookie } from "@/lib/local-auth";

import { LOCAL_SESSION_COOKIE } from "@/lib/local-auth-shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const session = await getLocalSessionFromRequest(request);
  const response = NextResponse.json(
    { data: { session, user: session?.user ?? null } },
    { headers: { "Cache-Control": "no-store" } },
  );

  if (session && !request.cookies.has(LOCAL_SESSION_COOKIE)) {
    setLocalSessionCookie(response, session.access_token, session.expires_at);
  }

  return response;
}
