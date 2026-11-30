import { describe, expect, it } from 'vitest';
import {
  fishAudioSpeechModelIds,
  getFishAudioSpeechModelEntry,
} from './fish-audio-model-catalog';

describe('fish audio speech model catalog', () => {
  it('should declare drama-3 as multi-speaker', () => {
    expect(fishAudioSpeechModelIds).toContain('drama-3');
    expect(
      getFishAudioSpeechModelEntry('drama-3').capabilities.speech.multiSpeaker,
    ).toBe(true);
  });

  it('should treat s1 as an unknown model', () => {
    expect(fishAudioSpeechModelIds).not.toContain('s1');
    expect(
      getFishAudioSpeechModelEntry('s1').capabilities.speech,
    ).toMatchObject({ multiSpeaker: 'unknown', normalizeLoudness: 'unknown' });
  });
});
