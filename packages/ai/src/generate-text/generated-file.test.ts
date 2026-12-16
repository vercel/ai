import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { DefaultGeneratedFile } from './generated-file';

describe('DefaultGeneratedFile', () => {
  it('handles standard Uint8Array data', () => {
    const file = new DefaultGeneratedFile({
      data: new Uint8Array([72, 101, 108, 108, 111]),
      mediaType: 'text/plain',
    });

    expect(file.base64).toBe('SGVsbG8=');
    expect(file.uint8Array).toEqual(new Uint8Array([72, 101, 108, 108, 111]));
    expect(file.text).toBe('Hello');
  });

  it('handles base64 string data', () => {
    const file = new DefaultGeneratedFile({
      data: 'SGVsbG8=',
      mediaType: 'text/plain',
    });

    expect(file.base64).toBe('SGVsbG8=');
    expect(file.uint8Array).toEqual(new Uint8Array([72, 101, 108, 108, 111]));
    expect(file.text).toBe('Hello');
  });

  it('decodes multi-byte UTF-8 text from base64 and Uint8Array', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><text>Field &amp; Flour — 世界</text></svg>';
    const bytes = new TextEncoder().encode(svg);
    const base64 = Buffer.from(bytes).toString('base64');

    const fromBase64 = new DefaultGeneratedFile({
      data: base64,
      mediaType: 'image/svg+xml',
    });
    expect(fromBase64.text).toBe(svg);
    // Repeated reads return the cached value
    expect(fromBase64.text).toBe(svg);

    const fromBytes = new DefaultGeneratedFile({
      data: bytes,
      mediaType: 'image/svg+xml',
    });
    expect(fromBytes.text).toBe(svg);
  });

  it('handles cross-realm Uint8Array data', () => {
    const realmBytes = vm.runInNewContext(
      'new Uint8Array([72, 101, 108, 108, 111])',
    );
    expect(realmBytes instanceof Uint8Array).toBe(false);

    const file = new DefaultGeneratedFile({
      data: realmBytes,
      mediaType: 'text/plain',
    });

    expect(typeof file.base64).toBe('string');
    expect(file.base64).toBe('SGVsbG8=');
    expect(file.uint8Array).toBeInstanceOf(Uint8Array);
    expect(file.uint8Array).toEqual(new Uint8Array([72, 101, 108, 108, 111]));
  });

  it('handles cross-realm ArrayBuffer data', () => {
    const realmBuffer = vm.runInNewContext(
      'new Uint8Array([72, 101, 108, 108, 111]).buffer',
    );
    expect(realmBuffer instanceof ArrayBuffer).toBe(false);

    const file = new DefaultGeneratedFile({
      data: realmBuffer,
      mediaType: 'text/plain',
    });

    expect(typeof file.base64).toBe('string');
    expect(file.base64).toBe('SGVsbG8=');
    expect(file.uint8Array).toBeInstanceOf(Uint8Array);
    expect(file.uint8Array).toEqual(new Uint8Array([72, 101, 108, 108, 111]));
  });
});
