import { describe, expect, it } from 'vitest';
import {
  createPartialJsonParser,
  parsePartialJson,
} from './parse-partial-json';

const documents = [
  '{"title":"Plan","content":"# Plan\\n\\nSay \\"hi\\" \\\\ \\u00e9\\ud83d\\ude00","tags":["a","b"]}',
  '{"nested":{"list":[{"a":1,"b":[true,false,null]},{"a":-2.5e-3}],"empty":{},"none":[]},"last":0}',
  ' [ 1 , -20 , "x" , { "y" : null } ] ',
  '"text"',
  '-12.5e+3',
  'true',
  'null',
  '{"__proto__":{"a":1},"b":2}',
  '{"constructor":{"prototype":{"a":1}}}',
  // Object keys with escapes.
  '{"say \\"hi\\"":"some text","b":{"c\\\\":[1,"d"]}}',
  '{"a\\":[":1}',
  // The open string is not the last key of its object.
  '{"b":"same","1":"same but longer","b":"replaced value"}',
  '{"files":[{"name":"a.ts","content":"const a = \\"x\\";\\n"},{"name":"b.ts","content":"let b;\\n"}]}',
];

const invalidDocuments = [
  '{"a":1}}',
  '{"a":"b"}"c',
  '[1,,2]',
  '{"a" 1,"b":2}',
  'nul1',
  '{"a":tru1,"b":"\\u00zz"}',
  '{"a":"raw\nline break in a long string","b":1}',
  '{"a":"bad \\q escape in a long string","b":1}',
  'plain text',
];

describe('createPartialJsonParser', () => {
  it.each([...documents, ...invalidDocuments])(
    'should match parsePartialJson after every chunk of %s',
    async text => {
      for (const chunkSize of [1, 2, 3, 7, text.length]) {
        const parser = createPartialJsonParser();

        for (let end = 0; end < text.length; end += chunkSize) {
          const actual = await parser.append(text.slice(end, end + chunkSize));
          const expected = await parsePartialJson(
            text.slice(0, end + chunkSize),
          );

          expect(actual).toEqual(expected);
          expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
        }
      }
    },
  );

  it('should only extend the open string when other values are equal to it', async () => {
    const texts = [
      '{"label":"\\u006fpen-string","0":"open-string"}',
      '{"label":"\\u005f___","0":"________"}',
      '{"0":"abcabc","label":"abcabc","1":"abcabc"}',
    ];

    for (const text of texts) {
      const parser = createPartialJsonParser();

      for (let end = 1; end <= text.length; end++) {
        expect(await parser.append(text[end - 1])).toEqual(
          await parsePartialJson(text.slice(0, end)),
        );
      }
    }
  });

  it('should return a new value for every chunk', async () => {
    const parser = createPartialJsonParser();

    const first = await parser.append('{"a":["b');
    const second = await parser.append('c');

    expect(first.value).toEqual({ a: ['b'] });
    expect(second.value).toEqual({ a: ['bc'] });
  });

  it('should not change earlier values when a string continues', async () => {
    const parser = createPartialJsonParser();
    const values = [];

    for (const chunk of ['{"a":[{"b":"1', '2', '3', '4']) {
      values.push((await parser.append(chunk)).value);
    }

    expect(values).toEqual([
      { a: [{ b: '1' }] },
      { a: [{ b: '12' }] },
      { a: [{ b: '123' }] },
      { a: [{ b: '1234' }] },
    ]);
  });

  it('should accept empty chunks', async () => {
    const parser = createPartialJsonParser();

    expect(await parser.append('')).toEqual(await parsePartialJson(''));
    expect((await parser.append('{"a":1')).value).toEqual({ a: 1 });
    expect((await parser.append('')).value).toEqual({ a: 1 });
  });
});
