import { NextResponse } from "next/server";
import { forgetPhone, renewPhoneSession } from "@/lib/local-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

function denied() {
  return NextResponse.json({ error: "Log opnieuw in." }, { status: 401, headers });
}

export async function POST(request: Request) {
  // Never accept a browser cookie here. Neither secret belongs in a URL.
  const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!token) return denied();
  const body = await request.json().catch(() => null);
  if (body?.forget === true) {
    await forgetPhone(token);
    return NextResponse.json({ data: true }, { headers });
  }
  if (typeof body?.refreshToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.refreshToken)) return denied();
  const data = await renewPhoneSession(token, body.refreshToken);
  return data ? NextResponse.json({ data }, { headers }) : denied();
}
