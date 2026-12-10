export type KlingAIImageModelId = 'kling-image-4.0' | (string & {});

export function getKlingAIImageApiModelName(modelId: string): string {
  if (modelId.startsWith('kling-image-')) {
    return `kling-${modelId.slice('kling-image-'.length)}`;
  }
  return modelId;
}
