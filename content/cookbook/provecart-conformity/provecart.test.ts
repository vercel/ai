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
    const args = { mandateId: "unknown", merchant: { name: "Test", domain: "example.com" }, items: [], totalPrice: 100, currency: "EUR", tax: 0, shipping: 0, fees: 0, chargesComplete: true, previousRecordId: "prior" };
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


test("MATCH requires a signed gate for the exact cart and unknown charges stop", async () => {
  const original = globalThis.fetch;
  const calls: Array<{url: string; body: Record<string, unknown>}> = [];
  let signed = true;
  let permitted = false;
  const result = { verdict: "MATCH", record_id: "r-1", verdict_token: "synthetic-token" };
  globalThis.fetch = async (url, init) => {
    calls.push({url: String(url), body: JSON.parse(String(init?.body))});
    return String(url).endsWith("/verify")
      ? Response.json(signed ? result : { verdict: "MATCH", record_id: "r-1" })
      : Response.json({permit: permitted});
  };
  try {
    const bound = makeCheckCartBeforePayment("offline-test-key", mandate);
    const args = {mandateId: mandate.id, merchant: {name: "Test", domain: "example.com"},
      items: [{name:"washing machine",quantity:1,unit_price:100}], totalPrice:105, currency:"USD",
      tax:5,shipping:0,fees:0,chargesComplete:true};
    const options = {toolCallId:"test",messages:[],abortSignal:undefined,context:{}};
    assert.deepEqual(await bound.execute!({...args,chargesComplete:false}, options), {decision:"escalate",reason:"Mandatory checkout charges are not established"});
    assert.equal(calls.length,0);
    signed = false;
    assert.deepEqual(await bound.execute!(args, options), {decision:"escalate",reason:"Signed verdict could not be validated for the current cart",record_id:"r-1"});
    assert.equal(calls.length,1);
    signed = true;
    assert.deepEqual(await bound.execute!(args, options), {decision:"escalate",reason:"Signed verdict could not be validated for the current cart",record_id:"r-1"});
    assert.equal(calls.length,3);
    assert.deepEqual(calls[2].body.subject,calls[1].body);
    assert.equal(calls[2].body.verdict_token,"synthetic-token");
    permitted = true;
    assert.deepEqual(await bound.execute!(args, options), {decision:"proceed",record_id:"r-1"});
    assert.equal(calls.length,5);
    assert.deepEqual(calls[4].body.subject,calls[3].body);
    assert.equal(routeVerdict(result, mandate).decision,"escalate");
  } finally {
    globalThis.fetch=original;
  }
});
