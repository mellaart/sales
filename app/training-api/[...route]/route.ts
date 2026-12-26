import type { NextRequest } from "next/server";
import { trainingResponse } from "@/lib/training";
import { LOCAL_SESSION_COOKIE } from "@/lib/local-auth-shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(request: NextRequest, context: { params: Promise<{ route: string[] }> }) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (training\.[\w-]+)$/)?.[1];
  const cookie = request.cookies.get(LOCAL_SESSION_COOKIE)?.value;
  return trainingResponse(request, (await context.params).route.join("/"), bearer ?? cookie ?? "");
}

export { handle as GET, handle as POST };
