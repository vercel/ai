# ProveCart pre-payment check — Vercel AI SDK example

Gate an AI SDK agent's checkout on a ProveCart conformity check:
the agent builds a cart from the customer's instructions, the
check compares the cart to the signed mandate, and a signed MATCH is validated against the exact current cart before a host uses it as a payment precondition. BLOCK returns machine-readable
corrections (Agent Correction Format) the agent can apply and
resubmit; REVIEW escalates to the buyer.

## Files

- `provecart.ts` — framework-free client + verdict routing rules
- `check-cart-before-payment.ts` — a `tool()` the model can call,
  plus a runnable `generateText` demo

## Run offline or with an authorized live trial

```bash
npm i ai @ai-sdk/openai zod tsx
npx tsx --test provecart.test.ts
```

The tests use a mocked verification response and no network or model calls.
For a live integration, follow the [free trial enrollment instructions](https://api.provecart.com/agents/onboard)
and the [live verification quickstart](https://github.com/provecart/provecart/blob/main/docs/live-verification.md).
The trial covers 25 completed rules-only checks with no automatic charges.
Set `PROVECART_API_KEY` to your authorized trial or integrator key using an environment variable.
The optional SDK demo also needs `OPENAI_API_KEY` and may incur model-provider charges.

```bash
npx tsx check-cart-before-payment.ts --model
```

ProveCart returns a verdict and a sealed evidence record. An unknown mandate, unresolved charges, unverifiable correction, missing or expired signed verdict, or unavailable verification must halt checkout. The host must keep transaction authorization and payment control, independently approve the exact current cart, and revalidate a signed verdict immediately before any payment. This demonstration performs no payment operations.
The example binds the tool to the customer's mandate and forwards the actual cart currency and previous record ID.

Published by ProveCart, a verification service for agent commerce
based in the Bay Area. Patent pending.
