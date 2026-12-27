import { jsonSchema, tool } from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import {
  experimental_codeModeTool as codeModeTool,
  experimental_createCodeModeTool as createCodeModeTool,
} from './index.js';

const BASE_RULES = `Execute code-mode TypeScript in an isolated sandbox.

Put the full program in \`js\`; top-level \`await\`/\`return\` work. Return a JSON-serializable result.
Call host tools only as async \`tools.name(input)\`; await each or use \`Promise.all\` for independent calls.
Use exact names/types below. \`JSON.parse\`/\`JSON.stringify\` are available.`;

const DISABLED_FETCH_PREFIX = `${BASE_RULES}
Fetch: \`fetch\` is not available.

Tools:`;

type CodeModeDescription = ReturnType<typeof createCodeModeTool>['description'];

function requireStaticDescription(description: CodeModeDescription): string {
  if (typeof description !== 'string') {
    throw new TypeError('Code mode must have a static tool description.');
  }
  return description;
}

function wordCount(description: CodeModeDescription): number {
  const value = requireStaticDescription(description);
  return value.trim().split(/\s+/).length;
}

describe('code mode prompt', () => {
  it('includes TypeScript signatures and examples for provided tools', () => {
    const codeMode = createCodeModeTool({
      search: tool({
        description: 'Search indexed documents.',
        inputSchema: z.object({
          query: z.string().describe('Search query'),
          limit: z.number().int().optional(),
          mode: z.enum(['web', 'files']),
        }),
        outputSchema: z.object({
          results: z.array(
            z.object({
              id: z.string(),
              title: z.string(),
              score: z.number(),
            }),
          ),
        }),
        inputExamples: [
          {
            input: {
              query: 'incident response notes',
              limit: 5,
              mode: 'files',
            },
          },
        ],
        execute: async () => ({}),
      }),
      summarize: tool({
        description: 'Summarize text.',
        inputSchema: z.object({
          text: z.string(),
          bullets: z.boolean().optional(),
        }),
        outputSchema: z.object({
          summary: z.string(),
          bullets: z.array(z.string()).optional(),
        }),
        execute: async () => ({}),
      }),
    });

    expect(codeMode.description).toBe(`${DISABLED_FETCH_PREFIX}
\`\`\`ts
declare const tools: {
  /** Search indexed documents. */
  search: (input: {
    /** Search query */
    query: string;
    limit?: number;
    mode: "web" | "files";
  }) => Promise<{ results: { id: string; title: string; score: number; }[]; }>;
  /** Summarize text. */
  summarize: (input: { text: string; bullets?: boolean; }) => Promise<{ summary: string; bullets?: string[]; }>;
};
\`\`\`

Tool call examples:
\`\`\`ts
const [search, summarize] = await Promise.all([
  tools.search({"query":"incident response notes","limit":5,"mode":"files"}),
  tools.summarize({"text":"string","bullets":true}),
]);
return {
  search: { results: search.results },
  summarize: { summary: summarize.summary },
};
\`\`\``);
    expect(wordCount(codeMode.description)).toBeLessThanOrEqual(140);
  });

  it('renders bracket access examples for tool names that are not valid identifiers', () => {
    const codeMode = createCodeModeTool({
      'web-search': tool({
        inputSchema: z.object({ q: z.string() }),
        outputSchema: z.object({ urls: z.array(z.string()) }),
        execute: async () => ({}),
      }),
    });

    expect(codeMode.description).toBe(`${DISABLED_FETCH_PREFIX}
\`\`\`ts
declare const tools: {
  "web-search": (input: { q: string; }) => Promise<{ urls: string[]; }>;
};
\`\`\`

Tool call examples:
\`\`\`ts
const result = await tools["web-search"]({"q":"string"});
return { urls: result.urls };
\`\`\``);
    expect(wordCount(codeMode.description)).toBeLessThanOrEqual(90);
  });

  it('renders nested JSON-schema shapes for non-Zod tools', () => {
    const codeMode = createCodeModeTool({
      report: tool({
        inputSchema: jsonSchema({
          type: 'object',
          required: ['items', 'metadata'],
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id'],
                properties: {
                  id: { type: 'string' },
                  score: { type: 'number' },
                },
              },
            },
            metadata: {
              type: 'object',
              additionalProperties: { type: 'string' },
            },
          },
        }),
        outputSchema: jsonSchema({
          type: 'object',
          required: ['accepted', 'ids'],
          properties: {
            accepted: { type: 'boolean' },
            ids: {
              type: 'array',
              items: { type: 'string' },
            },
          },
        }),
        execute: async () => ({}),
      }),
    });

    expect(codeMode.description).toBe(`${DISABLED_FETCH_PREFIX}
\`\`\`ts
declare const tools: {
  report: (input: { items: { id: string; score?: number; }[]; metadata: Record<string, string>; }) => Promise<{ accepted: boolean; ids: string[]; }>;
};
\`\`\`

Tool call examples:
\`\`\`ts
const result = await tools.report({"items":[{"id":"string","score":1}],"metadata":{}});
return { accepted: result.accepted };
\`\`\``);
    expect(wordCount(codeMode.description)).toBeLessThanOrEqual(100);
  });

  it('expands the same reference in sibling properties', () => {
    const { description } = createCodeModeTool({
      ship: tool({
        inputSchema: jsonSchema({
          type: 'object',
          required: ['from', 'to'],
          properties: {
            from: { $ref: '#/$defs/Address' },
            to: { $ref: '#/$defs/Address' },
          },
          $defs: {
            Address: {
              type: 'object',
              required: ['city'],
              properties: { city: { type: 'string' } },
            },
          },
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain(
      'ship: (input: { from: { city: string; }; to: { city: string; }; })',
    );
    expect(description).toContain(
      'tools.ship({"from":{"city":"string"},"to":{"city":"string"}})',
    );
  });

  it('stops recursive references on the active path', () => {
    const { description } = createCodeModeTool({
      walk: tool({
        inputSchema: jsonSchema({
          $ref: '#/$defs/Node',
          $defs: {
            Node: {
              type: 'object',
              properties: { next: { $ref: '#/$defs/Node' } },
            },
          },
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain('walk: (input: { next?: unknown; })');
    expect(description).toContain('tools.walk({"next":null})');
  });

  it.each(['oneOf', 'anyOf', 'allOf'] as const)(
    'preserves object properties when %s only adds constraints',
    keyword => {
      const { description } = createCodeModeTool({
        refund: tool({
          inputSchema: jsonSchema({
            type: 'object',
            required: ['amount'],
            properties: {
              amount: { type: 'number' },
              orderId: { type: 'string' },
              paymentId: { type: 'string' },
            },
            [keyword]: [{ required: ['orderId'] }, { required: ['paymentId'] }],
          }),
          execute: async () => ({}),
        }),
      });

      expect(description).toContain(
        keyword === 'allOf'
          ? 'refund: (input: { amount: number; orderId: string; paymentId: string; })'
          : 'refund: (input: { amount: number; orderId?: string; paymentId?: string; })',
      );
      expect(description).toContain(
        keyword === 'allOf'
          ? 'tools.refund({"amount":1,"orderId":"string","paymentId":"string"})'
          : 'tools.refund({"amount":1,"orderId":"string"})',
      );
    },
  );

  it('includes allOf requirements when sampling a oneOf alternative', () => {
    const { description } = createCodeModeTool({
      refund: tool({
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            amount: { type: 'number' },
            orderId: { type: 'string' },
            paymentId: { type: 'string' },
          },
          allOf: [{ required: ['amount'] }],
          oneOf: [{ required: ['orderId'] }, { required: ['paymentId'] }],
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain(
      'tools.refund({"amount":1,"orderId":"string"})',
    );
  });

  it.each([
    { keyword: 'anyOf', restriction: { additionalProperties: false } },
    { keyword: 'oneOf', restriction: { additionalProperties: false } },
    { keyword: 'anyOf', restriction: { propertyNames: { enum: ['allowed'] } } },
    { keyword: 'oneOf', restriction: { propertyNames: false } },
    { keyword: 'allOf', restriction: { propertyNames: { pattern: '^other' } } },
  ])(
    'respects $restriction in $keyword when sampling parent properties',
    ({ keyword, restriction }) => {
      const { description } = createCodeModeTool({
        lookup: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { id: { type: 'string' } },
            [keyword]: [{ type: 'object', ...restriction }],
          }),
          execute: async () => ({}),
        }),
      });

      expect(description).toContain('lookup: (input: {})');
      expect(description).toContain('tools.lookup({})');
    },
  );

  it.each([
    { constraint: { maxProperties: 0 }, expected: '{}' },
    { constraint: { not: { required: ['id'] } }, expected: '{}' },
    { constraint: { minProperties: 1 }, expected: '{"id":"string"}' },
    { constraint: { propertyNames: { enum: ['allowed'] } }, expected: '{}' },
  ])(
    'samples an object for an implicit object constraint $constraint',
    ({ constraint, expected }) => {
      const { description } = createCodeModeTool({
        lookup: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { id: { type: 'string' } },
            anyOf: [constraint],
          }),
          execute: async () => ({}),
        }),
      });

      expect(description).toContain(`tools.lookup(${expected})`);
    },
  );

  it('uses an allowed property name to satisfy minProperties', () => {
    const { description } = createCodeModeTool({
      lookup: tool({
        inputSchema: jsonSchema({
          type: 'object',
          properties: { id: { type: 'string' }, allowed: { type: 'number' } },
          anyOf: [
            {
              type: 'object',
              propertyNames: { enum: ['allowed'] },
              minProperties: 1,
            },
          ],
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain('tools.lookup({"allowed":1})');
  });

  it('keeps alternatives that define their own types alongside parent properties', () => {
    const { description } = createCodeModeTool({
      lookup: tool({
        inputSchema: jsonSchema({
          properties: { id: { type: 'string' } },
          oneOf: [
            { type: 'object', properties: { name: { type: 'string' } } },
            { type: 'null' },
          ],
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain('lookup: (input: { name?: string; } | null)');
    expect(description).toContain('tools.lookup({"name":"string"})');
  });

  it.each(['anyOf', 'oneOf'] as const)(
    'intersects parent object properties with typed %s branches',
    keyword => {
      const object = (key: string) => ({
        type: 'object' as const,
        properties: { [key]: { type: 'string' as const } },
        required: [key],
      });
      const { description } = createCodeModeTool({
        notify: tool({
          inputSchema: jsonSchema({
            ...object('message'),
            [keyword]: [object('email'), object('phone')],
          }),
          execute: async () => ({}),
        }),
      });

      expect(description).toContain(
        'notify: (input: { message: string; } & ({ email: string; } | { phone: string; }))',
      );
      expect(description).toContain(
        'tools.notify({"message":"string","email":"string"})',
      );
    },
  );

  it.each(['anyOf', 'oneOf'] as const)(
    'keeps sibling allOf fields with %s, with and without parent properties',
    keyword => {
      const object = (key: string) => ({
        type: 'object' as const,
        properties: { [key]: { type: 'string' as const } },
        required: [key],
      });
      const delivery = {
        [keyword]: [object('email'), object('phone')],
        allOf: [object('tag')],
      };
      const { description } = createCodeModeTool({
        notify: tool({
          inputSchema: jsonSchema({ ...object('message'), ...delivery }),
          execute: async () => ({}),
        }),
        deliver: tool({
          inputSchema: jsonSchema(delivery),
          execute: async () => ({}),
        }),
      });

      const type =
        '({ email: string; } | { phone: string; }) & { tag: string; }';
      expect(description).toContain(
        `notify: (input: { message: string; } & ${type})`,
      );
      expect(description).toContain(`deliver: (input: ${type})`);
      expect(description).toContain(
        'tools.notify({"message":"string","email":"string","tag":"string"})',
      );
      expect(description).toContain(
        'tools.deliver({"email":"string","tag":"string"})',
      );
    },
  );

  it('requires parent fields on the object branch while preserving null', () => {
    const { description } = createCodeModeTool({
      notify: tool({
        inputSchema: jsonSchema({
          type: 'object',
          required: ['value'],
          properties: {
            value: {
              type: ['object', 'null'],
              properties: { message: { type: 'string' } },
              required: ['message'],
              anyOf: [
                {
                  type: 'object',
                  properties: { email: { type: 'string' } },
                  required: ['email'],
                },
                { type: 'null' },
              ],
            },
          },
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain(
      'value: ({ message: string; } | null) & ({ email: string; } | null);',
    );
    expect(description).toContain(
      'tools.notify({"value":{"message":"string","email":"string"}})',
    );
  });

  it('keeps primitive allOf samples for constrained strings and referenced enums', () => {
    const { description } = createCodeModeTool({
      paint: tool({
        inputSchema: jsonSchema({
          type: 'object',
          required: ['name', 'color'],
          properties: {
            name: { allOf: [{ type: 'string' }, { minLength: 2 }] },
            color: { allOf: [{ $ref: '#/$defs/color' }] },
          },
          $defs: { color: { type: 'string', enum: ['red', 'blue'] } },
        }),
        execute: async () => ({}),
      }),
    });
    expect(description).toContain(
      'tools.paint({"name":"string","color":"red"})',
    );
  });

  it('parenthesizes union branches inside allOf and samples merged object properties', () => {
    const object = (key: string) => ({
      type: 'object' as const,
      properties: { [key]: { type: 'string' as const } },
      required: [key],
    });
    const emailOrPhone = { anyOf: [object('email'), object('phone')] };
    const { description } = createCodeModeTool({
      notifyAllOf: tool({
        inputSchema: jsonSchema({
          allOf: [emailOrPhone, object('message')],
        }),
        execute: async () => ({}),
      }),
      notifyWithParent: tool({
        inputSchema: jsonSchema({
          ...object('message'),
          allOf: [emailOrPhone],
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain(
      'notifyAllOf: (input: ({ email: string; } | { phone: string; }) & { message: string; })',
    );
    expect(description).toContain(
      'tools.notifyAllOf({"email":"string","message":"string"})',
    );
    expect(description).toContain(
      'notifyWithParent: (input: { message: string; } & ({ email: string; } | { phone: string; }))',
    );
    expect(description).toContain(
      'tools.notifyWithParent({"message":"string","email":"string"})',
    );
  });

  it('renders nested nullable references and reuses a nested type at the root', () => {
    const nullableRef = (name: string) => ({
      anyOf: [{ $ref: `#/$defs/${name}` }, { type: 'null' as const }],
    });
    const amount = { $ref: '#/$defs/Amount' };
    const { description } = createCodeModeTool({
      createProduct: tool({
        inputSchema: jsonSchema({
          type: 'object',
          required: ['amount'],
          properties: { product: nullableRef('Product'), amount },
          $defs: {
            Product: {
              type: 'object',
              properties: { offer: nullableRef('Offer') },
            },
            Offer: {
              type: 'object',
              properties: { trial: nullableRef('Trial') },
            },
            Trial: {
              type: 'object',
              properties: { duration: { enum: ['P1W', 'P1M'] }, amount },
            },
            Amount: { type: 'number' },
          },
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain(
      'product?: { offer?: { trial?: { duration?: "P1W" | "P1M"; amount?: number; } | null; } | null; } | null;',
    );
    expect(description).toContain('amount: number;');
    expect(description).toContain(
      'tools.createProduct({"product":{"offer":{"trial":{"duration":"P1W","amount":1}}},"amount":1})',
    );
  });

  it('counts only nested values toward the eight-level depth limit', () => {
    function nestedArrays(depth: number) {
      let schema: Record<string, unknown> = {
        oneOf: [{ const: 'ok' }],
      };
      for (let i = 0; i < depth; i++) {
        schema = { type: 'array', items: schema };
      }
      return schema;
    }

    const { description } = createCodeModeTool({
      check: tool({
        inputSchema: jsonSchema(nestedArrays(8)),
        outputSchema: jsonSchema({ allOf: [nestedArrays(8), nestedArrays(9)] }),
        execute: async () => ({}),
      }),
    });

    const atLimit = `"ok"${'[]'.repeat(8)}`;
    expect(description).toContain(
      `check: (input: ${atLimit}) => Promise<${atLimit} & unknown${'[]'.repeat(9)}>`,
    );
    expect(description).toContain('tools.check([[[[[[[["ok"]]]]]]]])');
  });

  it.each([
    { property: { type: 'string' as const }, expected: 'string' },
    {
      property: { type: ['string' as const, 'null' as const] },
      expected: 'string | null',
    },
    {
      property: {
        anyOf: [{ type: 'string' as const }, { type: 'null' as const }],
      },
      expected: 'string | null',
    },
  ])(
    'preserves every field in a wide object with $property',
    ({ property, expected }) => {
      const required = Array.from({ length: 1100 }, (_, i) => `field${i}`);
      const { description } = createCodeModeTool({
        submit: tool({
          inputSchema: jsonSchema({
            type: 'object',
            required,
            properties: Object.fromEntries(
              required.map(name => [name, property]),
            ),
          }),
          execute: async () => ({}),
        }),
      });

      expect(description.match(/field\d+: [^;]+;/g)).toEqual(
        required.map(name => `${name}: ${expected};`),
      );
      expect(description.match(/"field\d+":"string"/g)).toHaveLength(
        required.length,
      );
    },
  );

  it('shares the total visit limit across fields with separate expansion counts', () => {
    const property = {
      anyOf: Array.from({ length: 512 }, () => ({ const: 1 })),
    };
    const { description } = createCodeModeTool({
      check: tool({
        inputSchema: jsonSchema({
          type: 'object',
          properties: Object.fromEntries(
            Array.from({ length: 40 }, (_, i) => [`field${i}`, property]),
          ),
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain('field20?: 1;');
    expect(description).toContain('field39?: unknown;');
    expect(description).toContain('"field39":1');
  });

  it('bounds schema expansions across branches independently of example generation', () => {
    const { description } = createCodeModeTool({
      check: tool({
        inputSchema: jsonSchema({
          anyOf: Array.from({ length: 2048 }, () => ({ const: 1 })),
        }),
        execute: async () => ({}),
      }),
    });

    expect(description).toContain('check: (input: 1 | unknown)');
    expect(description).toContain('tools.check(1)');
  });

  describe.each(['description', 'conversation'] as const)(
    '%s catalog size',
    toolDiscovery => {
      function catalog(tools: Parameters<typeof createCodeModeTool>[0]) {
        if (toolDiscovery === 'description') {
          return createCodeModeTool(tools).description;
        }
        const caller = codeModeTool({ toolDiscovery }).experimental_toolCaller;
        if (caller.type !== 'local') throw new Error('Expected a local caller');
        return caller.prepareModelMessage!(tools)!;
      }

      it('keeps shared types and omits oversized examples without cutting off declarations', () => {
        const record = (field: { $ref: string } | { type: 'string' }) => ({
          type: 'object' as const,
          properties: Object.fromEntries(
            Array.from({ length: 30 }, (_, i) => [`field${i}`, field]),
          ),
        });
        const schema = jsonSchema({
          ...record({ $ref: '#/$defs/A' }),
          $defs: {
            A: record({ $ref: '#/$defs/B' }),
            B: record({ type: 'string' }),
          },
        });
        const prompt = catalog({
          submit: tool({
            inputSchema: schema,
            outputSchema: schema,
            execute: async input => input,
          }),
          lookup: tool({
            inputSchema: z.object({ id: z.string() }),
            execute: async () => ({}),
          }),
        });

        expect(prompt.length).toBeLessThanOrEqual(96 * 1024);
        expect(prompt.match(/type T\d+ = /g)).toEqual([
          'type T1 = ',
          'type T2 = ',
          'type T3 = ',
          'type T4 = ',
        ]);
        expect(prompt).toContain('field29?: string;');
        expect(prompt).toContain('field29?: T2;');
        expect(prompt).toContain('field29?: T4;');
        expect(prompt).toContain('submit: (input: {');
        expect(prompt).toContain('}) => Promise<{');
        expect(prompt).toContain('lookup: (input: { id: string; })');
        expect(prompt).not.toContain('tools.submit(');
        expect(prompt.endsWith('```')).toBe(true);
      });

      it('keeps a complete example at the limit and omits it one character over', () => {
        const render = (id: string) =>
          catalog({
            lookup: tool({
              inputSchema: z.object({ id: z.string() }),
              inputExamples: [{ input: { id } }],
              execute: async () => ({}),
            }),
          });
        const id = 'x'.repeat(96 * 1024 - render('').length);
        expect(render(id)).toHaveLength(96 * 1024);
        const over = render(id + 'x');
        expect(over).toContain('lookup: (input: { id: string; })');
        expect(over).not.toContain('Tool call examples:');
        expect(over.endsWith('```')).toBe(true);
      });

      it('applies the catalog limit to schema references', () => {
        const name = 'x'.repeat(100_000);
        const prompt = catalog({
          lookup: tool({
            inputSchema: jsonSchema({
              $ref: `#/$defs/${name}`,
              $defs: { [name]: { type: 'string' } },
            }),
            execute: async () => ({}),
          }),
        });

        expect(prompt).toContain('lookup: (input: unknown)');
        expect(prompt).not.toContain('Tool call examples:');
      });

      it('limits oversized literals to their own signature and keeps later tools', () => {
        const prompt = catalog({
          large: tool({
            inputSchema: jsonSchema({ const: 'x'.repeat(100_000) }),
            outputSchema: z.boolean(),
            execute: async () => true,
          }),
          small: tool({ inputSchema: z.string(), execute: async () => ({}) }),
        });
        expect(prompt).toContain(
          'large: (input: unknown) => Promise<boolean>;',
        );
        expect(prompt).toContain('small: (input: string)');
        expect(prompt).not.toContain('Tool call examples:');
      });

      it('skips names that cannot fit without publishing partial calls', () => {
        const lookup = tool({
          inputSchema: z.string(),
          execute: async () => ({}),
        });
        const prompt = catalog({ ['"'.repeat(60_000)]: lookup, lookup });
        expect(prompt).toContain('lookup: (input: string)');
        expect(prompt).toContain('Additional tools omitted.');
        expect(prompt).not.toContain('Tool call examples:');
        expect(prompt.length).toBeLessThanOrEqual(96 * 1024);
      });

      it('applies one limit to all tools, including descriptions and explicit examples', () => {
        const tools = Object.fromEntries(
          Array.from({ length: 40 }, (_, i) => [
            `lookup${i}`,
            tool({
              description: 'x'.repeat(3000),
              inputSchema: z.object({ id: z.string() }),
              inputExamples: [{ input: { id: 'y'.repeat(3000) } }],
              execute: async () => ({}),
            }),
          ]),
        );
        const prompt = catalog(tools);

        expect(prompt.length).toBeLessThanOrEqual(96 * 1024);
        expect(prompt).toContain('lookup39: (input: { id: string; })');
        expect(prompt).not.toContain('Tool call examples:');
        expect(prompt.endsWith('```')).toBe(true);
      });
    },
  );

  it('is explicit when no host tools are available', () => {
    const codeMode = createCodeModeTool({});

    expect(codeMode.description).toBe(
      `${DISABLED_FETCH_PREFIX}
No host tools. Do not call \`tools.*\`.`,
    );
    expect(wordCount(codeMode.description)).toBeLessThanOrEqual(65);
  });

  it('uses a stable description for conversation discovery', () => {
    const codeMode = codeModeTool({ toolDiscovery: 'conversation' });

    expect(codeMode.description)
      .toBe(`Execute code-mode TypeScript in an isolated sandbox.

Put the full program in \`js\`; top-level \`await\`/\`return\` work. Return a JSON-serializable result.
Call host tools only as async \`tools.name(input)\`; await each or use \`Promise.all\` for independent calls.
Use exact names/types from the latest capability update. \`JSON.parse\`/\`JSON.stringify\` are available.
Fetch: \`fetch\` is not available.

Tools:
The current host-tool API is provided in "Code mode capability update" user messages. Follow the latest catalog and ignore earlier catalogs.`);
  });
});
