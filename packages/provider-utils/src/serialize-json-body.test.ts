import { describe, expect, it } from 'vitest';
import {
  LARGE_JSON_BODY_THRESHOLD,
  serializeJsonBody,
} from './serialize-json-body';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// A threshold of 0 sends every value through the chunked byte serializer.
function serializeAsBytes(value: unknown) {
  return serializeJsonBody(value, { threshold: 0 });
}

function expectEquivalent(value: unknown) {
  const expected = JSON.stringify(value);
  const actual = serializeAsBytes(value);

  if (expected === undefined) {
    expect(actual).toBeUndefined();
    return;
  }

  expect(actual).toBeInstanceOf(Uint8Array);
  const bytes = actual as Uint8Array;
  // JSON.stringify output is well-formed, so its UTF-8 encoding is exact.
  expect(firstDifference(bytes, encoder.encode(expected))).toBeUndefined();
  expect(decoder.decode(bytes) === expected).toBe(true);
  expect(bytes.byteLength).toBe(bytes.buffer.byteLength);
}

// Compares without a full diff, which is slow and huge for long strings.
function firstDifference(actual: Uint8Array, expected: Uint8Array) {
  const length = Math.max(actual.length, expected.length);
  for (let i = 0; i < length; i++) {
    if (actual[i] !== expected[i]) {
      return {
        index: i,
        lengths: [actual.length, expected.length],
        actual: decoder.decode(actual.subarray(Math.max(0, i - 20), i + 20)),
        expected: decoder.decode(
          expected.subarray(Math.max(0, i - 20), i + 20),
        ),
      };
    }
  }
  return undefined;
}

const SLICE = 1024 * 1024;

const rawJSON = (JSON as { rawJSON?: (text: string) => unknown }).rawJSON;

describe('serializeJsonBody', () => {
  describe('under the threshold', () => {
    it('returns the JSON.stringify string', () => {
      const value = { model: 'm', messages: [{ role: 'user', content: 'hi' }] };
      const result = serializeJsonBody(value);
      expect(typeof result).toBe('string');
      expect(result).toBe(JSON.stringify(value));
    });

    it('returns undefined when JSON.stringify does', () => {
      expect(serializeJsonBody(undefined)).toBeUndefined();
    });

    it('uses the default threshold', () => {
      const atThreshold = 'a'.repeat(LARGE_JSON_BODY_THRESHOLD - 2);
      expect(typeof serializeJsonBody(atThreshold)).toBe('string');
      expect(serializeJsonBody(atThreshold + 'a')).toBeInstanceOf(Uint8Array);
    });

    it('throws the JSON.stringify errors for BigInt and cycles', () => {
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => serializeJsonBody({ a: 1n })).toThrow(TypeError);
      expect(() => serializeJsonBody(cyclic)).toThrow(
        /Converting circular structure to JSON/,
      );
    });
  });

  describe('over the threshold', () => {
    it('returns bytes once the estimate passes the threshold', () => {
      const value = { data: 'x'.repeat(100) };
      expect(typeof serializeJsonBody(value, { threshold: 200 })).toBe(
        'string',
      );
      const bytes = serializeJsonBody(value, { threshold: 50 });
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(decoder.decode(bytes as Uint8Array)).toBe(JSON.stringify(value));
    });

    it.each([
      ['empty object', {}],
      ['empty array', []],
      ['empty string', ''],
      ['null', null],
      ['true', true],
      ['false', false],
      ['zero', 0],
      ['negative zero', -0],
      ['numbers', [1, -1.5, 1e21, 1e-7, 0.1 + 0.2, Number.MAX_VALUE]],
      ['non-finite numbers', [NaN, Infinity, -Infinity]],
      [
        'nested objects and arrays',
        { a: [1, { b: [[], {}, [null]], c: 'd' }], e: { f: { g: [true] } } },
      ],
      ['undefined at top level', undefined],
      ['function at top level', () => 1],
      ['symbol at top level', Symbol('s')],
      [
        'skipped object members',
        { a: undefined, b: () => 1, c: Symbol('s'), d: 1, e: undefined },
      ],
      ['all object members skipped', { a: undefined, b: () => 1 }],
      ['null array elements', [undefined, () => 1, Symbol('s'), 1]],
      ['sparse array', Object.assign([1], { 2: 3 })],
      ['date', { at: new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 6)) }],
      ['invalid date', { at: new Date(NaN) }],
      [
        'toJSON',
        {
          a: { toJSON: () => ({ replaced: true }) },
          b: { toJSON: (key: string) => `key:${key}` },
          c: [{ toJSON: (key: string) => `index:${key}` }],
        },
      ],
      [
        'toJSON returning undefined in object',
        { a: { toJSON: () => undefined } },
      ],
      ['toJSON returning undefined in array', [{ toJSON: () => undefined }]],
      ['top-level toJSON', { toJSON: () => [1, 'two'] }],
      ['top-level toJSON returning undefined', { toJSON: () => undefined }],
      [
        'function with toJSON',
        { f: Object.assign(() => 1, { toJSON: () => 'from toJSON' }) },
      ],
      ['primitive wrapper objects', [Object(3), Object('s'), Object(false)]],
      [
        'typed arrays',
        {
          u8: new Uint8Array([0, 1, 255]),
          f64: new Float64Array([1.5, -0, NaN]),
        },
      ],
      ['data view', new DataView(new ArrayBuffer(4))],
      ['map and set', { m: new Map([[1, 2]]), s: new Set([1]) }],
      [
        'class instance',
        new (class {
          a = 1;
          b = 'two';
        })(),
      ],
      ['null prototype object', Object.assign(Object.create(null), { a: 1 })],
      ['symbol keys', { [Symbol('s')]: 1, a: 2 }],
      [
        'non-enumerable properties',
        Object.defineProperty({ a: 1 }, 'hidden', {
          value: 2,
          enumerable: false,
        }),
      ],
      ['integer-like keys order', { b: 1, 2: 'two', a: 3, 1: 'one' }],
      [
        'shared references',
        (() => {
          const shared = { x: 1 };
          return { a: shared, b: [shared, shared] };
        })(),
      ],
      [
        'keys needing escapes',
        { '"': 1, '\\': 2, '\n': 3, '\u0000': 4, '\ud800': 5, é: 6, '😀': 7 },
      ],
      [
        'control characters',
        Array.from({ length: 0x20 }, (_, code) =>
          String.fromCharCode(code),
        ).join(''),
      ],
      ['quotes and backslashes', 'say "hi" \\ \\\\ \\"'],
      ['delete and line separators', '\u007f \u2028 \u2029'],
      ['non-ASCII', 'café ñ 日本語 Ω €'],
      ['astral characters', '😀 𝄞 👩‍👩‍👧'],
      ['lone high surrogate', 'a\ud800b'],
      ['lone low surrogate', 'a\udc00b'],
      ['reversed surrogates', '\udc00\ud800'],
      ['trailing high surrogate', 'abc\udbff'],
      ['leading low surrogate', '\udfffabc'],
      [
        'raw JSON',
        rawJSON
          ? [rawJSON('1e1000'), rawJSON('"é"'), { n: rawJSON('-0') }]
          : [],
      ],
    ])('matches JSON.stringify: %s', (_name, value) => {
      expectEquivalent(value);
    });

    it('calls each toJSON once', () => {
      let calls = 0;
      const value = {
        a: {
          toJSON() {
            calls++;
            return 'x';
          },
        },
      };
      expectEquivalent(value);
      calls = 0;
      serializeAsBytes(value);
      expect(calls).toBe(1);
    });

    it('throws for BigInt like JSON.stringify', () => {
      for (const value of [1n, { a: 1n }, [1n], Object(1n)]) {
        expect(() => JSON.stringify(value)).toThrow(TypeError);
        expect(() => serializeAsBytes(value)).toThrow(
          new TypeError('Do not know how to serialize a BigInt'),
        );
      }
    });

    it('serializes BigInt with toJSON like JSON.stringify', () => {
      const prototype = BigInt.prototype as { toJSON?: () => string };
      prototype.toJSON = function () {
        return this.toString();
      };
      try {
        expectEquivalent({ a: 12n, b: [3n] });
      } finally {
        delete prototype.toJSON;
      }
    });

    it('throws for cycles like JSON.stringify', () => {
      const object: Record<string, unknown> = { a: 1 };
      object.self = object;
      const array: unknown[] = [];
      array.push({ parent: array });
      const viaToJSON: Record<string, unknown> = {};
      viaToJSON.child = { toJSON: () => viaToJSON };

      for (const value of [object, array, { nested: object }, viaToJSON]) {
        expect(() => JSON.stringify(value)).toThrow(TypeError);
        expect(() => serializeAsBytes(value)).toThrow(TypeError);
        expect(() => serializeAsBytes(value)).toThrow(
          /^Converting circular structure to JSON/,
        );
      }
    });

    it('allows repeated references that are not cycles', () => {
      const leaf = { v: 1 };
      expectEquivalent([leaf, { leaf }, [leaf, [leaf]]]);
    });

    it('propagates errors thrown by toJSON', () => {
      const error = new Error('toJSON failed');
      expect(() =>
        serializeAsBytes({
          a: {
            toJSON() {
              throw error;
            },
          },
        }),
      ).toThrow(error);
    });

    describe('long strings across slice boundaries', () => {
      it.each([
        ['plain ASCII', 'A'.repeat(SLICE * 2 + 17)],
        ['base64-like', 'QUJD+/='.repeat(Math.ceil((SLICE * 3) / 7))],
        [
          'escape at the boundary',
          'a'.repeat(SLICE - 1) + '"\\\n' + 'b'.repeat(SLICE),
        ],
        [
          'surrogate pair across the boundary',
          'a'.repeat(SLICE - 1) + '😀' + 'b'.repeat(10),
        ],
        [
          'lone high surrogate at the boundary',
          'a'.repeat(SLICE - 1) + '\ud800' + 'b'.repeat(10),
        ],
        [
          'lone low surrogate after the boundary',
          'a'.repeat(SLICE) + '\udc00' + 'b'.repeat(10),
        ],
        ['two-byte text', 'é€😀'.repeat(SLICE)],
        ['control characters', '\u0001\u001f'.repeat(SLICE)],
      ])('%s', (_name, text) => {
        expectEquivalent({ data: text, [text.slice(0, 5)]: [text] });
      });
    });

    it('matches JSON.stringify on random values', () => {
      const random = createRandom(42);
      const alphabet = [
        'a',
        'Z',
        '0',
        ' ',
        '"',
        '\\',
        '/',
        '\n',
        '\t',
        '\u0000',
        '\u001f',
        '\u007f',
        'é',
        '€',
        '\u2028',
        '\u2029',
        '😀',
        '\ud800',
        '\udbff',
        '\udc00',
        '\udfff',
        '\ufffd',
        '\uffff',
      ];

      function randomString(): string {
        const length = Math.floor(random() * 12);
        let text = '';
        for (let i = 0; i < length; i++) {
          text += alphabet[Math.floor(random() * alphabet.length)];
        }
        return text;
      }

      function randomValue(depth: number): unknown {
        const pick = Math.floor(random() * (depth > 3 ? 7 : 10));
        switch (pick) {
          case 0:
            return null;
          case 1:
            return random() < 0.5;
          case 2:
            return [0, -0, 1.5, -1e300, NaN, Infinity][
              Math.floor(random() * 6)
            ];
          case 3:
          case 4:
            return randomString();
          case 5:
            return undefined;
          case 6:
            return new Date(Math.floor(random() * 1e13));
          case 7:
          case 8: {
            const object: Record<string, unknown> = {};
            const size = Math.floor(random() * 5);
            for (let i = 0; i < size; i++) {
              object[randomString()] = randomValue(depth + 1);
            }
            return object;
          }
          default:
            return Array.from({ length: Math.floor(random() * 5) }, () =>
              randomValue(depth + 1),
            );
        }
      }

      for (let i = 0; i < 2000; i++) {
        expectEquivalent(randomValue(0));
      }
    });
  });

  // Opt-in: allocates about 1 GB. Run with AI_SDK_TEST_LARGE_JSON_BODY=1.
  describe.runIf(process.env.AI_SDK_TEST_LARGE_JSON_BODY === '1')(
    'very large bodies',
    () => {
      it('serializes a flat 140M character two-byte string', () => {
        // A flat two-byte string of this length aborts the process in
        // JSON.stringify on affected Node versions (nodejs/node#66489).
        const length = 140_000_000;
        const data = JSON.parse(JSON.stringify('€' + 'a'.repeat(length - 1)));
        const value = {
          messages: [{ content: [{ type: 'image', data }] }],
        };

        const result = serializeJsonBody(value);

        expect(result).toBeInstanceOf(Uint8Array);
        const bytes = result as Uint8Array;
        const head = '{"messages":[{"content":[{"type":"image","data":"€aaa';
        const tail = 'aaa"}]}]}';
        const headLength = encoder.encode(head).length;
        expect(bytes.byteLength).toBe(headLength - 3 + (length - 1) + 6);
        expect(decoder.decode(bytes.subarray(0, headLength))).toBe(head);
        expect(decoder.decode(bytes.subarray(-tail.length))).toBe(tail);
        expect(bytes.every(byte => byte !== 0)).toBe(true);
        expect(bytes.byteLength).toBe(bytes.buffer.byteLength);
      }, 120_000);
    },
  );
});

// Small deterministic PRNG (mulberry32) so failures are reproducible.
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
