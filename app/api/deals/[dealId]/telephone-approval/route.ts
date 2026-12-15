import { after, NextResponse } from "next/server";
import { processApprovedDeals } from "@/lib/approved-deal-fulfillment";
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
    if (body?.confirmed !== true) return json({error:"Bevestig het vastleggen van het akkoord."},400);
    const action = body?.action ?? "telephone";
    if (action !== "telephone" && action !== "without_approval" && action !== "manual") return json({error:"Ongeldige akkoordactie."},400);
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if ((action !== "telephone" || !isProtectedAdminEmail(actor.user.email)) && (!reason || reason.length > 4000)) return json({error:"Vul een reden in van maximaal 4000 tekens."},400);
    const {dealId} = await context.params;
    const deal = await recordTelephoneDealApproval(dealId,actor,reason,action);
    if (action !== "without_approval") {
      after(() => processApprovedDeals({ dealId }).catch(error => console.error("Akkoordverwerking blijft in de wachtrij:", error)));
    }
    return json({deal});
  } catch { return json({error:"Actie vastleggen mislukt. Vernieuw de deal en probeer opnieuw."},500); }
}
