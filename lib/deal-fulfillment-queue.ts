import type { PoolClient } from "pg";
import { query } from "@/lib/local-db";

type Approval = {
  id: string;
  deal_id: string;
  token_version: number;
  accepted_at: string | Date | null;
  snapshot_hash: string;
};

export async function queueDealFulfillment(client: PoolClient, approval: Approval, actorId: string) {
  await client.query(
    "insert into public.app_settings (key,payload) values ($1,$2::jsonb) on conflict (key) do nothing",
    [`deal-fulfillment:${approval.id}:${approval.token_version}`, JSON.stringify({
      status: "queued", approvalId: approval.id, tokenVersion: approval.token_version, dealId: approval.deal_id, actorId,
      acceptedAt: approval.accepted_at ? new Date(approval.accepted_at).toISOString() : null,
      snapshotHash: approval.snapshot_hash,
    })],
  );
}

export type DealFulfillmentStatus = {
  status: "queued" | "processing" | "waiting" | "done" | "skipped" | "stale";
  message?: string;
  orderIds?: string[];
  ticketId?: string;
};

export async function getDealFulfillmentStatus(dealId: string): Promise<DealFulfillmentStatus | null> {
  const { rows } = await query<{ payload: DealFulfillmentStatus }>(
    `select s.payload from public.app_settings s
     join public.deals d on d.id::text = s.payload->>'dealId'
     where s.key like 'deal-fulfillment:%' and d.id = $1
       and date_trunc('milliseconds', d.accepted_at) = (s.payload->>'acceptedAt')::timestamptz
     order by s.updated_at desc limit 1`,
    [dealId],
  );
  const state = rows[0]?.payload;
  return state ? { status: state.status, message: state.message, orderIds: state.orderIds, ticketId: state.ticketId } : null;
}
