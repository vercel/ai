# @ai-sdk/black-forest-labs

## 1.0.83

### Patch Changes

- b8b661d: feat(black-forest-labs): add FLUX 3.1 Video with fast and quality modes

  `flux-3.1-video` now uses its own request format, which also becomes the default for unknown video model IDs; `flux-3-video` is unchanged. The new `mode` provider option (`'fast'` or `'quality'`) selects the endpoint's speed and quality trade-off, `resolution` accepts `qhd` and `uhd`, and `aspectRatio` accepts `9:21`. `image` or a `first_frame` is sent as `start_frame`, and `inputReferences` are sent as typed image, video, and audio `references`. Options the endpoint does not accept (`keyframes`, `draft`, `draftCache`, a `last_frame`, and `generateAudio: false`) are omitted with warnings.

## 1.0.82

### Patch Changes

- 56296dc: feat(black-forest-labs): add FLUX 3.1 Image with fast and quality modes

  `flux-3.1-image` now uses its own request format, which also becomes the default for unknown image model IDs; `flux-3-image-klein` IDs keep Klein's format. The new `mode` provider option (`'fast'` or `'quality'`) selects the endpoint's speed and quality trade-off, and `resolution` accepts FLUX 3.1's megapixel, `1k`/`2k`/`4k` and video-frame presets. Exact dimensions from `size` or `width`/`height` are sent as-is. `seed` and `steps`, which the endpoint rejects, are omitted with warnings.

## 1.0.81

### Patch Changes

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69

## 1.0.80

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68

## 1.0.79

### Patch Changes

- Updated dependencies [d59eee0]
  - @ai-sdk/provider-utils@4.0.67

## 1.0.78

### Patch Changes

- Updated dependencies [88bb257]
  - @ai-sdk/provider-utils@4.0.66

## 1.0.77

### Patch Changes

- Updated dependencies [f0dee4b]
  - @ai-sdk/provider-utils@4.0.65

## 1.0.76

### Patch Changes

- d40ffe4: Validate response-supplied Black Forest Labs image and video polling URLs and image downloads, including redirects, to block requests to private destinations outside the configured provider origin. Preserve self-hosted endpoints and withhold credentials from foreign origins and cross-origin redirects.
- 69746ae: fix: poll get_result when a webhook submit response has no polling URL

  Setting `webhookUrl` makes Black Forest Labs return a webhook-shaped submit
  response without `polling_url`, which caused `generateImage` to fail response
  validation. The submit schema now accepts that response shape, and generation
  polls the `get_result` endpoint by request id so the call still returns the
  image. Transient `Task not found` responses are retried for a short grace
  period; a task that never becomes visible now fails with an error naming the
  request id instead of a generic poll timeout.

## 1.0.75

### Patch Changes

- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - @ai-sdk/provider-utils@4.0.64

## 1.0.74

### Patch Changes

- Updated dependencies [28252da]
  - @ai-sdk/provider-utils@4.0.63

## 1.0.73

### Patch Changes

- aa34f8b: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [1183cc4]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62

## 1.0.72

### Patch Changes

- c11244e: Default unknown image model IDs to the latest supported FLUX image API, currently FLUX 3 Image Klein, while retaining older families' request formats and the original FLUX 3 Image controls. Forward resolution tiers and reference images using the supported API fields, preserve exact dimensions, seed, output format and steps, and support the documented 0–7 safety tolerance range for FLUX 3 Image models.
- Updated dependencies [5aa3086]
  - @ai-sdk/provider-utils@4.0.61

## 1.0.71

### Patch Changes

- Updated dependencies [739e9f6]
  - @ai-sdk/provider@3.0.19
  - @ai-sdk/provider-utils@4.0.60

## 1.0.70

### Patch Changes

- Updated dependencies [d5e7d82]
  - @ai-sdk/provider-utils@4.0.59

## 1.0.69

### Patch Changes

- Updated dependencies [604b4d3]
  - @ai-sdk/provider-utils@4.0.58

## 1.0.68

### Patch Changes

- 14b8905: Add FLUX 3 image generation and editing support with resolution, grounding, and version options. Handle reasoning and generating poll statuses, stop on terminal task failures, and download signed image URLs without API credentials.

  Normalize size-derived aspect ratios to the accepted FLUX 3 values and omit unsupported ratios with a warning. Preserve provider and request headers for image downloads on a custom base URL's origin.

## 1.0.67

### Patch Changes

- a9cea74: Keep default Node.js downloads protected by DNS validation and connection pinning when frameworks or instrumentation wrap global fetch before or after the SDK loads.
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - @ai-sdk/provider-utils@4.0.57

## 1.0.66

### Patch Changes

- Updated dependencies [29dc427]
  - @ai-sdk/provider-utils@4.0.56

## 1.0.65

### Patch Changes

- Updated dependencies [3983fea]
  - @ai-sdk/provider@3.0.18
  - @ai-sdk/provider-utils@4.0.55

## 1.0.64

### Patch Changes

- Updated dependencies [069a945]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
  - @ai-sdk/provider-utils@4.0.54

## 1.0.63

### Patch Changes

- Updated dependencies [da2e17b]
  - @ai-sdk/provider@3.0.17
  - @ai-sdk/provider-utils@4.0.53

## 1.0.62

### Patch Changes

- Updated dependencies [82e18b0]
  - @ai-sdk/provider-utils@4.0.52

## 1.0.61

### Patch Changes

- Updated dependencies [1a4dbb1]
  - @ai-sdk/provider@3.0.16
  - @ai-sdk/provider-utils@4.0.51

## 1.0.60

### Patch Changes

- Updated dependencies [cc23556]
  - @ai-sdk/provider-utils@4.0.50

## 1.0.59

### Patch Changes

- Updated dependencies [9a521b9]
  - @ai-sdk/provider-utils@4.0.49

## 1.0.58

### Patch Changes

- Updated dependencies [5642849]
  - @ai-sdk/provider-utils@4.0.48

## 1.0.57

### Patch Changes

- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47

## 1.0.56

### Patch Changes

- Updated dependencies [31205a4]
  - @ai-sdk/provider-utils@4.0.46

## 1.0.55

### Patch Changes

- Updated dependencies [b2a4d5a]
  - @ai-sdk/provider-utils@4.0.45

## 1.0.54

### Patch Changes

- Updated dependencies [2171d15]
  - @ai-sdk/provider@3.0.15
  - @ai-sdk/provider-utils@4.0.44

## 1.0.53

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43

## 1.0.52

### Patch Changes

- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42

## 1.0.51

### Patch Changes

- 129101d: Report the settled cost for FLUX 3 video generations. The submit response can only estimate, and returns no cost when the price depends on the finished video; the result endpoint answers with `SettledCostResultResponse`, whose cost was being dropped.

## 1.0.50

### Patch Changes

- ec89d78: Add FLUX 3 video support to the Black Forest Labs provider, including text-to-video, image-to-video keyframes, video continuation, draft enhancement, and polling.

## 1.0.49

### Patch Changes

- Updated dependencies [9ecdefe]
  - @ai-sdk/provider-utils@4.0.41

## 1.0.48

### Patch Changes

- Updated dependencies [19093fd]
  - @ai-sdk/provider-utils@4.0.40

## 1.0.47

### Patch Changes

- Updated dependencies [06fb54c]
  - @ai-sdk/provider-utils@4.0.39

## 1.0.46

### Patch Changes

- Updated dependencies [e1af05f]
  - @ai-sdk/provider@3.0.14
  - @ai-sdk/provider-utils@4.0.38

## 1.0.45

### Patch Changes

- Updated dependencies [d559de9]
  - @ai-sdk/provider-utils@4.0.37

## 1.0.44

### Patch Changes

- Updated dependencies [0952964]
  - @ai-sdk/provider-utils@4.0.36

## 1.0.43

### Patch Changes

- Updated dependencies [ea1e95b]
  - @ai-sdk/provider-utils@4.0.35

## 1.0.42

### Patch Changes

- Updated dependencies [fa850e6]
  - @ai-sdk/provider@3.0.13
  - @ai-sdk/provider-utils@4.0.34

## 1.0.41

### Patch Changes

- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33

## 1.0.40

### Patch Changes

- Updated dependencies [f19334d]
  - @ai-sdk/provider@3.0.12
  - @ai-sdk/provider-utils@4.0.32

## 1.0.39

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - @ai-sdk/provider-utils@4.0.31
  - @ai-sdk/provider@3.0.11

## 1.0.38

### Patch Changes

- 4d2b805: fix(bfl): remove duplicate parseProviderOptions call in doGenerate

## 1.0.37

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30

## 1.0.36

### Patch Changes

- bfa5864: fix: only send provider credentials to same-origin response-supplied URLs

  Several provider clients followed a URL taken from the provider's API response (a polling/status URL or a final media URL such as `polling_url`, `urls.get`, `result_url`, `result.sample`, or `video.uri`) and reused the authenticated headers — or appended `?key=<API_KEY>` — on that request. Because the host of the response-supplied URL was never validated, the long-lived API key was sent to whatever host the response named (a CDN in the benign case, or an attacker-chosen host if the provider response was tampered with), allowing credential exfiltration.

  A new `isSameOrigin` helper is added to `@ai-sdk/provider-utils`, and the affected fetches in `@ai-sdk/black-forest-labs`, `@ai-sdk/fireworks`, `@ai-sdk/replicate`, `@ai-sdk/gladia`, `@ai-sdk/fal`, and `@ai-sdk/google` now attach credentials only when the followed URL is same-origin with the provider's configured API origin. Requests to a foreign origin are made without the credential.

- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
  - @ai-sdk/provider-utils@4.0.29

## 1.0.35

### Patch Changes

- Updated dependencies [942f2f8]
  - @ai-sdk/provider-utils@4.0.28

## 1.0.34

### Patch Changes

- ba41851: fix(bfl): use 'image' field instead of 'input_image' for fill pro model

## 1.0.33

### Patch Changes

- Updated dependencies [f591416]
  - @ai-sdk/provider-utils@4.0.27

## 1.0.32

### Patch Changes

- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26

## 1.0.31

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [a727da4]
  - @ai-sdk/provider-utils@4.0.25
  - @ai-sdk/provider@3.0.10

## 1.0.30

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- Updated dependencies [a7f3c72]
  - @ai-sdk/provider@3.0.9
  - @ai-sdk/provider-utils@4.0.24

## 1.0.29

### Patch Changes

- d42076d: Add AI Gateway hint to provider READMEs

## 1.0.28

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23

## 1.0.27

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22

## 1.0.26

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
  - @ai-sdk/provider-utils@4.0.21

## 1.0.25

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20

## 1.0.24

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19

## 1.0.23

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18

## 1.0.22

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17

## 1.0.21

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16

## 1.0.20

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15

## 1.0.19

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported

## 1.0.18

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/provider-utils@4.0.14

## 1.0.17

### Patch Changes

- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/provider-utils@4.0.13

## 1.0.16

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12

## 1.0.15

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6

## 1.0.14

### Patch Changes

- 1524271: chore: add skill information to README files

## 1.0.13

### Patch Changes

- 3988c08: docs: fix incorrect and outdated provider docs

## 1.0.12

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10

## 1.0.11

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 1.0.10

### Patch Changes

- 2b8369d: chore: add docs to package dist

## 1.0.9

### Patch Changes

- 8dc54db: chore: add src folders to package bundle

## 1.0.8

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/provider-utils@4.0.8

## 1.0.7

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7

## 1.0.6

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3

## 1.0.5

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5

## 1.0.4

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/provider-utils@4.0.4

## 1.0.3

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3

## 1.0.2

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1

## 1.0.0

### Major Changes

- 8a9f0d4: feat(black-forest-labs): initial version

### Patch Changes

- 3922a5f: feat(provider/black-forest-labs): make polling timeout configurable
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- cd3b71c: feat (provider/black-forest-labs): include cost and megapixels in metadata
- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- 9061dc0: feat: image editing
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- b8e77ef: feat(provider/black-forest-labs): Add new provider options
- 666bd16: fix (provider/black-forest-labs): allow null for cost and megapixel in provider response
- Updated dependencies
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 1.0.0-beta.30

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 1.0.0-beta.29

### Patch Changes

- Updated dependencies [2625a04]
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 1.0.0-beta.28

### Patch Changes

- Updated dependencies [cbf52cd]
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 1.0.0-beta.27

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 1.0.0-beta.26

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55

## 1.0.0-beta.25

### Patch Changes

- 9061dc0: feat: image editing
- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28

## 1.0.0-beta.24

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- Updated dependencies [366f50b]
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 1.0.0-beta.23

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52

## 1.0.0-beta.22

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51

## 1.0.0-beta.21

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49

## 1.0.0-beta.19

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48

## 1.0.0-beta.18

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47

## 1.0.0-beta.17

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46

## 1.0.0-beta.16

### Patch Changes

- Updated dependencies [3bd2689]
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 1.0.0-beta.14

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/provider@3.0.0-beta.24

## 1.0.0-beta.13

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42

## 1.0.0-beta.12

### Patch Changes

- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.23

## 1.0.0-beta.11

### Patch Changes

- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/provider@3.0.0-beta.22

## 1.0.0-beta.10

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/provider@3.0.0-beta.21

## 1.0.0-beta.9

### Patch Changes

- Updated dependencies [03849b0]
  - @ai-sdk/provider-utils@4.0.0-beta.38

## 1.0.0-beta.8

### Patch Changes

- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- Updated dependencies [457318b]
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 1.0.0-beta.7

### Patch Changes

- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- Updated dependencies [8d9e8ad]
  - @ai-sdk/provider@3.0.0-beta.19
  - @ai-sdk/provider-utils@4.0.0-beta.36

## 1.0.0-beta.6

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 1.0.0-beta.5

### Patch Changes

- b8e77ef: feat(provider/black-forest-labs): Add new provider options

## 1.0.0-beta.4

### Patch Changes

- 666bd16: fix (provider/black-forest-labs): allow null for cost and megapixel in provider response

## 1.0.0-beta.3

### Patch Changes

- cd3b71c: feat (provider/black-forest-labs): include cost and megapixels in metadata

## 1.0.0-beta.2

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 1.0.0-beta.1

### Patch Changes

- 3922a5f: feat(provider/black-forest-labs): make polling timeout configurable

## 1.0.0-beta.0

### Major Changes

- 8a9f0d4: feat(black-forest-labs): initial version
