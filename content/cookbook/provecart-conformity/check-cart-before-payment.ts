/**
 * Example: a shopping agent whose checkout is gated by ProveCart.
 *
 * The host retains payment authority and must validate the signed MATCH.
 * A BLOCK with in-authorization corrections loops back through the
 * agent's cart builder; anything else escalates to the buyer.
 *
 * Optional model demo: see README.md for the explicit live command.
 */
import { randomUUID } from "node:crypto";
import { generateText, isStepCount, tool } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { createMandate, routeVerdict, verifyCart, validateCartVerdict, ProveCartHttpError, type CartSubject, type SignedMandate } from "./provecart";

const merchantEvidence = z.object({ name: z.string(), domain: z.string().optional(), sold_by: z.string().optional(), fulfilled_by: z.string().optional() });
const attributeValue = z.union([z.boolean(), z.number(), z.string()]);
const positiveInt = z.number().int().positive();
const optionalTexts = z.array(z.string()).optional();
const optionalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

export function makeCheckCartBeforePayment(apiKey: string, mandate: SignedMandate, logicalAttemptId: string = randomUUID()) {
  let repairRecord: string | undefined;
  let repairsRemaining: number | undefined;
  let inFlight = false;
  return tool({
    description:
      "Check a built cart against the customer's signed instructions " +
      "with ProveCart before payment. Returns proceed, fix (with the " +
      "exact corrections to apply), or escalate (ask the buyer).",
    inputSchema: z.object({
      mandateId: z.string(),
      merchant: merchantEvidence,
      items: z.array(z.object({
        name: z.string(), quantity: z.number().int().positive(), unit_price: z.number().nonnegative(),
        brand: z.string().optional(), category: z.string().optional(), variant: z.string().optional(),
        units_per_pack: positiveInt.optional(), net_weight_grams: z.number().positive().optional(),
        ingredients: optionalTexts, brightness_lumens: positiveInt.optional(), recalled: z.boolean().optional(),
        capacity_mah: positiveInt.optional(), compatibility_claims: optionalTexts, compatible_models: optionalTexts,
        certifications: optionalTexts, condition: z.string().optional(), condition_claims: optionalTexts,
        sku: z.string().optional(), sku_claims: optionalTexts, external_dimensions_inches: z.array(z.number().positive()).length(3).optional(),
        warranty_months: positiveInt.optional(), warranty_lifetime: z.boolean().optional(), mandate_line_id: z.string().optional(),
        attributes: z.record(z.string(), attributeValue).optional(),
        attribute_claims: z.record(z.string(), z.array(attributeValue)).optional(), line_merchant: merchantEvidence.optional(),
        estimated_delivery_date: optionalDate, estimated_delivery_start_date: optionalDate,
        purchase_mode: z.enum(["one_time", "subscription", "unknown"]).optional(),
      })),
      totalPrice: z.number().nonnegative(),
      tax: z.number().nonnegative(),
      shipping: z.number().nonnegative(),
      fees: z.number().nonnegative(),
      chargesComplete: z.boolean().describe("True only when all mandatory charges and the all-in checkout total are established"),
      selectedAddOns: optionalTexts,
      estimatedDeliveryDate: optionalDate,
      estimatedDeliveryStartDate: optionalDate,
      currency: z.string().describe("Currency of the proposed cart"),
      previousRecordId: z.string().min(1).optional().describe(
        "Record ID returned by the preceding blocked verification when retrying a corrected cart",
      ),
    }),
    execute: async ({ mandateId, merchant, items, totalPrice, currency, tax, shipping, fees, chargesComplete, previousRecordId, selectedAddOns, estimatedDeliveryDate, estimatedDeliveryStartDate }) => {
      if (mandateId !== mandate.id) {
        return { decision: "escalate" as const, reason: "No matching signed mandate" };
      }
      if (!chargesComplete) {
        return { decision: "escalate" as const, reason: "Mandatory checkout charges are not established" };
      }
      if (inFlight) {
        return { decision: "escalate" as const, reason: "Another verification is in progress" };
      }
      if (previousRecordId !== undefined && previousRecordId !== repairRecord) {
        return { decision: "escalate" as const, reason: "Previous record does not match the host's repair state" };
      }
      if (repairRecord && (repairsRemaining ?? 0) <= 0) {
        return { decision: "escalate" as const, reason: "Authorized repair attempts exhausted" };
      }
      const constraints = mandate.variant_constraints;
      if (constraints && typeof constraints === "object") {
        for (const [key, constraint] of Object.entries(constraints)) {
          if (!constraint || typeof constraint !== "object" || !("value" in constraint) || typeof constraint.value !== "number") continue;
          for (const item of items) {
            const actual = item.attributes?.[key];
            if (actual !== undefined && typeof actual !== "number") {
              return { decision: "escalate" as const, reason: `Numeric evidence for ${key} must be a number` };
            }
          }
        }
      }
      const subject: CartSubject = {
        mandate_id: mandateId, merchant, items, total_price: totalPrice, currency,
        tax, shipping, fees, charges_complete: chargesComplete,
        previous_record_id: repairRecord, cart_changed: Boolean(repairRecord),
        selected_add_ons: selectedAddOns, estimated_delivery_date: estimatedDeliveryDate,
        estimated_delivery_start_date: estimatedDeliveryStartDate,
      };
      inFlight = true;
      if (repairRecord && repairsRemaining !== undefined) repairsRemaining -= 1;
      try {
        const res = await verifyCart(apiKey, subject, logicalAttemptId);
        const permit = await validateCartVerdict(apiKey, subject, res);
        const route = routeVerdict(res, mandate, permit, subject);
        if (route.decision === "fix") {
          if (!route.record_id || !Number.isInteger(route.max_attempts) || (route.max_attempts ?? 0) < 1) {
            return { decision: "escalate" as const, reason: "Repair authorization or attempt limit unavailable" };
          }
          repairRecord = route.record_id;
          repairsRemaining = Math.min(repairsRemaining ?? route.max_attempts!, route.max_attempts!);
          if (repairsRemaining <= 0) return { decision: "escalate" as const, reason: "Authorized repair attempts exhausted" };
        } else if (repairRecord) {
          repairsRemaining = 0;
        }
        return route;
      } catch (error) {
        if (error instanceof ProveCartHttpError) {
          return { decision: "escalate" as const, reason: "ProveCart could not verify this request", status: error.status, retryAfter: error.retryAfter };
        }
        return { decision: "escalate" as const, reason: "Verification or signed verdict validation unavailable" };
      } finally {
        inFlight = false;
      }
    },
  });
}

async function main() {
  const apiKey = process.env.PROVECART_API_KEY;
  if (!apiKey || !process.env.OPENAI_API_KEY) {
    throw new Error("Set PROVECART_API_KEY and OPENAI_API_KEY for the optional live model demo");
  }
  // The customer's signed instructions, captured at order time.
  const mandate = await createMandate(apiKey, {
    user_id: "buyer-123",
    item_description: "LG washing machine",
    item_keywords: ["lg", "washing", "machine"],
    category: "appliances",
    max_total_price: 985.21,
    currency: "USD",
    max_quantity: 1,
    brand: "LG",
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  });

  const { text } = await generateText({
    model: openai("gpt-5"),
    tools: { checkCartBeforePayment: makeCheckCartBeforePayment(apiKey, mandate) },
    // Allow a tool result to reach the model before it reports the outcome.
    // Bound the number of steps; this example does not capture any payment.
    stopWhen: isStepCount(4),
    prompt:
      `Synthetic verification only: mandate ${mandate.id} approves one LG washing machine under $985.21 USD. ` +
      `The fictional Benchmark Shop (shop.example.com) cart has one LG washing machine, brand LG, ` +
      `category appliances, unit price $900, tax $45, shipping $15, fees $0, total $960 USD, all mandatory charges confirmed. ` +
      `Call checkCartBeforePayment using exactly those supplied facts. Only ` +
      `report the cart as verified if it returns "proceed"; if it returns "fix", ` +
      `say which corrections it named; if "escalate", say the buyer ` +
      `must decide. Supply the actual cart currency, and if you resubmit a corrected cart, pass the previous record ID ` +
      `and respect the returned retry budget. Do not invent missing charges or buyer approval. ` +
      `This example never captures payment. A verified result is only an input to the host's authorization.`,
  });
  console.log(text);
}

if (process.argv.includes("--model")) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
