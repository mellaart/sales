import { normalizePlannerAsset } from "@/lib/planner-asset";
import { NextResponse } from "next/server";
import { getRelationAssetSnapshot } from "@/lib/smart-trade-api";

const MAX_RELATION_ID_LENGTH = 80;

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const relationId = url.searchParams.get("relationId")?.trim();
    const asOf = url.searchParams.get("asOf")?.trim() || undefined;

    if (asOf && (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isFinite(Date.parse(asOf))
      || new Date(asOf).toISOString().slice(0, 10) !== asOf)) {
      return NextResponse.json({ error: "Ongeldige peildatum. Kies een geldige datum." }, { status: 400 });
    }

    if (!relationId) {
      return NextResponse.json({ error: "relationId ontbreekt." }, { status: 400 });
    }

    if (relationId.length > MAX_RELATION_ID_LENGTH) {
      return NextResponse.json(
        { error: `relationId mag maximaal ${MAX_RELATION_ID_LENGTH} tekens bevatten.` },
        { status: 400 },
      );
    }

    const snapshot = await getRelationAssetSnapshot(relationId, asOf, Boolean(asOf) || url.searchParams.get("includeFuture") === "true");
    const assets = snapshot.assets.map(normalizePlannerAsset);

    return NextResponse.json(
      {
        assets,
        asOf: asOf ?? null,
        availableStartDates: snapshot.availableStartDates,
        totals: {
          assets: assets.length,
          activeModules: assets.reduce(
            (sum, asset) => sum + asset.modules.filter((module) => module.active).length,
            0,
          ),
          inactiveModules: assets.reduce(
            (sum, asset) => sum + asset.modules.filter((module) => !module.active).length,
            0,
          ),
        },
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Assets ophalen mislukt." },
      { status: 500 },
    );
  }
}
