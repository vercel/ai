import { setTimeout as delay } from 'node:timers/promises';
import { fixture } from './observations';

/** Read packet boundaries, not arbitrary byte chunks: xAI expects raw Opus. */
export async function opusPackets(): Promise<Uint8Array[]> {
  const bytes = await fixture('galileo-opus.ogg');
  const packets: Uint8Array[] = [];
  let parts: Uint8Array[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    if (
      bytes.toString('ascii', offset, offset + 4) !== 'OggS' ||
      offset + 27 > bytes.length
    ) {
      throw new Error('Invalid Ogg page');
    }
    const count = bytes[offset + 26];
    if (offset + 27 + count > bytes.length)
      throw new Error('Truncated Ogg lacing');
    const sizes = bytes.subarray(offset + 27, offset + 27 + count);
    offset += 27 + count;
    for (const size of sizes) {
      if (offset + size > bytes.length) throw new Error('Truncated Ogg packet');
      parts.push(bytes.subarray(offset, offset + size));
      offset += size;
      if (size < 255) {
        packets.push(Buffer.concat(parts));
        parts = [];
      }
    }
  }
  if (
    parts.length ||
    Buffer.from(packets[0] ?? []).toString('ascii', 0, 8) !== 'OpusHead' ||
    Buffer.from(packets[1] ?? []).toString('ascii', 0, 8) !== 'OpusTags'
  ) {
    throw new Error('Not a complete Opus fixture');
  }
  return packets.slice(2);
}

export function packetStream(
  packets: Uint8Array[],
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream({
    async pull(controller) {
      if (index === packets.length) {
        controller.close();
        return;
      }
      controller.enqueue(packets[index++]);
      await delay(20);
    },
  });
}

/** Duplicate 16-bit mono samples into two interleaved channels without re-encoding. */
export function stereo(pcm: Uint8Array): Uint8Array {
  if (pcm.length % 2 !== 0) throw new Error('Incomplete PCM16 sample');
  const result = new Uint8Array(pcm.length * 2);
  for (let i = 0; i < pcm.length; i += 2) {
    result.set(pcm.subarray(i, i + 2), i * 2);
    result.set(pcm.subarray(i, i + 2), i * 2 + 2);
  }
  return result;
}
