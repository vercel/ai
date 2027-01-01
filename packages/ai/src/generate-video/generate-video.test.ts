import {
  APICallError,
  type Experimental_VideoModelV4 as VideoModelV4,
  type Experimental_VideoModelV4CallOptions as VideoModelV4CallOptions,
  type Experimental_VideoModelV4VideoData as VideoModelV4VideoData,
  type Experimental_VideoModelV4OperationWebhook as VideoModelV4OperationWebhook,
  type SharedV4ProviderMetadata,
} from '@ai-sdk/provider';
import { convertBase64ToUint8Array } from '@ai-sdk/provider-utils';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  test,
  vi,
  vitest,
} from 'vitest';
import * as logWarningsModule from '../logger/log-warnings';
import { MockVideoModelV4 } from '../test/mock-video-model-v4';
import type { Warning } from '../types/warning';
import { experimental_generateVideo } from './generate-video';

const prompt = 'a cat walking on a beach';
const testDate = new Date(2024, 0, 1);

const mp4Base64 = 'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE=';
const webmBase64 = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2Vib';

vi.mock('../version', () => {
  return {
    VERSION: '0.0.0-test',
  };
});

const createMockResponse = (options: {
  videos: VideoModelV4VideoData[];
  warnings?: Warning[];
  timestamp?: Date;
  modelId?: string;
  providerMetadata?: SharedV4ProviderMetadata;
  headers?: Record<string, string>;
}) => ({
  videos: options.videos,
  warnings: options.warnings ?? [],
  providerMetadata: options.providerMetadata ?? {
    testProvider: {
      videos: options.videos.map(() => null),
    },
  },
  response: {
    timestamp: options.timestamp ?? new Date(),
    modelId: options.modelId ?? 'test-model-id',
    headers: options.headers ?? {},
  },
});

describe('experimental_generateVideo', () => {
  let logWarningsSpy: ReturnType<typeof vitest.spyOn>;
  const originalFetch = global.fetch;

  beforeEach(() => {
    logWarningsSpy = vitest
      .spyOn(logWarningsModule, 'logWarnings')
      .mockImplementation(() => {});

    global.fetch = vi.fn(async () => {
      return new Response(convertBase64ToUint8Array(mp4Base64), {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    }) as typeof fetch;
  });

  afterEach(() => {
    logWarningsSpy.mockRestore();
    global.fetch = originalFetch;
  });

  it('returns upload confirmations without downloading or synthesizing files', async () => {
    const download = vi.fn();
    const result = await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: async () =>
          createMockResponse({
            videos: [{ type: 'uploaded', mediaType: 'video/mp4' }],
            warnings: [{ type: 'other', message: 'upload warning' }],
            providerMetadata: { testProvider: { requestId: 'uploaded-1' } },
          }),
      }),
      prompt,
      download,
    });
    expect(result.videos).toEqual([]);
    expect(result.uploadedVideos).toBe(1);
    expect(download).not.toHaveBeenCalled();
    expect(result.providerMetadata).toEqual({
      testProvider: { requestId: 'uploaded-1' },
    });
    expect(result.warnings).toContainEqual({
      type: 'other',
      message: 'upload warning',
    });
    expect(result.responses).toHaveLength(1);
    expect(() => result.video).toThrow('Use uploadedVideos instead of video.');
    expect(JSON.parse(JSON.stringify(result))).toMatchObject({
      uploadedVideos: 1,
      videos: [],
    });
    expect({ ...result }).toMatchObject({ uploadedVideos: 1, videos: [] });
    expect(Object.assign({}, result)).not.toHaveProperty('video');
    expect(structuredClone(result)).toMatchObject({
      uploadedVideos: 1,
      videos: [],
    });
  });

  it('counts uploads alongside downloadable videos across calls', async () => {
    let call = 0;
    const result = await experimental_generateVideo({
      model: new MockVideoModelV4({
        maxVideosPerCall: 1,
        doGenerate: async () =>
          createMockResponse({
            videos:
              ++call === 1
                ? [{ type: 'uploaded', mediaType: 'video/mp4' }]
                : [{ type: 'base64', data: mp4Base64, mediaType: 'video/mp4' }],
          }),
      }),
      prompt,
      n: 2,
    });
    expect(result.uploadedVideos).toBe(1);
    expect(result.videos).toHaveLength(1);
    expect(result.video.base64).toBe(mp4Base64);
    expect(Object.getOwnPropertyDescriptor(result, 'video')).toMatchObject({
      enumerable: true,
      value: result.video,
    });
    expect(JSON.parse(JSON.stringify(result))).toHaveProperty('video');

    expect(result.responses).toHaveLength(2);
  });

  it('accepts uploaded outcomes through the asynchronous start/status flow', async () => {
    const download = vi.fn();
    const result = await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: undefined,
        doStart: async () => ({
          operation: { requestId: 'uploaded-1' },
          warnings: [],
          response: { timestamp: testDate, modelId: 'test-model', headers: {} },
        }),
        doStatus: async () => ({
          status: 'completed',
          ...createMockResponse({
            videos: [{ type: 'uploaded', mediaType: 'video/mp4' }],
          }),
        }),
      }),
      prompt,
      download,
      poll: { intervalMs: 0 },
    });
    expect(result.uploadedVideos).toBe(1);
    expect(result.videos).toEqual([]);
    expect(download).not.toHaveBeenCalled();
  });

  it('should send args to doGenerate', async () => {
    const abortController = new AbortController();
    const abortSignal = abortController.signal;

    let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];

    await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: async args => {
          capturedArgs = args;
          return createMockResponse({
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
          });
        },
      }),
      prompt,
      aspectRatio: '16:9',
      resolution: '1920x1080',
      duration: 5,
      fps: 30,
      seed: 12345,
      providerOptions: {
        'mock-provider': {
          loop: true,
        },
      },
      headers: {
        'custom-request-header': 'request-header-value',
      },
      abortSignal,
    });

    expect(capturedArgs).toStrictEqual({
      n: 1,
      prompt,
      image: undefined,
      frameImages: undefined,
      inputReferences: undefined,
      aspectRatio: '16:9',
      resolution: '1920x1080',
      duration: 5,
      fps: 30,
      generateAudio: undefined,
      seed: 12345,
      providerOptions: { 'mock-provider': { loop: true } },
      headers: {
        'custom-request-header': 'request-header-value',
        'user-agent': 'ai/0.0.0-test',
      },
      abortSignal,
    });
  });

  it('should return warnings', async () => {
    const result = await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: async () =>
          createMockResponse({
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [
              {
                type: 'other',
                message: 'Setting is not supported',
              },
            ],
          }),
      }),
      prompt,
    });

    expect(result.warnings).toStrictEqual([
      {
        type: 'other',
        message: 'Setting is not supported',
      },
    ]);
  });

  it('should call logWarnings with the correct warnings', async () => {
    const expectedWarnings: Warning[] = [
      {
        type: 'other',
        message: 'Setting is not supported',
      },
      {
        type: 'unsupported',
        feature: 'duration',
        details: 'Duration parameter not supported',
      },
    ];

    await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: async () =>
          createMockResponse({
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: expectedWarnings,
          }),
      }),
      prompt,
    });

    expect(logWarningsSpy).toHaveBeenCalledOnce();
    expect(logWarningsSpy).toHaveBeenCalledWith({
      warnings: expectedWarnings,
      provider: 'mock-provider',
      model: 'mock-model-id',
    });
  });

  it('should not call logWarnings when no warnings are present', async () => {
    await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: async () =>
          createMockResponse({
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
          }),
      }),
      prompt,
    });

    expect(logWarningsSpy).not.toHaveBeenCalled();
  });

  describe('base64 video data', () => {
    it('should return generated videos with correct mime types', async () => {
      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async () =>
            createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                { type: 'base64', data: webmBase64, mediaType: 'video/webm' },
              ],
            }),
        }),
        prompt,
      });

      expect(result.videos.length).toBe(2);
      expect(result.videos[0].mediaType).toBe('video/mp4');
      expect(result.videos[1].mediaType).toBe('video/webm');
    });

    it('should return the first video', async () => {
      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async () =>
            createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                { type: 'base64', data: webmBase64, mediaType: 'video/webm' },
              ],
            }),
        }),
        prompt,
      });

      expect(result.video.mediaType).toBe('video/mp4');
    });
  });

  describe('binary video data', () => {
    it('should return generated videos', async () => {
      const binaryData = convertBase64ToUint8Array(mp4Base64);

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async () =>
            createMockResponse({
              videos: [
                { type: 'binary', data: binaryData, mediaType: 'video/mp4' },
              ],
            }),
        }),
        prompt,
      });

      expect(result.videos.length).toBe(1);
      expect(result.video.uint8Array).toStrictEqual(binaryData);
    });
  });

  describe('URL video data', () => {
    it('should fetch and return videos from URLs', async () => {
      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async () =>
            createMockResponse({
              videos: [
                {
                  type: 'url',
                  url: 'https://example.com/video.mp4',
                  mediaType: 'video/mp4',
                },
              ],
            }),
        }),
        prompt,
      });

      expect(global.fetch).toHaveBeenCalled();
      expect(result.videos.length).toBe(1);
    });

    it('should throw DownloadError when fetch fails', async () => {
      (global.fetch as ReturnType<typeof vi.fn>).mockImplementationOnce(
        async () => {
          return new Response(null, { status: 404, statusText: 'Not Found' });
        },
      );

      await expect(
        experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: async () =>
              createMockResponse({
                videos: [
                  {
                    type: 'url',
                    url: 'https://example.com/video.mp4',
                    mediaType: 'video/mp4',
                  },
                ],
              }),
          }),
          prompt,
        }),
      ).rejects.toThrow(
        'Failed to download https://example.com/video.mp4: 404 Not Found',
      );
    });

    it('should detect mediaType via signature when provider and download return application/octet-stream', async () => {
      // Mock fetch to return octet-stream content-type (simulating CDN behavior)
      (global.fetch as ReturnType<typeof vi.fn>).mockImplementationOnce(
        async () => {
          return new Response(convertBase64ToUint8Array(mp4Base64), {
            status: 200,
            headers: { 'content-type': 'application/octet-stream' },
          });
        },
      );

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async () =>
            createMockResponse({
              videos: [
                {
                  type: 'url',
                  url: 'https://example.com/video',
                  // Provider also returns octet-stream (or could be empty)
                  mediaType: 'application/octet-stream',
                },
              ],
            }),
        }),
        prompt,
      });

      // Should detect MP4 from file signature, not use octet-stream
      expect(result.video.mediaType).toBe('video/mp4');
    });
  });

  describe('when several calls are required', () => {
    it('should generate videos', async () => {
      let callCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          maxVideosPerCall: 2,
          doGenerate: async options => {
            switch (callCount++) {
              case 0:
                expect(options.n).toBe(2);
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                });
              case 1:
                expect(options.n).toBe(1);
                return createMockResponse({
                  videos: [
                    {
                      type: 'base64',
                      data: webmBase64,
                      mediaType: 'video/webm',
                    },
                  ],
                });
              default:
                throw new Error('Unexpected call');
            }
          },
        }),
        prompt,
        n: 3,
      });

      expect(result.videos.length).toBe(3);
    });

    it('should aggregate warnings', async () => {
      const warning1: Warning = {
        type: 'other',
        message: 'Warning from call 1',
      };
      const warning2: Warning = {
        type: 'other',
        message: 'Warning from call 2',
      };

      let callCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          maxVideosPerCall: 1,
          doGenerate: async () => {
            switch (callCount++) {
              case 0:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  warnings: [warning1],
                });
              case 1:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  warnings: [warning2],
                });
              default:
                throw new Error('Unexpected call');
            }
          },
        }),
        prompt,
        n: 2,
      });

      expect(result.warnings).toStrictEqual([warning1, warning2]);
    });

    test.each([
      ['sync method', () => 2],
      ['async method', async () => 2],
    ])(
      'should generate with maxVideosPerCall = %s',
      async (_, maxVideosPerCall) => {
        let callCount = 0;
        const maxVideosPerCallMock = vitest.fn(maxVideosPerCall);

        const result = await experimental_generateVideo({
          model: new MockVideoModelV4({
            maxVideosPerCall: maxVideosPerCallMock,
            doGenerate: async options => {
              switch (callCount++) {
                case 0:
                  expect(options.n).toBe(2);
                  return createMockResponse({
                    videos: [
                      {
                        type: 'base64',
                        data: mp4Base64,
                        mediaType: 'video/mp4',
                      },
                      {
                        type: 'base64',
                        data: mp4Base64,
                        mediaType: 'video/mp4',
                      },
                    ],
                  });
                case 1:
                  expect(options.n).toBe(1);
                  return createMockResponse({
                    videos: [
                      {
                        type: 'base64',
                        data: webmBase64,
                        mediaType: 'video/webm',
                      },
                    ],
                  });
                default:
                  throw new Error('Unexpected call');
              }
            },
          }),
          prompt,
          n: 3,
        });

        expect(result.videos.length).toBe(3);
        expect(maxVideosPerCallMock).toHaveBeenCalledTimes(1);
        expect(maxVideosPerCallMock).toHaveBeenCalledWith({
          modelId: 'mock-model-id',
        });
      },
    );
  });

  describe('error handling', () => {
    it('should throw NoVideoGeneratedError when no videos are returned', async () => {
      await expect(
        experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: async () =>
              createMockResponse({
                videos: [],
                timestamp: testDate,
              }),
          }),
          prompt,
        }),
      ).rejects.toMatchObject({
        name: 'AI_NoVideoGeneratedError',
        message: 'No video generated.',
        responses: [
          {
            timestamp: testDate,
            modelId: expect.any(String),
          },
        ],
      });
    });

    it('should include response headers in error when no videos generated', async () => {
      await expect(
        experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: async () =>
              createMockResponse({
                videos: [],
                timestamp: testDate,
                headers: {
                  'custom-response-header': 'response-header-value',
                },
              }),
          }),
          prompt,
        }),
      ).rejects.toMatchObject({
        name: 'AI_NoVideoGeneratedError',
        message: 'No video generated.',
        responses: [
          {
            timestamp: testDate,
            modelId: expect.any(String),
            headers: {
              'custom-response-header': 'response-header-value',
            },
          },
        ],
      });
    });
  });

  it('should return response metadata', async () => {
    const testHeaders = { 'x-test': 'value' };

    const result = await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: async () =>
          createMockResponse({
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            timestamp: testDate,
            modelId: 'test-model',
            headers: testHeaders,
          }),
      }),
      prompt,
    });

    expect(result.responses).toStrictEqual([
      {
        timestamp: testDate,
        modelId: 'test-model',
        headers: testHeaders,
        providerMetadata: {
          testProvider: {
            videos: [null],
          },
        },
      },
    ]);
  });

  it('should return provider metadata', async () => {
    const result = await experimental_generateVideo({
      model: new MockVideoModelV4({
        doGenerate: async () =>
          createMockResponse({
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            timestamp: testDate,
            modelId: 'test-model',
            providerMetadata: {
              testProvider: {
                videos: [{ seed: 12345, duration: 5 }],
              },
            },
            headers: {},
          }),
      }),
      prompt,
    });

    expect(result.providerMetadata).toStrictEqual({
      testProvider: {
        videos: [{ seed: 12345, duration: 5 }],
      },
    });
  });

  describe('provider metadata merging', () => {
    it.each(['__proto__', 'constructor', 'toString'])(
      'merges metadata for provider %s as an own property',
      async providerName => {
        let callCount = 0;
        const result = await experimental_generateVideo({
          model: new MockVideoModelV4({
            maxVideosPerCall: 1,
            doGenerate: async () =>
              createMockResponse({
                videos: [
                  { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                ],
                providerMetadata: {
                  [providerName]: { videos: [{ seed: ++callCount }] },
                },
              }),
          }),
          prompt,
          n: 2,
        });

        expect(Object.getPrototypeOf(result.providerMetadata)).toBe(
          Object.prototype,
        );
        expect(Object.hasOwn(result.providerMetadata, providerName)).toBe(true);
        expect(Object.entries(result.providerMetadata)).toStrictEqual([
          [providerName, { videos: [{ seed: 1 }, { seed: 2 }] }],
        ]);
      },
    );

    it('should merge provider metadata from multiple calls', async () => {
      let callCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          maxVideosPerCall: 1,
          doGenerate: async () => {
            switch (callCount++) {
              case 0:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  providerMetadata: {
                    testProvider: {
                      videos: [{ seed: 111 }],
                    },
                  },
                });
              case 1:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  providerMetadata: {
                    testProvider: {
                      videos: [{ seed: 222 }],
                    },
                  },
                });
              default:
                throw new Error('Unexpected call');
            }
          },
        }),
        prompt,
        n: 2,
      });

      expect(result.providerMetadata).toStrictEqual({
        testProvider: {
          videos: [{ seed: 111 }, { seed: 222 }],
        },
      });
    });

    it('should handle gateway provider metadata', async () => {
      let callCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          maxVideosPerCall: 1,
          doGenerate: async () => {
            switch (callCount++) {
              case 0:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  providerMetadata: {
                    gateway: {
                      videos: [{ seed: 111 }],
                      routing: { provider: 'fal' },
                    },
                  },
                });
              case 1:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  providerMetadata: {
                    gateway: {
                      videos: [{ seed: 222 }],
                      cost: '0.08',
                    },
                  },
                });
              default:
                throw new Error('Unexpected call');
            }
          },
        }),
        prompt,
        n: 2,
      });

      // Gateway metadata is merged like any other provider
      expect(result.providerMetadata.gateway).toStrictEqual({
        videos: [{ seed: 111 }, { seed: 222 }],
        routing: { provider: 'fal' },
        cost: '0.08',
      });
    });

    it('should handle undefined providerMetadata', async () => {
      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async () => ({
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            providerMetadata: undefined,
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
        }),
        prompt,
      });

      expect(result.providerMetadata).toStrictEqual({});
    });

    it('should preserve per-call providerMetadata in responses array', async () => {
      let callCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          maxVideosPerCall: 1,
          doGenerate: async () => {
            switch (callCount++) {
              case 0:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  providerMetadata: {
                    testProvider: {
                      videos: [{ seed: 111, duration: 5 }],
                      requestId: 'req-001',
                    },
                  },
                });
              case 1:
                return createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                  providerMetadata: {
                    testProvider: {
                      videos: [{ seed: 222, duration: 8 }],
                      requestId: 'req-002',
                    },
                  },
                });
              default:
                throw new Error('Unexpected call');
            }
          },
        }),
        prompt,
        n: 2,
      });

      // Verify per-call metadata is preserved in responses array
      expect(result.responses).toHaveLength(2);
      expect(result.responses[0].providerMetadata).toStrictEqual({
        testProvider: {
          videos: [{ seed: 111, duration: 5 }],
          requestId: 'req-001',
        },
      });
      expect(result.responses[1].providerMetadata).toStrictEqual({
        testProvider: {
          videos: [{ seed: 222, duration: 8 }],
          requestId: 'req-002',
        },
      });

      // Top-level merged metadata still works
      expect(result.providerMetadata).toStrictEqual({
        testProvider: {
          videos: [
            { seed: 111, duration: 5 },
            { seed: 222, duration: 8 },
          ],
          requestId: 'req-002', // Last call wins for non-array fields
        },
      });
    });
  });

  describe('prompt normalization', () => {
    it('should handle string prompt', async () => {
      let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a simple text prompt',
      });

      expect(capturedArgs.prompt).toBe('a simple text prompt');
      expect(capturedArgs.image).toBeUndefined();
    });

    it('should handle object prompt with text and image', async () => {
      let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];
      const imageBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          text: 'image to video prompt',
          image: imageBase64,
        },
      });

      expect(capturedArgs.prompt).toBe('image to video prompt');
      expect(capturedArgs.image).toBeDefined();
    });

    it('should handle URL image in prompt', async () => {
      let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          image: 'https://example.com/image.png',
        },
      });

      expect(capturedArgs.image).toStrictEqual({
        type: 'url',
        url: 'https://example.com/image.png',
      });
    });

    it('should handle data URL image in prompt', async () => {
      let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];
      const pngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';
      const dataUrl = `data:image/png;base64,${pngBase64}`;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          image: dataUrl,
        },
      });

      expect(capturedArgs.image).toStrictEqual({
        type: 'file',
        data: convertBase64ToUint8Array(pngBase64),
        mediaType: 'image/png',
      });
    });

    it('should handle Uint8Array image in prompt', async () => {
      let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];
      const pngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';
      const uint8Array = convertBase64ToUint8Array(pngBase64);

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          image: uint8Array,
        },
      });

      expect(capturedArgs.image).toBeDefined();
      expect(capturedArgs.image?.type).toBe('file');
    });

    it('should detect image mediaType from raw base64 string via signature detection', async () => {
      let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];
      // Raw base64 PNG (not a data URL) - must be detected via signature
      const pngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          image: pngBase64,
        },
      });

      expect(capturedArgs.image).toStrictEqual({
        type: 'file',
        data: convertBase64ToUint8Array(pngBase64),
        mediaType: 'image/png',
      });
    });

    it('should detect image mediaType from Uint8Array via signature detection', async () => {
      let capturedArgs!: Parameters<NonNullable<VideoModelV4['doGenerate']>>[0];
      // JPEG magic bytes: 0xFF 0xD8 0xFF
      const jpegBytes = new Uint8Array([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
      ]);

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          image: jpegBytes,
        },
      });

      expect(capturedArgs.image).toBeDefined();
      expect(capturedArgs.image?.type).toBe('file');
      if (capturedArgs.image?.type === 'file') {
        expect(capturedArgs.image.mediaType).toBe('image/jpeg');
      }
    });
  });

  describe('doStart/doStatus flow', () => {
    it('should retry status without restarting the operation when poll is omitted', async () => {
      let startCallCount = 0;
      let statusCallCount = 0;

      vi.useFakeTimers();

      try {
        const resultPromise = experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: async () => {
              throw new Error('doGenerate should not be called');
            },
            doStart: async () => {
              startCallCount++;
              return {
                operation: 'op-1',
                warnings: [],
                response: {
                  timestamp: new Date(),
                  modelId: 'test-model-id',
                  headers: {},
                },
              };
            },
            doStatus: async () => {
              if (++statusCallCount === 1) {
                throw new APICallError({
                  message: 'temporary status failure',
                  url: 'https://example.com/status',
                  requestBodyValues: {},
                  statusCode: 500,
                  responseHeaders: { 'retry-after-ms': '0' },
                });
              }

              return {
                status: 'completed' as const,
                ...createMockResponse({
                  videos: [
                    { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                  ],
                }),
              };
            },
          }),
          prompt,
          maxRetries: 1,
        });

        await vi.runAllTimersAsync();
        const result = await resultPromise;

        expect(startCallCount).toBe(1);
        expect(statusCallCount).toBe(2);
        expect(result.videos).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should use doStart/doStatus when poll is provided and model supports it', async () => {
      let startCalled = false;
      let statusCallCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async options => {
            startCalled = true;
            expect(options.prompt).toBe(prompt);
            return {
              operation: { taskId: 'task-123' },
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
          doStatus: async options => {
            statusCallCount++;
            expect(options.operation).toStrictEqual({ taskId: 'task-123' });
            if (statusCallCount < 3) {
              return {
                status: 'pending' as const,
                response: {
                  timestamp: new Date(),
                  modelId: 'test-model-id',
                  headers: {},
                },
              };
            }
            return {
              status: 'completed' as const,
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
        }),
        prompt,
        poll: { intervalMs: 10 },
      });

      expect(startCalled).toBe(true);
      expect(statusCallCount).toBe(3);
      expect(result.videos.length).toBe(1);
    });

    it('should use doStart/doStatus when model only has doStart/doStatus (no doGenerate)', async () => {
      let doGenerateCalled = false;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => ({
            operation: 'op-1',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
          doStatus: async () => ({
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
        }),
        prompt,
        poll: { intervalMs: 10 },
      });

      expect(doGenerateCalled).toBe(false);
      expect(result.videos.length).toBe(1);
    });

    it('should retry doStatus without restarting the operation', async () => {
      let startCallCount = 0;
      let statusCallCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => {
            startCallCount++;
            return {
              operation: 'op-1',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
          doStatus: async () => {
            statusCallCount++;

            if (statusCallCount === 1) {
              throw new APICallError({
                message: 'temporary status failure',
                url: 'https://example.com/status',
                requestBodyValues: {},
                statusCode: 500,
                responseHeaders: {
                  'retry-after-ms': '0',
                },
              });
            }

            return {
              status: 'completed' as const,
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
        }),
        prompt,
        maxRetries: 1,
        poll: { intervalMs: 0 },
      });

      expect(startCallCount).toBe(1);
      expect(statusCallCount).toBe(2);
      expect(result.videos.length).toBe(1);
    });

    it('should send one stable idempotency key across doStart retries', async () => {
      // `doStart` creates a billable generation, so a retry after a lost
      // response must dedupe rather than start a second one. The key is minted
      // once per logical start, not inferred from options identity.
      const seenKeys: Array<string | undefined> = [];
      let startCallCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async options => {
            startCallCount++;
            seenKeys.push(options.headers?.['idempotency-key']);
            if (startCallCount === 1) {
              throw new APICallError({
                message: 'lost response',
                url: 'https://example.com/start',
                requestBodyValues: {},
                statusCode: 500,
                responseHeaders: { 'retry-after-ms': '0' },
              });
            }
            return {
              operation: 'op-1',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
          doStatus: async () => ({
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
        }),
        prompt,
        maxRetries: 1,
        poll: { intervalMs: 0 },
      });

      expect(startCallCount).toBe(2);
      expect(seenKeys[0]).toMatch(/^aisdk_vid_/);
      expect(seenKeys[1]).toBe(seenKeys[0]);
      expect(result.videos.length).toBe(1);
    });

    it('should mint a distinct idempotency key per generateVideo call', async () => {
      const seenKeys: Array<string | undefined> = [];
      const model = () =>
        new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async options => {
            seenKeys.push(options.headers?.['idempotency-key']);
            return {
              operation: 'op-1',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
          doStatus: async () => ({
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
        });

      await experimental_generateVideo({
        model: model(),
        prompt,
        poll: { intervalMs: 0 },
      });
      await experimental_generateVideo({
        model: model(),
        prompt,
        poll: { intervalMs: 0 },
      });

      expect(seenKeys).toHaveLength(2);
      expect(seenKeys[1]).not.toBe(seenKeys[0]);
    });

    it('should preserve a caller-supplied idempotency key instead of minting one', async () => {
      const seenKeys: Array<string | undefined> = [];
      const model = new MockVideoModelV4({
        doGenerate: undefined,
        doStart: async options => {
          seenKeys.push(options.headers?.['idempotency-key']);
          return {
            operation: 'op-1',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          };
        },
        doStatus: async () => ({
          status: 'completed' as const,
          videos: [{ type: 'base64', data: mp4Base64, mediaType: 'video/mp4' }],
          warnings: [],
          response: {
            timestamp: new Date(),
            modelId: 'test-model-id',
            headers: {},
          },
        }),
      });

      await experimental_generateVideo({
        model,
        prompt,
        headers: { 'idempotency-key': 'caller-key-1' },
        poll: { intervalMs: 0 },
      });

      expect(seenKeys).toEqual(['caller-key-1']);
    });

    it('should honor a caller-supplied idempotency key regardless of header casing', async () => {
      const seenHeaders: Array<Record<string, string | undefined> | undefined> =
        [];
      const model = new MockVideoModelV4({
        doGenerate: undefined,
        doStart: async options => {
          seenHeaders.push(options.headers);
          return {
            operation: 'op-1',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          };
        },
        doStatus: async () => ({
          status: 'completed' as const,
          videos: [{ type: 'base64', data: mp4Base64, mediaType: 'video/mp4' }],
          warnings: [],
          response: {
            timestamp: new Date(),
            modelId: 'test-model-id',
            headers: {},
          },
        }),
      });

      await experimental_generateVideo({
        model,
        prompt,
        headers: { 'Idempotency-Key': 'caller-key-cased' },
        poll: { intervalMs: 0 },
      });

      // generateVideo normalizes header casing via the Headers round-trip in
      // withUserAgentSuffix, so the caller's key arrives lowercased — and no
      // minted key replaces or duplicates it.
      expect(seenHeaders[0]?.['idempotency-key']).toBe('caller-key-cased');
      expect(
        Object.values(seenHeaders[0] ?? {}).filter(value =>
          String(value).startsWith('aisdk_vid_'),
        ),
      ).toHaveLength(0);
    });

    it('should fall back to doGenerate when poll is provided but model lacks doStart/doStatus', async () => {
      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async () =>
            createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            }),
        }),
        prompt,
        poll: { intervalMs: 10 },
      });

      expect(result.videos.length).toBe(1);
    });

    it('should throw error when model lacks both doGenerate and doStart/doStatus', async () => {
      await expect(
        experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
          }),
          prompt,
        }),
      ).rejects.toThrow(
        'Video model mock-model-id does not implement doGenerate or doStart/doStatus.',
      );
    });

    it('should use custom intervalMs for polling', async () => {
      const timestamps: number[] = [];
      let statusCallCount = 0;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => ({
            operation: 'op-1',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
          doStatus: async () => {
            statusCallCount++;
            timestamps.push(Date.now());
            if (statusCallCount < 2) {
              return {
                status: 'pending' as const,
                response: {
                  timestamp: new Date(),
                  modelId: 'test-model-id',
                  headers: {},
                },
              };
            }
            return {
              status: 'completed' as const,
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
        }),
        prompt,
        poll: { intervalMs: 50 },
      });

      expect(statusCallCount).toBe(2);
      // Verify the interval was roughly 50ms (allow some tolerance)
      const diff = timestamps[1] - timestamps[0];
      expect(diff).toBeGreaterThanOrEqual(30);
    });

    it('should use a custom delay for polling', async () => {
      const delay = vi.fn(async () => {});

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => ({
            operation: 'op-custom-delay',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
          doStatus: async () => ({
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
        }),
        prompt,
        poll: { delay },
      });

      expect(delay).toHaveBeenCalledWith(5000, { abortSignal: undefined });
    });

    it('should throw timeout error when polling exceeds timeoutMs', async () => {
      await expect(
        experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
            doStart: async () => ({
              operation: 'op-1',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
            doStatus: async () => ({
              status: 'pending' as const,
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
          }),
          prompt,
          poll: { intervalMs: 10, timeoutMs: 50 },
        }),
      ).rejects.toThrow('Video generation timed out after 50ms.');
    });

    it('should abort an in-flight status request when polling times out', async () => {
      vi.useFakeTimers();

      try {
        let statusSignal: AbortSignal | undefined;
        let resolveStatusEntered!: () => void;
        const statusEntered = new Promise<void>(resolve => {
          resolveStatusEntered = resolve;
        });

        const result = experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
            doStart: async () => ({
              operation: 'op-stalled-status',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
            doStatus: ({ abortSignal }) => {
              statusSignal = abortSignal;
              resolveStatusEntered();

              return new Promise((_resolve, reject) => {
                abortSignal?.addEventListener(
                  'abort',
                  () => reject(abortSignal.reason),
                  { once: true },
                );
              });
            },
          }),
          prompt,
          maxRetries: 0,
          poll: { intervalMs: 0, timeoutMs: 50 },
        });
        const resultAssertion = expect(result).rejects.toThrow(
          'Video generation timed out after 50ms.',
        );

        await vi.advanceTimersByTimeAsync(0);
        await statusEntered;
        await vi.advanceTimersByTimeAsync(50);

        await resultAssertion;
        expect(statusSignal?.aborted).toBe(true);
        expect(statusSignal?.reason).toHaveProperty(
          'message',
          'Video generation timed out after 50ms.',
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('should reject a completed status result returned after the polling timeout', async () => {
      vi.useFakeTimers();

      try {
        let statusSignal: AbortSignal | undefined;
        let resolveStatusEntered!: () => void;
        const statusEntered = new Promise<void>(resolve => {
          resolveStatusEntered = resolve;
        });

        const result = experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
            doStart: async () => ({
              operation: 'op-late-completed-status',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
            doStatus: async ({ abortSignal }) => {
              statusSignal = abortSignal;
              resolveStatusEntered();
              await new Promise(resolve => setTimeout(resolve, 300));

              return {
                status: 'completed' as const,
                videos: [
                  { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
                ],
                warnings: [],
                response: {
                  timestamp: new Date(),
                  modelId: 'test-model-id',
                  headers: {},
                },
              };
            },
          }),
          prompt,
          maxRetries: 0,
          poll: { intervalMs: 0, timeoutMs: 50 },
        });
        const resultAssertion = expect(result).rejects.toThrow(
          'Video generation timed out after 50ms.',
        );

        await vi.advanceTimersByTimeAsync(0);
        await statusEntered;
        await vi.advanceTimersByTimeAsync(50);

        await resultAssertion;
        expect(statusSignal?.aborted).toBe(true);

        await vi.advanceTimersByTimeAsync(250);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should merge warnings from doStart and doStatus', async () => {
      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => ({
            operation: 'op-1',
            warnings: [{ type: 'other', message: 'start warning' }],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
          doStatus: async () => ({
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [{ type: 'other', message: 'status warning' }],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
        }),
        prompt,
        poll: { intervalMs: 10 },
      });

      expect(result.warnings).toStrictEqual([
        { type: 'other', message: 'start warning' },
        { type: 'other', message: 'status warning' },
      ]);
    });

    it('should merge warnings and metadata from pending status results', async () => {
      let statusCallCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => ({
            operation: 'op-1',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
          doStatus: async () => {
            statusCallCount++;

            if (statusCallCount === 1) {
              return {
                status: 'pending' as const,
                warnings: [
                  { type: 'other' as const, message: 'pending warning' },
                ],
                providerMetadata: {
                  testProvider: {
                    requestId: 'req-001',
                  },
                },
                response: {
                  timestamp: new Date(),
                  modelId: 'test-model-id',
                  headers: {},
                },
              };
            }

            return {
              status: 'completed' as const,
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
              warnings: [{ type: 'other', message: 'completed warning' }],
              providerMetadata: {
                testProvider: {
                  videos: [{ duration: 5 }],
                },
              },
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
        }),
        prompt,
        poll: { intervalMs: 0 },
      });

      expect(result.warnings).toStrictEqual([
        { type: 'other', message: 'pending warning' },
        { type: 'other', message: 'completed warning' },
      ]);
      expect(result.providerMetadata).toStrictEqual({
        testProvider: {
          requestId: 'req-001',
          videos: [{ duration: 5 }],
        },
      });
    });

    it('should use webhook flow when webhook is provided', async () => {
      let webhookUrlCapture: string | undefined;
      let resolveWebhook: (value: VideoModelV4OperationWebhook) => void;
      const webhookReceived = new Promise<VideoModelV4OperationWebhook>(
        resolve => {
          resolveWebhook = resolve;
        },
      );

      const model = new MockVideoModelV4({
        doGenerate: undefined,
        handleWebhookOption: async ({ webhook }) => {
          const { url, received } = await webhook();
          return { webhookUrl: url, received };
        },
        doStart: async options => {
          webhookUrlCapture = options.webhookUrl;
          // Simulate async webhook notification
          setTimeout(() => resolveWebhook!({ headers: {}, body: {} }), 10);
          return {
            operation: 'op-webhook',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          };
        },
        doStatus: async options => {
          expect(options.operation).toBe('op-webhook');
          return {
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          };
        },
      });

      const result = await experimental_generateVideo({
        model,
        prompt,
        webhook: async () => ({
          url: 'https://example.com/webhook',
          received: webhookReceived,
        }),
      });

      expect(webhookUrlCapture).toBe('https://example.com/webhook');
      expect(result.videos.length).toBe(1);
    });

    describe('webhook receiver rejection', () => {
      let unhandledRejections: unknown[];
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason);
      };

      beforeEach(() => {
        unhandledRejections = [];
        process.on('unhandledRejection', onUnhandledRejection);
      });

      afterEach(async () => {
        try {
          await new Promise(resolve => setTimeout(resolve, 0));
          expect(unhandledRejections).toStrictEqual([]);
        } finally {
          process.off('unhandledRejection', onUnhandledRejection);
        }
      });

      it.each([
        { timing: 'during start', startFails: false },
        { timing: 'at factory handoff', startFails: false },
        { timing: 'during start', startFails: true },
        { timing: 'at factory handoff', startFails: true },
      ])(
        'should observe rejection $timing while preserving start precedence (startFails: $startFails)',
        async ({ timing, startFails }) => {
          const webhookError = new Error('webhook delivery failed');
          const startError = new Error('start failed');
          let rejectWebhook!: (reason: unknown) => void;
          const received = new Promise<VideoModelV4OperationWebhook>(
            (_, reject) => {
              rejectWebhook = reject;
            },
          );
          let signalStarted!: () => void;
          const started = new Promise<void>(resolve => {
            signalStarted = resolve;
          });
          let releaseStart!: () => void;
          const startGate = new Promise<void>(resolve => {
            releaseStart = resolve;
          });
          const doStatus = vi.fn(async () => {
            throw new Error('doStatus should not be called');
          });
          const settled = vi.fn();
          const result = experimental_generateVideo({
            model: new MockVideoModelV4({
              doGenerate: undefined,
              handleWebhookOption: async ({ webhook }) => {
                const { url, received } = await webhook();
                return { webhookUrl: url, received };
              },
              doStart: async () => {
                signalStarted();
                await startGate;
                if (startFails) {
                  throw startError;
                }
                return {
                  operation: 'op-webhook',
                  warnings: [],
                  response: {
                    timestamp: testDate,
                    modelId: 'test-model-id',
                    headers: {},
                  },
                };
              },
              doStatus,
            }),
            prompt,
            maxRetries: 0,
            webhook: async () => {
              if (timing === 'at factory handoff') {
                rejectWebhook(webhookError);
              }
              return { url: 'https://example.com/webhook', received };
            },
          });
          void result.then(settled, settled);

          try {
            await started;
            if (timing === 'during start') {
              rejectWebhook(webhookError);
            }
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(settled).not.toHaveBeenCalled();
          } finally {
            releaseStart();
          }

          await expect(result).rejects.toBe(
            startFails ? startError : webhookError,
          );
          expect(doStatus).not.toHaveBeenCalled();
        },
      );

      it('should observe late webhook rejection after start fails', async () => {
        const startError = new Error('start failed');
        let rejectWebhook!: (reason: unknown) => void;
        const received = new Promise<VideoModelV4OperationWebhook>(
          (_, reject) => {
            rejectWebhook = reject;
          },
        );
        const doStatus = vi.fn(async () => {
          throw new Error('doStatus should not be called');
        });
        const result = experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
            handleWebhookOption: async ({ webhook }) => {
              const { url, received } = await webhook();
              return { webhookUrl: url, received };
            },
            doStart: async () => {
              throw startError;
            },
            doStatus,
          }),
          prompt,
          maxRetries: 0,
          webhook: async () => ({
            url: 'https://example.com/webhook',
            received,
          }),
        });

        await expect(result).rejects.toBe(startError);
        rejectWebhook(new Error('late webhook delivery failure'));
        await new Promise(resolve => setTimeout(resolve, 0));
        await expect(result).rejects.toBe(startError);
        expect(doStatus).not.toHaveBeenCalled();
      });
    });

    it('should assimilate a then-only webhook receiver once before start completes', async () => {
      const notification = Promise.resolve<VideoModelV4OperationWebhook>({
        headers: {},
        body: {},
      });
      const received: PromiseLike<VideoModelV4OperationWebhook> = {
        // oxlint-disable-next-line unicorn/no-thenable -- Test a PromiseLike receiver.
        then: notification.then.bind(notification),
      };
      const then = vi.spyOn(received, 'then');
      const doStatus = vi.fn(async () => ({
        status: 'completed' as const,
        ...createMockResponse({
          videos: [{ type: 'base64', data: mp4Base64, mediaType: 'video/mp4' }],
        }),
      }));

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          handleWebhookOption: async ({ webhook }) => {
            const { url, received } = await webhook();
            return { webhookUrl: url, received };
          },
          doStart: async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(then).toHaveBeenCalledTimes(1);
            return {
              operation: 'op-webhook',
              warnings: [],
              response: {
                timestamp: testDate,
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
          doStatus,
        }),
        prompt,
        maxRetries: 0,
        webhook: async () => ({
          url: 'https://example.com/webhook',
          received,
        }),
      });

      expect(then).toHaveBeenCalledTimes(1);
      expect(doStatus).toHaveBeenCalledTimes(1);
      expect(result.video.base64).toBe(mp4Base64);
    });

    it('should use a custom delay for the webhook timeout', async () => {
      const delay = vi.fn(() => new Promise<void>(() => {}));

      const model = new MockVideoModelV4({
        doGenerate: undefined,
        handleWebhookOption: async ({ webhook }) => {
          const { url, received } = await webhook();
          return { webhookUrl: url, received };
        },
        doStart: async () => ({
          operation: 'op-custom-delay',
          warnings: [],
          response: {
            timestamp: new Date(),
            modelId: 'test-model-id',
            headers: {},
          },
        }),
        doStatus: async () => ({
          status: 'completed' as const,
          videos: [{ type: 'base64', data: mp4Base64, mediaType: 'video/mp4' }],
          warnings: [],
          response: {
            timestamp: new Date(),
            modelId: 'test-model-id',
            headers: {},
          },
        }),
      });

      await experimental_generateVideo({
        model,
        prompt,
        poll: { delay },
        webhook: async () => ({
          url: 'https://example.com/webhook',
          received: Promise.resolve({ headers: {}, body: {} }),
        }),
      });

      expect(delay).toHaveBeenCalledWith(600_000, {
        abortSignal: expect.any(AbortSignal),
      });
    });

    it('should support a custom webhook delay without AbortController', async () => {
      const delay = vi.fn(() => new Promise<void>(() => {}));
      vi.stubGlobal('AbortController', undefined);

      try {
        await experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
            handleWebhookOption: async ({ webhook }) => {
              const { url, received } = await webhook();
              return { webhookUrl: url, received };
            },
            doStart: async () => ({
              operation: 'op-custom-delay-without-abort-controller',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
            doStatus: async () => ({
              status: 'completed' as const,
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
          }),
          prompt,
          poll: { delay },
          webhook: async () => ({
            url: 'https://example.com/webhook',
            received: Promise.resolve({ headers: {}, body: {} }),
          }),
        });
      } finally {
        vi.unstubAllGlobals();
      }

      expect(delay).toHaveBeenCalledWith(600_000, {
        abortSignal: undefined,
      });
    });

    it('should use webhook over poll when both are provided', async () => {
      let statusCallCount = 0;
      let resolveWebhook: (value: VideoModelV4OperationWebhook) => void;
      const webhookReceived = new Promise<VideoModelV4OperationWebhook>(
        resolve => {
          resolveWebhook = resolve;
        },
      );

      const model = new MockVideoModelV4({
        doGenerate: undefined,
        handleWebhookOption: async ({ webhook }) => {
          const { url, received } = await webhook();
          return { webhookUrl: url, received };
        },
        doStart: async options => {
          expect(options.webhookUrl).toBe('https://example.com/webhook');
          setTimeout(() => resolveWebhook!({ headers: {}, body: {} }), 10);
          return {
            operation: 'op-both',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          };
        },
        doStatus: async () => {
          statusCallCount++;
          return {
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          };
        },
      });

      const result = await experimental_generateVideo({
        model,
        prompt,
        poll: { intervalMs: 10 },
        webhook: async () => ({
          url: 'https://example.com/webhook',
          received: webhookReceived,
        }),
      });

      // Should only call doStatus once (after webhook), not via polling loop
      expect(statusCallCount).toBe(1);
      expect(result.videos.length).toBe(1);
    });

    it('should timeout when webhook notification is not received', async () => {
      await expect(
        experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
            handleWebhookOption: async ({ webhook }) => {
              const { url, received } = await webhook();
              return { webhookUrl: url, received };
            },
            doStart: async () => ({
              operation: 'op-webhook-timeout',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
            doStatus: async () => {
              throw new Error('doStatus should not be called');
            },
          }),
          prompt,
          poll: { timeoutMs: 20 },
          webhook: async () => ({
            url: 'https://example.com/webhook',
            received: new Promise<VideoModelV4OperationWebhook>(() => {}),
          }),
        }),
      ).rejects.toThrow('Video generation timed out after 20ms.');
    });

    it('should abort while waiting for webhook notification', async () => {
      const abortController = new AbortController();
      abortController.abort();

      await expect(
        experimental_generateVideo({
          model: new MockVideoModelV4({
            doGenerate: undefined,
            handleWebhookOption: async ({ webhook }) => {
              const { url, received } = await webhook();
              return { webhookUrl: url, received };
            },
            doStart: async () => ({
              operation: 'op-webhook-abort',
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            }),
            doStatus: async () => {
              throw new Error('doStatus should not be called');
            },
          }),
          prompt,
          abortSignal: abortController.signal,
          webhook: async () => ({
            url: 'https://example.com/webhook',
            received: new Promise<VideoModelV4OperationWebhook>(() => {}),
          }),
        }),
      ).rejects.toHaveProperty('name', 'AbortError');
    });

    it('should fall back to polling when model has no handleWebhookOption', async () => {
      let statusCallCount = 0;
      let webhookFactoryCalled = false;

      const model = new MockVideoModelV4({
        doGenerate: undefined,
        // no handleWebhookOption — model does not support webhooks
        doStart: async () => ({
          operation: 'op-fallback',
          warnings: [],
          response: {
            timestamp: new Date(),
            modelId: 'test-model-id',
            headers: {},
          },
        }),
        doStatus: async () => {
          statusCallCount++;
          return {
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          };
        },
      });

      const result = await experimental_generateVideo({
        model,
        prompt,
        poll: { intervalMs: 10 },
        webhook: async () => {
          webhookFactoryCalled = true;
          return {
            url: 'https://example.com/webhook',
            received: new Promise<VideoModelV4OperationWebhook>(() => {}),
          };
        },
      });

      // Webhook factory should never be called
      expect(webhookFactoryCalled).toBe(false);
      // Should have used polling instead
      expect(statusCallCount).toBeGreaterThanOrEqual(1);
      expect(result.videos.length).toBe(1);
      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'webhook',
        details:
          'This model does not support webhooks. Falling back to polling.',
      });
    });

    it('should handle n > maxVideosPerCall with doStart/doStatus', async () => {
      let startCallCount = 0;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          maxVideosPerCall: 1,
          doGenerate: undefined,
          doStart: async () => {
            startCallCount++;
            return {
              operation: `op-${startCallCount}`,
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
          doStatus: async () => ({
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
        }),
        prompt,
        n: 3,
        poll: { intervalMs: 10 },
      });

      expect(startCallCount).toBe(3);
      expect(result.videos.length).toBe(3);
    });

    it('should return provider metadata from doStart/doStatus flow', async () => {
      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => ({
            operation: 'op-1',
            warnings: [],
            providerMetadata: {
              testProvider: { requestId: 'req-001' },
            },
            response: {
              timestamp: testDate,
              modelId: 'test-model',
              headers: {},
            },
          }),
          doStatus: async () => ({
            status: 'completed' as const,
            videos: [
              { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
            ],
            warnings: [],
            providerMetadata: {
              testProvider: {
                videos: [{ duration: 5 }],
              },
            },
            response: {
              timestamp: testDate,
              modelId: 'test-model',
              headers: {},
            },
          }),
        }),
        prompt,
        poll: { intervalMs: 10 },
      });

      expect(result.providerMetadata).toStrictEqual({
        testProvider: {
          requestId: 'req-001',
          videos: [{ duration: 5 }],
        },
      });
    });

    it('should pass headers and abortSignal to doStatus', async () => {
      const abortController = new AbortController();
      let capturedStatusOptions: any;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: undefined,
          doStart: async () => ({
            operation: 'op-1',
            warnings: [],
            response: {
              timestamp: new Date(),
              modelId: 'test-model-id',
              headers: {},
            },
          }),
          doStatus: async options => {
            capturedStatusOptions = options;
            return {
              status: 'completed' as const,
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
              warnings: [],
              response: {
                timestamp: new Date(),
                modelId: 'test-model-id',
                headers: {},
              },
            };
          },
        }),
        prompt,
        poll: { intervalMs: 10 },
        headers: { 'x-custom': 'value' },
        abortSignal: abortController.signal,
      });

      expect(capturedStatusOptions.operation).toBe('op-1');
      expect(capturedStatusOptions.abortSignal).not.toBe(
        abortController.signal,
      );
      expect(capturedStatusOptions.abortSignal.aborted).toBe(false);
      abortController.abort();
      expect(capturedStatusOptions.abortSignal.aborted).toBe(true);
      expect(capturedStatusOptions.headers).toStrictEqual({
        'x-custom': 'value',
        'user-agent': 'ai/0.0.0-test',
      });
    });
  });

  describe('frameImages', () => {
    it('should normalize and pass frameImages through to the model', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
        frameImages: [
          {
            image: 'https://example.com/first.png',
            frameType: 'first_frame',
          },
          {
            image: 'https://example.com/last.png',
            frameType: 'last_frame',
          },
        ],
      });

      expect(capturedArgs.frameImages).toStrictEqual([
        {
          image: { type: 'url', url: 'https://example.com/first.png' },
          frameType: 'first_frame',
        },
        {
          image: { type: 'url', url: 'https://example.com/last.png' },
          frameType: 'last_frame',
        },
      ]);
    });

    it('should copy a first_frame entry into the image field when no image is provided', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
        frameImages: [
          {
            image: 'https://example.com/first.png',
            frameType: 'first_frame',
          },
        ],
      });

      expect(capturedArgs.image).toStrictEqual({
        type: 'url',
        url: 'https://example.com/first.png',
      });
      expect(capturedArgs.frameImages).toStrictEqual([
        {
          image: { type: 'url', url: 'https://example.com/first.png' },
          frameType: 'first_frame',
        },
      ]);
    });

    it('should prefer the first_frame over prompt.image and warn when both are provided', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          text: 'a clip',
          image: 'https://example.com/prompt-image.png',
        },
        frameImages: [
          {
            image: 'https://example.com/frame-first.png',
            frameType: 'first_frame',
          },
        ],
      });

      expect(capturedArgs.image).toStrictEqual({
        type: 'url',
        url: 'https://example.com/frame-first.png',
      });
      expect(capturedArgs.frameImages).toStrictEqual([
        {
          image: { type: 'url', url: 'https://example.com/frame-first.png' },
          frameType: 'first_frame',
        },
      ]);
      expect(result.warnings).toContainEqual({
        type: 'other',
        message:
          'prompt.image was ignored because a first_frame frameImage was provided; ' +
          'the first_frame frameImage takes precedence as the start image.',
      });
    });

    it('should pass only last_frame in frameImages without setting image', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
        frameImages: [
          {
            image: 'https://example.com/last.png',
            frameType: 'last_frame',
          },
        ],
      });

      expect(capturedArgs.image).toBeUndefined();
      expect(capturedArgs.frameImages).toStrictEqual([
        {
          image: { type: 'url', url: 'https://example.com/last.png' },
          frameType: 'last_frame',
        },
      ]);
    });

    it('should keep the prompt image when frameImages only has a last_frame and prompt image is provided', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: {
          text: 'a clip',
          image: 'https://example.com/prompt-image.png',
        },
        frameImages: [
          {
            image: 'https://example.com/last.png',
            frameType: 'last_frame',
          },
        ],
      });

      expect(capturedArgs.image).toStrictEqual({
        type: 'url',
        url: 'https://example.com/prompt-image.png',
      });
      expect(capturedArgs.frameImages).toStrictEqual([
        {
          image: { type: 'url', url: 'https://example.com/last.png' },
          frameType: 'last_frame',
        },
      ]);
    });
  });

  describe('inputReferences', () => {
    it('should normalize and pass inputReferences through to the model', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
        inputReferences: [
          'https://example.com/ref-1.png',
          'https://example.com/ref-2.png',
        ],
      });

      expect(capturedArgs.inputReferences).toStrictEqual([
        { type: 'url', url: 'https://example.com/ref-1.png' },
        { type: 'url', url: 'https://example.com/ref-2.png' },
      ]);
    });

    it('should detect video media type from binary inputReferences without object form', async () => {
      let capturedArgs!: VideoModelV4CallOptions;
      const mp4Bytes = new Uint8Array([
        0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
      ]);

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
        inputReferences: [mp4Bytes],
      });

      expect(capturedArgs.inputReferences).toStrictEqual([
        {
          type: 'file',
          mediaType: 'video/mp4',
          data: mp4Bytes,
        },
      ]);
    });

    it('should carry mediaType from the object form for URL references', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
        inputReferences: [
          {
            data: 'https://example.com/role.mp4',
            mediaType: 'video/mp4',
          },
          'https://example.com/plain.png',
        ],
      });

      expect(capturedArgs.inputReferences).toStrictEqual([
        {
          type: 'url',
          url: 'https://example.com/role.mp4',
          mediaType: 'video/mp4',
        },
        { type: 'url', url: 'https://example.com/plain.png' },
      ]);
    });

    it('should pass inputReferences as undefined when not provided', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
      });

      expect(capturedArgs.inputReferences).toBeUndefined();
    });

    it('should ignore inputReferences when frameImages is provided', async () => {
      let capturedArgs!: VideoModelV4CallOptions;

      const result = await experimental_generateVideo({
        model: new MockVideoModelV4({
          doGenerate: async args => {
            capturedArgs = args;
            return createMockResponse({
              videos: [
                { type: 'base64', data: mp4Base64, mediaType: 'video/mp4' },
              ],
            });
          },
        }),
        prompt: 'a clip',
        frameImages: [
          {
            image: 'https://example.com/first.png',
            frameType: 'first_frame',
          },
        ],
        inputReferences: [
          'https://example.com/ref-1.png',
          'https://example.com/ref-2.png',
        ],
      });

      expect(capturedArgs.frameImages).toStrictEqual([
        {
          image: { type: 'url', url: 'https://example.com/first.png' },
          frameType: 'first_frame',
        },
      ]);
      expect(capturedArgs.inputReferences).toBeUndefined();
      expect(result.warnings).toContainEqual({
        type: 'other',
        message:
          'inputReferences were ignored because frameImages were provided; ' +
          'frameImages and inputReferences cannot be combined.',
      });
    });
  });
});
