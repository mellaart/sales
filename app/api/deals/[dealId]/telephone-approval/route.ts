import { NextResponse } from "next/server";
import { requireLocalUser } from "@/lib/local-auth";
import { isProtectedAdminEmail } from "@/lib/protected-admin";
import { recordTelephoneDealApproval } from "@/lib/deal-approval-server";
export const dynamic = "force-dynamic";
export async function POST(request: Request, context: {params: Promise<{dealId: string}>}) {
  const json = (body: unknown, status=200) => NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
  try {
    const actor = await requireLocalUser(request);
    if (!actor.ok) return json({error:"Niet ingelogd."},401);
    const body = await request.json().catch(()=>null);
    if (body?.confirmed !== true) return json({error:"Bevestig de gekozen actie."},400);
    const action = body?.action ?? "telephone";
    if (action !== "telephone" && action !== "without_approval") return json({error:"Ongeldige akkoordactie."},400);
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if ((action === "without_approval" || !isProtectedAdminEmail(actor.user.email)) && (!reason || reason.length > 4000)) return json({error:"Geef een reden voor de gekozen actie (maximaal 4000 tekens)."},400);
    const {dealId} = await context.params;
    return json({deal:await recordTelephoneDealApproval(dealId,actor,reason,action)});
  } catch { return json({error:"Actie vastleggen mislukt. Vernieuw de deal en probeer opnieuw."},500); }
}
