import { InvalidArgumentError } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import {
  LARGE_JSON_BODY_THRESHOLD,
  serializeJsonBody,
  serializeLargeJsonBody,
} from './serialize-json-body';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Splices every non-empty string, so the escaping and encoding code sees all
// strings in the value.
function serializeAsBytes(value: unknown) {
  return serializeLargeJsonBody(value, { largeStringLength: 1 });
}

function expectEquivalent(value: unknown) {
  const expected = JSON.stringify(value);
  for (const actual of [
    serializeAsBytes(value),
    serializeJsonBody(value, { threshold: 0 }),
  ]) {
    if (typeof actual !== 'object') {
      expect(actual === expected).toBe(true);
      continue;
    }
    expect(actual).toBeInstanceOf(Uint8Array);
    expect(firstDifference(actual, encoder.encode(expected))).toBeUndefined();
    expect(actual.byteLength).toBe(actual.buffer.byteLength);
  }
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

function captureError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected an error');
}

function decodeResult(result: string | Uint8Array | undefined) {
  return typeof result === 'object' ? decoder.decode(result) : result;
}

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
      for (const value of [{ a: 1n }, cyclic]) {
        expect(() => serializeJsonBody(value)).toThrow(
          captureError(() => JSON.stringify(value)),
        );
      }
    });

    it('does not run getters while estimating', () => {
      let reads = 0;
      const value = {
        get x() {
          return ++reads;
        },
      };
      expect(serializeJsonBody(value)).toBe('{"x":1}');
      expect(reads).toBe(1);
    });

    it('treats values with accessors as large', () => {
      // A getter that replaces an already estimated field must not let a large
      // string reach JSON.stringify's fast path.
      const large = 'a'.repeat(1000);
      const value: Record<string, unknown> = { first: 'small' };
      value.second = {
        get replace() {
          value.first = large;
          return 1;
        },
      };
      const result = serializeJsonBody(value, { threshold: 64 });
      expect(result).toBe(
        JSON.stringify({ first: 'small', second: { replace: 1 } }),
      );
    });

    it('stops estimating wide arrays and cycles early', () => {
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      const start = performance.now();
      // The output would pass the maximum string length, so this throws like
      // the slow path of JSON.stringify instead of aborting.
      expect(() => serializeJsonBody(new Array(2 ** 31))).toThrow(RangeError);
      expect(() => serializeJsonBody(cyclic)).toThrow(TypeError);
      expect(performance.now() - start).toBeLessThan(1000);
    });

    it('does not run toJSON getters while estimating', () => {
      const build = (inherited: boolean) => {
        const value: Record<string, unknown> = { first: 'small' };
        const hook = {
          get() {
            value.first = 'replaced';
            return undefined;
          },
        };
        const later = inherited ? Object.create({}) : {};
        Object.defineProperty(
          inherited ? Object.getPrototypeOf(later) : later,
          'toJSON',
          hook,
        );
        later.x = 1;
        value.later = later;
        return value;
      };
      for (const inherited of [false, true]) {
        expect(serializeJsonBody(build(inherited))).toBe(
          JSON.stringify(build(inherited)),
        );
      }
    });

    it('does not run array element getters while estimating', () => {
      const build = () => {
        let reads = 0;
        const value: Record<string, unknown> = { first: 'small' };
        const later: unknown[] = [];
        Object.defineProperty(later, 0, {
          enumerable: true,
          get() {
            reads++;
            value.first = 'x'.repeat(1000);
            return 1;
          },
        });
        value.later = later;
        return { value, reads: () => reads };
      };
      const actual = build();
      const expected = build();
      expect(serializeJsonBody(actual.value, { threshold: 64 })).toBe(
        JSON.stringify(expected.value),
      );
      expect(actual.reads()).toBe(1);
    });

    it('does not run inherited getters for array holes while estimating', () => {
      let reads = 0;
      // Restored in the finally block below.
      // eslint-disable-next-line no-extend-native
      Object.defineProperty(Array.prototype, 1, {
        configurable: true,
        get() {
          reads++;
          return 'inherited';
        },
      });
      try {
        const array = Object.assign([0], { 2: 2 });
        expect(serializeJsonBody(array)).toBe('[0,"inherited",2]');
        expect(serializeJsonBody({ value: array })).toBe(
          '{"value":[0,"inherited",2]}',
        );
        expect(reads).toBe(2);
      } finally {
        delete (Array.prototype as unknown as Record<number, unknown>)[1];
      }
    });

    it('does not run inherited array setters while estimating', () => {
      const value: Record<string, unknown> = { first: 'small', nested: [[1]] };
      let writes = 0;
      // Restored in the finally block below.
      // eslint-disable-next-line no-extend-native
      Object.defineProperty(Array.prototype, 1, {
        configurable: true,
        set() {
          writes++;
          value.first = 'x'.repeat(1000);
        },
      });
      try {
        const result = serializeJsonBody(value, { threshold: 64 });
        expect(writes).toBe(0);
        expect(result).toBe('{"first":"small","nested":[[1]]}');
      } finally {
        delete (Array.prototype as unknown as Record<number, unknown>)[1];
      }
    });

    it('returns the JSON.stringify string without Web Crypto', () => {
      vi.stubGlobal('crypto', undefined);
      try {
        const value = { at: new Date(0), data: 'x'.repeat(70_000) };
        const result = serializeJsonBody(value, { threshold: 0 });
        expect(typeof result).toBe('string');
        expect(result === JSON.stringify(value)).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('does not use Math.random while serializing', () => {
      const random = vi.spyOn(Math, 'random');
      try {
        serializeJsonBody({ data: 'x'.repeat(70_000) }, { threshold: 0 });
        vi.stubGlobal('crypto', undefined);
        serializeJsonBody({ data: 'x'.repeat(70_000) }, { threshold: 0 });
        expect(random).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
        random.mockRestore();
      }
    });

    it('keeps deeply nested small bodies on JSON.stringify', () => {
      // Deep enough to need ancestor tracking for cycle detection. The safe
      // path would return bytes for the 70 Ki-character string.
      let value: unknown = 'x'.repeat(70_000);
      for (let i = 0; i < 1000; i++) {
        value = [value];
      }
      const result = serializeJsonBody(value);
      expect(typeof result).toBe('string');
      expect(result === JSON.stringify(value)).toBe(true);
    });

    it.each([
      ['date', { at: new Date(0) }],
      ['toJSON', { a: { toJSON: () => 'x' } }],
      [
        'class instance',
        {
          a: new (class {
            b = 1;
          })(),
        },
      ],
      [
        'typed array with a replaced length',
        Object.defineProperty(new Uint8Array(2), 'length', { value: 'x' }),
      ],
    ])('uses the safe path for %s', (_name, value) => {
      expect(serializeJsonBody(value)).toBe(JSON.stringify(value));
    });

    it('returns bytes for large strings produced by toJSON', () => {
      const value = { a: { toJSON: () => 'x'.repeat(70_000) } };
      const result = serializeJsonBody(value);
      expect(result).toBeInstanceOf(Uint8Array);
      expect(decodeResult(result) === JSON.stringify(value)).toBe(true);
    });

    it('clamps high thresholds', () => {
      const value = { data: 'a'.repeat(64 * 1024 * 1024 + 1) };
      expect(serializeJsonBody(value, { threshold: 1e12 })).toBeInstanceOf(
        Uint8Array,
      );
    });

    it.each([NaN, Infinity, -1, '1' as unknown as number])(
      'rejects threshold %s',
      threshold => {
        expect(() => serializeJsonBody({}, { threshold })).toThrow(
          InvalidArgumentError,
        );
      },
    );
  });

  describe('over the threshold', () => {
    it('returns bytes when the body has a large string', () => {
      const value = { data: 'x'.repeat(70_000) };
      expect(typeof serializeJsonBody(value, { threshold: 100_000 })).toBe(
        'string',
      );
      const bytes = serializeJsonBody(value, { threshold: 50 });
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(
        decoder.decode(bytes as Uint8Array) === JSON.stringify(value),
      ).toBe(true);
    });

    it('returns the string when no string is large', () => {
      const value = { data: ['x'.repeat(1000), 'y'.repeat(1000)] };
      const result = serializeJsonBody(value, { threshold: 50 });
      expect(result).toBe(JSON.stringify(value));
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
        expect(() => serializeAsBytes(value)).toThrow(
          captureError(() => JSON.stringify(value)),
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
        expect(() => serializeAsBytes(value)).toThrow(
          captureError(() => JSON.stringify(value)),
        );
      }
    });

    it('allows repeated references that are not cycles', () => {
      const leaf = { v: 1 };
      expectEquivalent([leaf, { leaf }, [leaf, [leaf]]]);
    });

    it('falls back to JSON.stringify when the body contains the placeholder prefix', () => {
      const value = {
        decoy: '__ai_sdk_large_string_fixed_0',
        data: 'x'.repeat(50),
      };
      const result = serializeLargeJsonBody(value, {
        largeStringLength: 40,
        placeholderId: () => 'fixed',
      });
      expect(result).toBe(JSON.stringify(value));
    });

    it('runs toJSON again when the body contains the placeholder prefix', () => {
      // Documented exception: the second serialization calls toJSON again.
      let calls = 0;
      const value = {
        decoy: '__ai_sdk_large_string_fixed_0',
        data: {
          toJSON: () => (++calls === 1 ? 'x'.repeat(50) : 'second call'),
        },
      };
      const result = serializeLargeJsonBody(value, {
        largeStringLength: 40,
        placeholderId: () => 'fixed',
      });
      expect(result).toBe(
        '{"decoy":"__ai_sdk_large_string_fixed_0","data":"second call"}',
      );
      expect(calls).toBe(2);
    });

    it('matches JSON.stringify when toJSON changes the value', () => {
      // Each case builds a fresh value, since serializing mutates it.
      const deletesItself = () => {
        const value: Record<string, unknown> = {};
        value.a = {
          toJSON() {
            delete value.a;
            return 'A';
          },
        };
        value.b = { toJSON: () => 'B' };
        return value;
      };
      const appendsToArray = () => {
        const value: unknown[] = [];
        value.push({
          toJSON() {
            value.push('appended');
            return 'first';
          },
        });
        return value;
      };
      for (const build of [deletesItself, appendsToArray]) {
        expect(
          decodeResult(
            serializeLargeJsonBody(build(), { largeStringLength: 1 }),
          ),
        ).toBe(JSON.stringify(build()));
      }
    });

    it('matches JSON.stringify for unusual toJSON and wrapper objects', () => {
      const toJSON = Object.assign(() => 'called', { call: 1 });
      const booleanObject = Object.assign(Object(false), {
        valueOf: () => true,
      });
      const impostor = Object.create(Number.prototype);
      expectEquivalent({ a: { toJSON }, b: booleanObject, c: impostor });
    });

    it('matches the UTF-8 encoding of JSON.stringify for raw JSON with lone surrogates', () => {
      if (rawJSON === undefined) {
        return;
      }
      expectEquivalent([rawJSON('"\ud800"'), 'text']);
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

    it('matches JSON.stringify without Buffer or String.prototype.isWellFormed', () => {
      const prototype = String.prototype as { isWellFormed?: unknown };
      const isWellFormed = prototype.isWellFormed;
      vi.stubGlobal('Buffer', undefined);
      delete prototype.isWellFormed;
      try {
        expectEquivalent({
          ascii: 'plain',
          escapes: 'say "hi" \\ \n \u0001',
          unicode: 'é€😀 \ud800 \udc00 x',
          raw: rawJSON ? rawJSON('"\ud800"') : null,
        });
      } finally {
        vi.unstubAllGlobals();
        prototype.isWellFormed = isWellFormed;
      }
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
