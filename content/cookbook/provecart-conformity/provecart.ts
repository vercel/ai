/**
 * ProveCart pre-payment check — shared client + verdict routing.
 *
 * Implements the consumer rules of the Agent Correction Format
 * (ACF v0.2, com.provecart.conformity):
 *   MATCH            -> validate the signed verdict against the current cart;
 *                       then return a precheck outcome for the host.
 *   BLOCK + fixes    -> apply ONLY repairs that bring the cart INTO
 *                       the buyer's existing authorization, resubmit
 *                       as a new check carrying previous_record_id,
 *                       within max_attempts.
 *   REVIEW / unknown -> stop and escalate to the buyer. Never guess,
 *                       never widen the authorization.
 *
 * API: https://api.provecart.com, key in the X-API-Key header.
 *   POST /mandates {user_id, item_description, category,
 *     max_total_price, currency, max_quantity, expires_at, ...}
 *     -> signed mandate (use its "id")
 *   POST /verify {mandate_id, merchant, items, total_price, ...}
 *     -> {verdict, corrections[], max_attempts, record_id, ...}
 */
import { createHash } from "node:crypto";

const BASE = "https://api.provecart.com";

export type AttributeValue = boolean | number | string;
export interface MerchantEvidence {
  name: string;
  domain?: string;
  sold_by?: string;
  fulfilled_by?: string;
}

export interface CartItem {
  name: string;
  quantity: number;
  unit_price: number;
  category?: string;
  brand?: string;
  variant?: string;
  units_per_pack?: number;
  net_weight_grams?: number;
  ingredients?: string[];
  brightness_lumens?: number;
  recalled?: boolean;
  capacity_mah?: number;
  compatibility_claims?: string[];
  compatible_models?: string[];
  certifications?: string[];
  condition?: string;
  condition_claims?: string[];
  sku?: string;
  sku_claims?: string[];
  external_dimensions_inches?: number[];
  warranty_months?: number;
  warranty_lifetime?: boolean;
  mandate_line_id?: string;
  attributes?: Record<string, AttributeValue>;
  attribute_claims?: Record<string, AttributeValue[]>;
  line_merchant?: MerchantEvidence;
  estimated_delivery_date?: string;
  estimated_delivery_start_date?: string;
  purchase_mode?: "one_time" | "subscription" | "unknown";
}

export interface VerifyResponse {
  verdict: "MATCH" | "REVIEW" | "BLOCK" | string;
  record_id?: string;
  verdict_token?: string;
  max_attempts?: number;
  error?: boolean;
  engine_error?: unknown;
  corrections?: Array<{ action?: string; [k: string]: unknown }>;
  [k: string]: unknown;
}

export interface MandateInstructions {
  user_id: string;
  item_description: string;
  category: string;
  max_total_price: number;
  currency: string;
  max_quantity: number;
  expires_at: string;
  [key: string]: unknown;
}

export type SignedMandate = MandateInstructions & { id: string; signature?: string; created_at?: string; kind?: "cart" };

function correctionAuthorized(
  correction: NonNullable<VerifyResponse["corrections"]>[number],
  mandate: SignedMandate,
  subject?: CartSubject,
): boolean {
  const { action, field, expected } = correction;
  if (action === "change_currency" && field === "currency") {
    return expected === mandate.currency;
  }
  if (action === "reduce_total" && field === "total_price") {
    return subject !== undefined && typeof expected === "number" && Number.isFinite(expected)
      && expected >= 0 && expected < subject.total_price && expected <= mandate.max_total_price
      && mandate.max_shipping_and_fees == null && mandate.max_individual_unit_price == null
      && (mandate.price_basis == null || mandate.price_basis === "grand_total");
  }
  if (action === "reduce_quantity" && typeof field === "string" && /^items\[\d+\]\.quantity$/.test(field)) {
    if (!subject || mandate.required_total_units != null || mandate.required_total_weight_grams != null
        || mandate.line_requirements != null) return false;
    const index = Number(field.match(/\[(\d+)\]/)?.[1]);
    const current = subject.items[index];
    return current !== undefined && typeof expected === "number" && Number.isInteger(expected)
      && expected >= 1 && expected < current.quantity
      && subject.items.reduce((sum, item, i) => sum + (i === index ? expected : item.quantity), 0) <= mandate.max_quantity;
  }
  // Other repairs require a consumer with additional signed authorization.
  return false;
}

export class ProveCartHttpError extends Error {
  constructor(readonly status: number, readonly detail: unknown, readonly retryAfter: string | null) {
    super(`ProveCart request failed: ${status}`);
  }
}

async function post(path: string, apiKey: string, body: unknown, idempotencyKey?: string) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey, ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => undefined);
    throw new ProveCartHttpError(res.status, detail, res.headers.get("Retry-After"));
  }
  return res.json();
}

export async function createMandate(
  apiKey: string,
  instructions: MandateInstructions,
): Promise<SignedMandate> {
  const registered = await post("/mandates", apiKey, instructions);
  if (typeof registered.id !== "string" || !registered.id || typeof registered.signature !== "string" || !registered.signature) {
    throw new Error("Mandate response did not include an ID and signature");
  }
  return registered as SignedMandate;
}

export interface CartSubject {
  mandate_id: string;
  merchant: MerchantEvidence;
  items: CartItem[];
  total_price: number;
  currency: string;
  tax: number;
  shipping: number;
  fees: number;
  charges_complete: boolean;
  previous_record_id?: string;
  cart_changed: boolean;
  selected_add_ons?: string[];
  estimated_delivery_date?: string;
  estimated_delivery_start_date?: string;
}

export async function verifyCart(apiKey: string, subject: CartSubject, logicalAttemptId?: string): Promise<VerifyResponse> {
  // Retries of the same exact proposal use the same key. Changed proposals produce a new key.
  const key = createHash("sha256").update(JSON.stringify([logicalAttemptId ?? "", subject])).digest("hex");
  return post("/verify", apiKey, subject, key);
}

// A textual MATCH alone is insufficient. Bind the signed verdict to the
// exact current cart. The host must repeat this check if the cart changes.
export async function validateCartVerdict(
  apiKey: string, subject: CartSubject, response: VerifyResponse,
): Promise<boolean> {
  if (response.error === true || response.engine_error != null || response.verdict !== "MATCH" || !response.record_id || !response.verdict_token) return false;
  const gate = await post("/verdicts/validate", apiKey, {
    kind: "cart", record_id: response.record_id,
    verdict_token: response.verdict_token, subject,
  });
  return gate?.permit === true;
}

export type Route =
  | { decision: "proceed"; record_id?: string }
  | { decision: "fix"; corrections: NonNullable<VerifyResponse["corrections"]>; record_id?: string; max_attempts?: number }
  | { decision: "escalate"; reason: string; record_id?: string };

export function routeVerdict(r: VerifyResponse, mandate: SignedMandate, signedGatePermitted = false, subject?: CartSubject): Route {
  if (r.error === true || r.engine_error != null) {
    return { decision: "escalate", reason: "Verification engine reported a failed check", record_id: r.record_id };
  }
  if (r.verdict === "MATCH") {
    if (r.record_id && r.verdict_token && signedGatePermitted) {
      return { decision: "proceed", record_id: r.record_id };
    }
    return { decision: "escalate", reason: "Signed verdict could not be validated for the current cart", record_id: r.record_id };
  }
  if (r.verdict === "BLOCK") {
    const c = r.corrections ?? [];
    if (c.length > 0 && c.every((x) => correctionAuthorized(x, mandate, subject))) {
      return { decision: "fix", corrections: c, record_id: r.record_id, max_attempts: r.max_attempts };
    }
    return { decision: "escalate", reason: "BLOCK without usable corrections", record_id: r.record_id };
  }
  return { decision: "escalate", reason: `verdict ${r.verdict} needs the buyer`, record_id: r.record_id };
}
