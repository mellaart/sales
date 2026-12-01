import { getSwitchAssets, planPackageSwitch, readPackageSwitch, savePackageSwitch, finishPackageSwitch, verifySwitchTargets, type PackageSwitch } from "@/lib/deal-package-switch";
import { getLicenseSync } from "@/lib/admin-tool-licenses";
import { allDealAssetsCreated } from "@/lib/implementation-assets-progress";
import { getDealRelationId } from "@/lib/deal-relation";
import { NextResponse } from "next/server";
import { normalizeAssetName, nextAvailableAssetName, buildDealAssetPlan, type DealAssetPlanItem } from "@/lib/deal-assets";
import { requireLocalUser } from "@/lib/local-auth";
import { query, withTransaction } from "@/lib/local-db";
import { executeLocalTableQuery } from "@/lib/local-table";
import { readLocalRoleTabAccess } from "@/lib/role-tab-access-storage";
import { getTabPermission } from "@/lib/role-tabs";
import type { DealRecord } from "@/lib/supabase";
import {
  fetchWithSmartTradeTimeout,
  getSmartTradePullConfig,
  getSmartTradePullHeaders,
} from "@/lib/smart-trade-pull-test";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type DealRow = {
  id: string;
  smart_trade_relation_id: number | null;
  package_key: string | null;
  package_name: string | null;
  calculator_inputs: DealRecord["calculator_inputs"];
  modules: DealRecord["modules"];
  accepted_at: string | null;
};

type ImplementationRow = {
  id: string;
  administration_name: string | null;
  planned_go_live_date: string | null;
};

type AssetCreationRow = {
  id: string;
  plan_key: string;
  asset_class_id: number;
  asset_name: string;
  smart_trade_asset_id: number | null;
  status: "pending" | "created";
  created_at: string;
};

type RemoteAsset = {
  id: number;
  name: string;
};

type ContextResult = {
  deal: DealRow;
  implementation: ImplementationRow | null;
  creations: AssetCreationRow[];
  plan: ReturnType<typeof buildDealAssetPlan>;
  prerequisiteErrors: string[];
  packageSwitch: PackageSwitch | null;
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function positiveInteger(value: unknown) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

async function responseBody(response: Response) {
  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function apiErrorMessage(status: number, body: unknown) {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const errors = record.errors;
    if (errors && typeof errors === "object") {
      const detail = Object.entries(errors as Record<string, unknown>)
        .flatMap(([field, value]) => (Array.isArray(value) ? value : [value])
          .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
          .map((item) => `${field}: ${item.trim()}`))
        .join(" ");
      if (detail) return detail;
    }

    const message = record.message ?? record.error ?? record.userMessage;
    if (typeof message === "string" && message.trim()) return message.trim();
  }

  if (typeof body === "string" && body.trim()) {
    if (/<(?:!doctype|html|head|body)\b/i.test(body)) {
      return `Smart Trade API gaf status ${status}; de assetroute is niet beschikbaar.`;
    }
    return body.trim().slice(0, 700);
  }

  return `Smart Trade API gaf status ${status}.`;
}

function assetIdFromResponse(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const data = record.data && typeof record.data === "object"
    ? record.data as Record<string, unknown>
    : record;
  return positiveInteger(data.id);
}

function isDuplicateAssetNameError(status: number, body: unknown) {
  if (status !== 400 && status !== 409 && status !== 422) return false;
  const message = apiErrorMessage(status, body).toLowerCase();
  return /(?:naam|name).*(?:bestaat|exists|already|duplicate|unique)|(?:bestaat|exists|already|duplicate|unique).*(?:naam|name)/i.test(message);
}

async function getRemoteAssetsForRelation(relationId: number): Promise<RemoteAsset[]> {
  return (await getSwitchAssets(relationId)).map(asset => ({ id: Number(asset.id), name: asset.name }));
}

function toOverview(context: ContextResult) {
  const byKey = new Map(context.creations.map((creation) => [creation.plan_key, creation]));
  const items = context.plan.items.map((item) => {
    const creation = byKey.get(item.key);
    return {
      ...item,
      name: creation?.asset_name ?? item.name,
      status: creation?.status ?? "missing",
      smartTradeAssetId: creation?.smart_trade_asset_id ?? null,
      createdAt: creation?.created_at ?? null,
    };
  });

  return {
    packageSwitch: context.packageSwitch ? {
      from: context.packageSwitch.plan.packageSwitch?.from,
      to: context.packageSwitch.plan.packageSwitch?.to,
      endDate: context.packageSwitch.endDate,
      sourceCount: context.packageSwitch.sources.length,
      completed: context.packageSwitch.completed === true,
    } : null,
    ready: context.prerequisiteErrors.length === 0,
    prerequisiteErrors: context.prerequisiteErrors,
    warnings: context.plan.warnings,
    total: items.length,
    createdCount: items.filter((item) => item.status === "created").length,
    pendingCount: items.filter((item) => item.status === "pending").length,
    missingCount: items.filter((item) => item.status === "missing").length,
    relationId: context.deal.smart_trade_relation_id,
    administrationName: context.implementation?.administration_name ?? null,
    plannedGoLiveDate: context.implementation?.planned_go_live_date ?? null,
    items,
  };
}

async function loadContext(request: Request, dealId: string): Promise<
  | { context: ContextResult; userId: string }
  | { error: string; status: number }
> {
  const verified = await requireLocalUser(request);
  if (!verified.ok) return { error: verified.message, status: 401 };

  const roleTabAccess = await readLocalRoleTabAccess();
  if (getTabPermission(verified.profile.role, "deals", roleTabAccess) !== "write") {
    return { error: "Je hebt geen schrijfrechten voor Deals.", status: 403 };
  }

  const access = await executeLocalTableQuery({
    table: "deals",
    action: "select",
    select: "id,smart_trade_relation_id,package_key,package_name,calculator_inputs,modules,accepted_at",
    filters: [{ column: "id", op: "eq", value: dealId }],
    maybeSingle: true,
  }, {
    user: verified.user,
    profile: verified.profile,
  });

  if (access.error || !access.data) {
    return { error: "Deal niet gevonden of niet toegankelijk.", status: 404 };
  }

  const deal = access.data as DealRow;
  deal.smart_trade_relation_id = getDealRelationId(deal);
  const [{ rows: implementationRows }, { rows: creations }] = await Promise.all([
    query<ImplementationRow>(
      `select id, administration_name, planned_go_live_date
       from public.implementations
       where deal_id = $1
       limit 1`,
      [deal.id],
    ),
    query<AssetCreationRow>(
      `select id, plan_key, asset_class_id, asset_name, smart_trade_asset_id, status, created_at
       from public.deal_asset_creations
       where deal_id = $1
       order by created_at asc`,
      [deal.id],
    ),
  ]);

  let implementation = implementationRows[0] ?? null;
  if (!implementation) {
    const {rows} = await query<{payload:{administrationName?:string;startDate?:string}}>("select payload from public.app_settings where key=$1", [`deal-fulfillment:${deal.id}`]);
    const savedName = rows[0]?.payload.administrationName?.trim();
    const licenseSync = savedName ? null : await getLicenseSync(deal.id);
    implementation = {id:"",administration_name:savedName || deal.calculator_inputs?.assetsExpansion?.administrationName?.trim() || licenseSync?.administration?.trim() || null,planned_go_live_date:rows[0]?.payload.startDate??null};
  }
  let plan = buildDealAssetPlan(deal, implementation?.administration_name);
  const prerequisiteErrors: string[] = [];

  if (!deal.accepted_at) prerequisiteErrors.push("De klant moet de offerte eerst akkoord geven.");
  if (!positiveInteger(deal.smart_trade_relation_id)) {
    prerequisiteErrors.push("Koppel eerst de Smart Trade-relatie aan deze deal.");
  }

  if (!implementation?.administration_name?.trim()) {
    prerequisiteErrors.push("Vul eerst de administratienaam in.");
  }
  if (!implementation?.planned_go_live_date) {
    prerequisiteErrors.push("Vul eerst de startdatum voor de assets in.");
  }
  let packageSwitch = await readPackageSwitch(dealId);
  if (packageSwitch) {
    plan = packageSwitch.plan;
    if (packageSwitch.relationId !== deal.smart_trade_relation_id
      || packageSwitch.administrationName !== implementation?.administration_name?.trim()
      || packageSwitch.startDate !== implementation?.planned_go_live_date) {
      prerequisiteErrors.push("De startgegevens verschillen van de vastgelegde pakketwissel. Herstel de oorspronkelijke gegevens.");
    }
  } else if (plan.packageSwitch && implementation?.administration_name?.trim() && implementation.planned_go_live_date && deal.smart_trade_relation_id) {
    try {
      packageSwitch = planPackageSwitch(plan, await getSwitchAssets(deal.smart_trade_relation_id),
        deal.smart_trade_relation_id, implementation.administration_name.trim(), implementation.planned_go_live_date,
        await getAdministrationCustomFieldSystemName());
      plan = packageSwitch.plan;
    } catch (error) {
      prerequisiteErrors.push(error instanceof Error ? error.message : "Pakketwissel voorbereiden mislukt.");
    }
  }
  if (plan.items.length === 0) prerequisiteErrors.push("Er zijn geen assets uit deze deal af te leiden.");

  return {
    context: {
      deal,
      implementation,
      creations,
      plan,
      prerequisiteErrors,
      packageSwitch,
    },
    userId: verified.user.id,
  };
}

async function getAdministrationCustomFieldSystemName() {
  const config = getSmartTradePullConfig("live");
  const response = await fetchWithSmartTradeTimeout(
    `${config.baseUrl}/asset_custom_fields?include=choices&per_page=1000`,
    getSmartTradePullHeaders("live"),
  );
  const body = await responseBody(response);

  if (!response.ok) {
    throw new Error(`Asset-veld 46 laden mislukt: ${apiErrorMessage(response.status, body)}`);
  }

  const data = body && typeof body === "object" && Array.isArray((body as Record<string, unknown>).data)
    ? (body as Record<string, unknown>).data as unknown[]
    : Array.isArray(body)
      ? body
      : [];
  const customField = data.find((item) => {
    if (!item || typeof item !== "object") return false;
    return positiveInteger((item as Record<string, unknown>).id) === 46;
  }) as Record<string, unknown> | undefined;
  const systemName = typeof customField?.systemName === "string" ? customField.systemName.trim() : "";

  if (!systemName) {
    throw new Error("Asset custom field 46 is niet gevonden in Smart Trade. Controleer of dit veld actief is voor de gekozen assetklassen.");
  }

  return systemName;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ dealId: string }> },
) {
  try {
    const { dealId } = await context.params;
    const result = await loadContext(request, dealId);
    if ("error" in result) return jsonResponse({ error: result.error }, result.status);

    return jsonResponse({ overview: {...toOverview(result.context), licenseSync: await getLicenseSync(dealId)} });
  } catch (error) {
    return jsonResponse({
      error: error instanceof Error ? error.message : "Assets voorbereiden mislukt.",
    }, 500);
  }
}

async function createAssets(
  request: Request,
  context: { params: Promise<{ dealId: string }> },
) {
  try {
    const { dealId } = await context.params;
    const result = await loadContext(request, dealId);
    if ("error" in result) return jsonResponse({ error: result.error }, result.status);

    let assetContext = result.context;
    const { userId } = result;
    if (assetContext.prerequisiteErrors.length > 0) {
      return jsonResponse({
        error: "Assets kunnen nog niet worden aangemaakt.",
        overview: toOverview(assetContext),
      }, 409);
    }

    const relationId = positiveInteger(assetContext.deal.smart_trade_relation_id);
    const administrationName = assetContext.implementation?.administration_name?.trim();
    const commissionedAt = assetContext.implementation?.planned_go_live_date;
    if (!relationId || !administrationName || !commissionedAt) {
      return jsonResponse({ error: "De gegevens voor het aanmaken van assets zijn niet compleet." }, 409);
    }

    if (assetContext.packageSwitch) {
      assetContext.packageSwitch = await savePackageSwitch(dealId, assetContext.packageSwitch);
      assetContext.plan = assetContext.packageSwitch.plan;
    }
    const remoteAssets = await getRemoteAssetsForRelation(relationId);
    const remoteAssetIds = new Set(remoteAssets.map((asset) => asset.id));
    const staleCreationIds = assetContext.creations
      .filter((creation) => (
        creation.status === "created"
        && creation.smart_trade_asset_id !== null
        && !remoteAssetIds.has(creation.smart_trade_asset_id)
      ))
      .map((creation) => creation.id);

    // Een asset kan buiten Sales in Smart Trade zijn verwijderd. De lokale
    // registratie mag dan geen nieuwe aanmaak meer blokkeren.
    if (staleCreationIds.length > 0) {
      await query(
        "delete from public.deal_asset_creations where id = any($1::uuid[])",
        [staleCreationIds],
      );
      const refreshedContext = await loadContext(request, dealId);
      if ("error" in refreshedContext) {
        return jsonResponse({ error: refreshedContext.error }, refreshedContext.status);
      }
      assetContext = refreshedContext.context;
    }

    if (assetContext.creations.some((creation) => creation.status === "pending")) {
      return jsonResponse({
        error: "Een eerdere assetaanmaak wacht nog op bevestiging. Neem contact op met Erik voordat je opnieuw probeert, om dubbele assets te voorkomen.",
        overview: toOverview(assetContext),
      }, 409);
    }

    const systemName = await getAdministrationCustomFieldSystemName();

    const existingKeys = new Set(assetContext.creations.map((creation) => creation.plan_key));
    const usedNames = new Set(remoteAssets.map((asset) => normalizeAssetName(asset.name)));
    const missingItems = assetContext.plan.items
      .filter((item) => !existingKeys.has(item.key))
      .map((item) => ({ ...item, name: nextAvailableAssetName(item.name, usedNames) }));
    const createdItems: Array<{ item: DealAssetPlanItem; smartTradeAssetId: number }> = [];
    const latestOverview = async () => {
      const refreshed = await loadContext(request, dealId);
      return "context" in refreshed ? toOverview(refreshed.context) : toOverview(assetContext);
    };

    for (const item of missingItems) {
      const { rows: claims } = await query<{ id: string }>(
        `insert into public.deal_asset_creations
          (deal_id, plan_key, asset_class_id, asset_name, status, created_by)
         values ($1, $2, $3, $4, 'pending', $5)
         on conflict (deal_id, plan_key) do nothing
         returning id`,
        [assetContext.deal.id, item.key, item.assetClassId, item.name, userId],
      );
      const claim = claims[0];

      if (!claim) {
        return jsonResponse({
          error: `Asset ${item.name} is al in verwerking. De aanmaak wordt niet opnieuw verstuurd om dubbele assets te voorkomen.`,
          overview: await latestOverview(),
        }, 409);
      }

      let createItem = item;
      let smartTradeAssetId: number | null = null;
      let creationError: string | null = null;

      for (let attempt = 0; attempt < 20; attempt += 1) {
        let response: Response;
        let body: unknown;
        try {
          const config = getSmartTradePullConfig("live");
          response = await fetchWithSmartTradeTimeout(
            `${config.baseUrl}/assets`,
            getSmartTradePullHeaders("live", { "content-type": "application/json" }),
            "live",
            {
              method: "POST",
              body: JSON.stringify({
                assetClass: createItem.assetClassId,
                owner: relationId,
                name: createItem.name,
                commissionedAt,
                customFields: {
                  [systemName]: administrationName,
                },
              }),
            },
          );
          body = await responseBody(response);
        } catch (error) {
          // Bij een netwerkfout is onbekend of Smart Trade de asset toch heeft ontvangen.
          // De pending-regel blijft daarom staan als bescherming tegen dubbel aanmaken.
          return jsonResponse({
            error: `De status van ${createItem.name} kon niet betrouwbaar worden bevestigd. Deze staat veilig als in verwerking; maak hem niet opnieuw aan. ${error instanceof Error ? error.message : ""}`.trim(),
            overview: await latestOverview(),
          }, 502);
        }

        if (response.ok) {
          smartTradeAssetId = assetIdFromResponse(body);
          break;
        }

        if (response.status >= 500) {
          return jsonResponse({
            error: `Smart Trade kon de aanmaak van ${createItem.name} niet betrouwbaar bevestigen. Deze blijft in verwerking om dubbele assets te voorkomen.`,
            overview: await latestOverview(),
          }, 502);
        }

        if (isDuplicateAssetNameError(response.status, body) && attempt < 19) {
          createItem = {
            ...createItem,
            name: nextAvailableAssetName(assetContext.plan.items.find(planned => planned.key === item.key)!.name, usedNames),
          };
          await query(
            "update public.deal_asset_creations set asset_name = $2, updated_at = now() where id = $1",
            [claim.id, createItem.name],
          );
          continue;
        }

        creationError = apiErrorMessage(response.status, body);
        break;
      }

      if (creationError) {
        await query(
          "delete from public.deal_asset_creations where id = $1 and status = 'pending'",
          [claim.id],
        );
        return jsonResponse({
          error: `Asset ${createItem.name} aanmaken mislukt: ${creationError}`,
          overview: await latestOverview(),
        }, 502);
      }

      if (!smartTradeAssetId) {
        // Ook hier kan Smart Trade de asset al hebben gemaakt, maar zonder een controleerbare ID.
        return jsonResponse({
          error: `Smart Trade bevestigde ${createItem.name} zonder asset-ID. Deze staat veilig als in verwerking; maak hem niet opnieuw aan.`,
          overview: await latestOverview(),
        }, 502);
      }

      await query(
        `update public.deal_asset_creations
         set smart_trade_asset_id = $2, status = 'created', updated_at = now()
         where id = $1`,
        [claim.id, smartTradeAssetId],
      );
      createdItems.push({ item: createItem, smartTradeAssetId });
    }

    if (assetContext.packageSwitch) {
      const { rows } = await query<AssetCreationRow>("select * from public.deal_asset_creations where deal_id=$1", [dealId]);
      await verifySwitchTargets(assetContext.packageSwitch, rows, systemName);
      await finishPackageSwitch(dealId, assetContext.packageSwitch, systemName);
    }

    const refreshed = await loadContext(request, dealId);
    if ("error" in refreshed) return jsonResponse({ error: refreshed.error }, refreshed.status);

    if (allDealAssetsCreated(refreshed.context.deal, refreshed.context.creations, refreshed.context.packageSwitch)) {
      await query(
        `update public.implementations
         set progress = coalesce(progress, '{}'::jsonb) || '{"assets":true}'::jsonb, updated_at = now()
         where deal_id = $1 and (progress->>'assets') is distinct from 'true'`,
        [dealId],
      );
    }

    return jsonResponse({
      message: refreshed.context.packageSwitch?.completed
        ? `Pakketwissel verwerkt: nieuwe assets vanaf ${commissionedAt}; ${refreshed.context.packageSwitch.sources.length} bestaande assets beëindigd per ${refreshed.context.packageSwitch.endDate}.`
        : createdItems.length
        ? `${createdItems.length} asset${createdItems.length === 1 ? "" : "s"} aangemaakt in Smart Trade.`
        : "Alle assets waren al aangemaakt.",
      created: createdItems.map(({ item, smartTradeAssetId }) => ({
        name: item.name,
        smartTradeAssetId,
      })),
      overview: toOverview(refreshed.context),
    });
  } catch (error) {
    return jsonResponse({
      error: error instanceof Error ? error.message : "Assets aanmaken mislukt.",
    }, 500);
  }
}

async function saveAssetSettings(request:Request, context:{params:Promise<{dealId:string}>}) {
  try {
    const {dealId}=await context.params;
    const result=await loadContext(request,dealId);
    if ("error" in result) return jsonResponse({error:result.error},result.status);
    if (result.context.implementation?.id) return jsonResponse({error:"Wijzig deze gegevens in het implementatiedossier."},409);
    if (result.context.creations.length || await readPackageSwitch(dealId)) return jsonResponse({error:"De assetverwerking is al gestart. De startgegevens kunnen niet meer worden gewijzigd."},409);
    const body=await request.json();
    const name=typeof body.administrationName==="string"?body.administrationName.trim():"";
    const date=typeof body.startDate==="string"?body.startDate:"";
    if(!name || name.length>200 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) return jsonResponse({error:"Vul een administratienaam en geldige startdatum in."},400);
    await query("insert into public.app_settings (key,payload) values ($1,$2::jsonb) on conflict (key) do update set payload=excluded.payload,updated_at=now()",[`deal-fulfillment:${dealId}`,JSON.stringify({administrationName:name,startDate:date})]);
    return jsonResponse({ok:true});
  } catch {return jsonResponse({error:"Startgegevens opslaan mislukt."},500);}
}

// Serialize processing and start-date edits. A connection loss releases the lock;
// durable pending creation rows still prevent duplicate external POSTs.
export async function POST(request: Request, context: { params: Promise<{ dealId: string }> }) {
  const { dealId } = await context.params;
  return withTransaction(async client => {
    const { rows } = await client.query("select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as locked", [`deal-assets:${dealId}`]);
    if (!rows[0].locked) return jsonResponse({ error: "De assets van deze deal worden al verwerkt. Vernieuw zodra de verwerking klaar is." }, 409);
    return createAssets(request, context);
  });
}

export async function PUT(request: Request, context: { params: Promise<{ dealId: string }> }) {
  const { dealId } = await context.params;
  return withTransaction(async client => {
    const { rows } = await client.query("select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as locked", [`deal-assets:${dealId}`]);
    if (!rows[0].locked) return jsonResponse({ error: "De assetverwerking is bezig; startgegevens kunnen nu niet worden gewijzigd." }, 409);
    return saveAssetSettings(request, context);
  });
}
