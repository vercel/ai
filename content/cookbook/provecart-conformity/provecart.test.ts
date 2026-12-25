import assert from "node:assert/strict";
import { test } from "node:test";
import { makeCheckCartBeforePayment } from "./check-cart-before-payment";
import { createMandate, routeVerdict, verifyCart, type CartSubject, type SignedMandate, type VerifyResponse } from "./provecart";

function getDecision(value: unknown): unknown {
  assert.ok(value && typeof value === "object" && "decision" in value);
  return value.decision;
}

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
    const args = { mandateId: "unknown", merchant: { name: "Test", domain: "example.com" }, items: [], totalPrice: 100, currency: "EUR", tax: 0, shipping: 0, fees: 0, chargesComplete: true, previousRecordId: undefined };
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
    assert.equal(requests[0].previous_record_id, undefined);
    assert.equal(requests[0].cart_changed, false);
    const forged = await bound.execute!({...args, mandateId:mandate.id, previousRecordId:"unrelated"},options);
    assert.equal(getDecision(forged),"escalate");assert.equal(requests.length,1);
    await bound.execute!({...args,mandateId:mandate.id,currency:"USD"},options);
    assert.equal(requests[1].previous_record_id,"record-1");assert.equal(requests[1].cart_changed,true);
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
      items: [{name:"washing machine",quantity:1,unit_price:100,attributes:{color:"black"},attribute_claims:{color:["navy"]}}], selectedAddOns:[], estimatedDeliveryDate:"2026-12-25", totalPrice:105, currency:"USD",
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
    assert.deepEqual((calls[3].body.items as unknown[])[0],args.items[0]);
    assert.deepEqual(calls[3].body.selected_add_ons,[]);
    assert.equal(calls[3].body.estimated_delivery_date,"2026-12-25");
    assert.equal(routeVerdict(result, mandate).decision,"escalate");
  } finally {
    globalThis.fetch=original;
  }
});


test("malformed correction and failed checks cannot proceed", () => {
  const subject: CartSubject = {mandate_id:mandate.id, merchant:{name:"Shop",domain:"shop.example"},
    items:[{name:"washer",quantity:2,unit_price:100}],total_price:200,currency:"USD",tax:0,shipping:0,fees:0,charges_complete:true,cart_changed:false};
  for (const [field, action, expected] of [["items[0].quantity","reduce_quantity",0],["items[0].quantity","reduce_quantity",2],["total_price","reduce_total",250]]) {
    assert.equal(routeVerdict({...response,corrections:[{field,action:String(action),expected}]},mandate,false,subject).decision,"escalate");
  }
  const reduction = {...response,corrections:[{field:"items[0].quantity",action:"reduce_quantity",expected:1}]};
  assert.equal(routeVerdict(reduction,mandate,false,subject).decision,"fix");
  assert.equal(routeVerdict(reduction,{...mandate,required_total_units:4},false,subject).decision,"escalate");
  assert.equal(routeVerdict({...response,verdict:"MATCH",verdict_token:"signed",error:true},mandate,true,subject).decision,"escalate");
});

test("signed mandate is retained and exact checkout retries use an idempotency key", async () => {
  const original = globalThis.fetch;
  const keys: string[] = [];
  const returned = {...mandate,signature:"synthetic-sig",created_at:"2026-12-22T00:00:00Z",kind:"cart"};
  globalThis.fetch = async (url,init) => {
    if (String(url).endsWith("/mandates")) return Response.json(returned);
    keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
    return Response.json(response);
  };
  try {
    assert.deepEqual(await createMandate("offline-test-key",mandate),returned);
    const subject: CartSubject = {mandate_id:mandate.id,merchant:{name:"Shop",domain:"shop.example"},
      items:[{name:"washer",quantity:1,unit_price:100,attributes:{color:"black"},attribute_claims:{color:["navy"]}}],
      total_price:100,currency:"USD",tax:0,shipping:0,fees:0,charges_complete:true,cart_changed:false};
    await verifyCart("offline-test-key",subject);
    await verifyCart("offline-test-key",subject);
    await verifyCart("offline-test-key",{...subject,total_price:101,shipping:1});
    assert.match(keys[0],/^[0-9a-f]{64}$/);assert.equal(keys[0],keys[1]);assert.notEqual(keys[0],keys[2]);
  } finally {globalThis.fetch=original;}
});


test("host owns repair linkage, budget, fresh attempt and HTTP error status", async () => {
  const original = globalThis.fetch;
  const calls: {body: Record<string, unknown>; key: string | null}[] = [];
  globalThis.fetch = async (_url,init) => {
    calls.push({body:JSON.parse(String(init?.body)),key:new Headers(init?.headers).get("Idempotency-Key")});
    return Response.json({...response,max_attempts:1});
  };
  try {
    const args={mandateId:mandate.id,merchant:{name:"Shop"},items:[{name:"washer",quantity:1,unit_price:100}],totalPrice:100,currency:"EUR",tax:0,shipping:0,fees:0,chargesComplete:true};
    const options={toolCallId:"test",messages:[],abortSignal:undefined,context:{}};
    const tool=makeCheckCartBeforePayment("offline-key",mandate,"attempt-a");
    assert.equal(getDecision(await tool.execute!(args,options)),"fix");
    assert.equal(getDecision(await tool.execute!({...args,currency:"USD"},options)),"escalate");
    assert.equal(calls[1].body.previous_record_id,"record-1");
    assert.equal(getDecision(await tool.execute!(args,options)),"escalate");
    assert.equal(calls.length,2);
    const newTool=makeCheckCartBeforePayment("offline-key",mandate,"attempt-b");
    await newTool.execute!(args,options);assert.notEqual(calls[0].key,calls[2].key);
    globalThis.fetch = async () => Response.json({detail:"quota exhausted"},{status:402,headers:{"Retry-After":"60"}});
    const error=await makeCheckCartBeforePayment("offline-key",mandate).execute!(args,options);
    assert.deepEqual(error,{decision:"escalate",reason:"ProveCart could not verify this request",status:402,retryAfter:"60"});
    const numeric=makeCheckCartBeforePayment("offline-key",{...mandate,variant_constraints:{noise_db:{value:45,required:true,operator:"lte"}}});
    const result=await numeric.execute!({...args,items:[{...args.items[0],attributes:{noise_db:"42"}}]},options);
    assert.equal(getDecision(result),"escalate");
  } finally {globalThis.fetch=original;}
});
