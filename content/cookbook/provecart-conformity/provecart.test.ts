import assert from "node:assert/strict";
import { test } from "node:test";
import { makeCheckCartBeforePayment } from "./check-cart-before-payment";
import { routeVerdict, type SignedMandate, type VerifyResponse } from "./provecart";

const mandate: SignedMandate = {
  id: "mandate-a", user_id: "buyer-a", item_description: "washing machine",
  category: "appliances", max_total_price: 500, max_quantity: 1,
  currency: "USD", expires_at: "2027-01-01T00:00:00Z",
};
const response: VerifyResponse = {
  verdict: "BLOCK", record_id: "record-1", max_attempts: 3,
  corrections: [{ action: "change_currency", field: "currency", expected: "USD" }],
};

test("correction is authorized only under the matching currency mandate", () => {
  assert.equal(routeVerdict(response, mandate).decision, "fix");
  assert.equal(routeVerdict(response, { ...mandate, currency: "EUR" }).decision, "escalate");
});

test("unknown repair or oversized quantity escalates", () => {
  const unknown = { ...response, corrections: [{ action: "replace_item", field: "items[0].name", expected: "another product" }] };
  const oversized = { ...response, corrections: [{ action: "reduce_quantity", field: "items[0].quantity", expected: 2 }] };
  assert.equal(routeVerdict(unknown, mandate).decision, "escalate");
  assert.equal(routeVerdict(oversized, mandate).decision, "escalate");
});

test("tool refuses other mandate IDs and forwards the actual currency and prior record", async () => {
  const original = globalThis.fetch;
  const requests: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)));
    return Response.json(response);
  };
  try {
    const bound = makeCheckCartBeforePayment("offline-test-key", mandate);
    const args = { mandateId: "unknown", merchant: { name: "Test", domain: "example.com" }, items: [], totalPrice: 100, currency: "EUR", previousRecordId: "prior" };
    const options = { toolCallId: "test-call", messages: [], abortSignal: undefined, context: {} };
    assert.deepEqual(await bound.execute!(args, options), {
      decision: "escalate", reason: "No matching signed mandate",
    });
    assert.equal(requests.length, 0);
    assert.deepEqual(await bound.execute!({ ...args, mandateId: mandate.id }, options), {
      decision: "fix", corrections: response.corrections,
      record_id: response.record_id, max_attempts: response.max_attempts,
    });
    assert.equal(requests[0].currency, "EUR");
    assert.equal(requests[0].previous_record_id, "prior");
    assert.equal(requests[0].cart_changed, true);
  } finally {
    globalThis.fetch = original;
  }
});
