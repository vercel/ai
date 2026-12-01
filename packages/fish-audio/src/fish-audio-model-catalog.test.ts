import { describe, expect, it } from 'vitest';
import { fishAudioModelCatalog } from './fish-audio-model-catalog';

describe('fish audio model catalog', () => {
  it('should list the current speech models', () => {
    expect(
      Object.keys(fishAudioModelCatalog).filter(
        id => fishAudioModelCatalog[id].capabilities?.speech != null,
      ),
    ).toEqual(['s2-pro', 's2.1-pro', 's2.1-pro-free', 'drama-3', 's3-pro']);
  });

  it('should declare drama-3 as multi-speaker', () => {
    expect(fishAudioModelCatalog['drama-3'].capabilities?.speech).toMatchObject(
      { multiSpeaker: true },
    );
  });
});
