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
const BASE = "https://api.provecart.com";

export interface CartItem {
  name: string;
  quantity: number;
  unit_price: number;
  category?: string;
  brand?: string;
  variant?: string;
}

export interface VerifyResponse {
  verdict: "MATCH" | "REVIEW" | "BLOCK" | string;
  record_id?: string;
  verdict_token?: string;
  max_attempts?: number;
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

export type SignedMandate = MandateInstructions & { id: string };

function correctionAuthorized(
  correction: NonNullable<VerifyResponse["corrections"]>[number],
  mandate: SignedMandate,
): boolean {
  const { action, field, expected } = correction;
  if (action === "change_currency" && field === "currency") {
    return expected === mandate.currency;
  }
  if (action === "reduce_total" && field === "total_price") {
    return typeof expected === "number" && Number.isFinite(expected)
      && expected >= 0 && expected <= mandate.max_total_price;
  }
  if (action === "reduce_quantity" && typeof field === "string" && /^items\[\d+\]\.quantity$/.test(field)) {
    return typeof expected === "number" && Number.isInteger(expected)
      && expected >= 0 && expected <= mandate.max_quantity;
  }
  // Other repairs require a consumer with additional signed authorization.
  return false;
}

async function post(path: string, apiKey: string, body: unknown) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`ProveCart ${path} failed: ${res.status}`);
  return res.json();
}

export async function createMandate(
  apiKey: string,
  instructions: MandateInstructions,
): Promise<SignedMandate> {
  const registered = await post("/mandates", apiKey, instructions);
  if (typeof registered.id !== "string" || !registered.id) {
    throw new Error("Mandate response did not include an ID");
  }
  return { ...instructions, id: registered.id };
}

export interface CartSubject {
  mandate_id: string;
  merchant: { name: string; domain: string };
  items: CartItem[];
  total_price: number;
  currency: string;
  tax: number;
  shipping: number;
  fees: number;
  charges_complete: boolean;
  previous_record_id?: string;
  cart_changed: boolean;
}

export async function verifyCart(apiKey: string, subject: CartSubject): Promise<VerifyResponse> {
  return post("/verify", apiKey, subject);
}

// A textual MATCH alone is insufficient. Bind the signed verdict to the
// exact current cart. The host must repeat this check if the cart changes.
export async function validateCartVerdict(
  apiKey: string, subject: CartSubject, response: VerifyResponse,
): Promise<boolean> {
  if (response.verdict !== "MATCH" || !response.record_id || !response.verdict_token) return false;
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

export function routeVerdict(r: VerifyResponse, mandate: SignedMandate, signedGatePermitted = false): Route {
  if (r.verdict === "MATCH") {
    if (r.record_id && r.verdict_token && signedGatePermitted) {
      return { decision: "proceed", record_id: r.record_id };
    }
    return { decision: "escalate", reason: "Signed verdict could not be validated for the current cart", record_id: r.record_id };
  }
  if (r.verdict === "BLOCK") {
    const c = r.corrections ?? [];
    if (c.length > 0 && c.every((x) => correctionAuthorized(x, mandate))) {
      return { decision: "fix", corrections: c, record_id: r.record_id, max_attempts: r.max_attempts };
    }
    return { decision: "escalate", reason: "BLOCK without usable corrections", record_id: r.record_id };
  }
  return { decision: "escalate", reason: `verdict ${r.verdict} needs the buyer`, record_id: r.record_id };
}
