# @ai-sdk/alibaba

## 1.0.82

### Patch Changes

- 6e9f954: feat(alibaba): support audio file parts as `input_audio` content

## 1.0.81

### Patch Changes

- ab47236: feat(alibaba): HappyWan video models, audio references, and wan3 task options

  - Add `happywan`, `happywan-prime`, and `happywan-prime-us` to the video model IDs.
  - `inputReferences` are typed by their media type, or by file extension for URLs without one, so audio references (`audio/*`, `.mp3`, `.wav`) are sent as `reference_audio` on wan3 models instead of `reference_image`. Inline audio is sent as a data URI. wan2.7 skips audio references with a warning.
  - New wan3 provider options: `referenceTaskType` (`auto`, `reference`, `edit`, `extend`) for video editing and extension, `returnLastFrame`, returned as `providerMetadata.alibaba.lastFrameUrl`, and `outputFormat` (`mp4` or `mov`, returned as `video/quicktime`). Older models ignore them with a warning.
  - `ratio` accepts `21:9`.

## 1.0.80

### Patch Changes

- 6a8e123: feat(alibaba): reasoning effort, prompt cache TTL, video input, and `qwen4-max`

  - New `reasoningEffort` provider option, sent as `reasoning_effort` as given, so models such as `qwen4-max` can use named effort levels.
  - New `promptCacheOptions` provider option, sent as `prompt_cache_options` for automatic caching and a 5-minute or 1-hour cache TTL. `cacheControl` breakpoints also accept `ttl`. The usage schema keeps undeclared fields, so the `cache_creation` split of cache writes by TTL and `cache_type` reach `usage.raw`; `cache_creation` is declared on `AlibabaUsage`.
  - Video file parts (`video/*`) are sent as Alibaba `video_url` content, from a URL or as a base64 data URL. Video URLs are passed to Alibaba instead of being downloaded. Previously every non-image file part threw `UnsupportedFunctionalityError`.
  - Adds the `qwen4-max` model ID and capability lists: JSON Schema structured output and `preserveThinking` on by default, as Alibaba documents for the model.

## 1.0.79

### Patch Changes

- a60e55b: fix(provider/alibaba): accept video resolution tiers in any letter case

  A resolution tier written in lowercase (`720p`, `1080p`, and `480p` on wan3) was not recognized. On wan2.6 image-to-video it was sent unchanged, and the API failed the task with `resolution 720p is not supported, available ones are ['720P', '1080P']`. On wan2.7 and wan3 it was dropped with an unsupported warning, and the video was generated at the model's default resolution. A tier that differs from a supported one only by letter case is now sent in the API's form. `WIDTHxHEIGHT` values and unsupported tiers behave as before.

## 1.0.78

### Patch Changes

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69
  - @ai-sdk/openai-compatible@2.0.96

## 1.0.77

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68
  - @ai-sdk/openai-compatible@2.0.95

## 1.0.76

### Patch Changes

- Updated dependencies [d59eee0]
  - @ai-sdk/provider-utils@4.0.67
  - @ai-sdk/openai-compatible@2.0.94

## 1.0.75

### Patch Changes

- Updated dependencies [88bb257]
  - @ai-sdk/provider-utils@4.0.66
  - @ai-sdk/openai-compatible@2.0.93

## 1.0.74

### Patch Changes

- Updated dependencies [f0dee4b]
  - @ai-sdk/provider-utils@4.0.65
  - @ai-sdk/openai-compatible@2.0.92

## 1.0.73

### Patch Changes

- Updated dependencies [14c196a]
- Updated dependencies [98eb47b]
  - @ai-sdk/openai-compatible@2.0.91

## 1.0.72

### Patch Changes

- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - @ai-sdk/openai-compatible@2.0.90
  - @ai-sdk/provider-utils@4.0.64

## 1.0.71

### Patch Changes

- Updated dependencies [03066cf]
  - @ai-sdk/openai-compatible@2.0.89

## 1.0.70

### Patch Changes

- Updated dependencies [28252da]
  - @ai-sdk/provider-utils@4.0.63
  - @ai-sdk/openai-compatible@2.0.88

## 1.0.69

### Patch Changes

- 2fcc92f: Defer validation schema construction until first use to reduce provider import time.
- d726591: Encode provider-returned identifiers in follow-up request paths with a shared encodePathSegment helper.
- Updated dependencies [1183cc4]
- Updated dependencies [81df039]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62
  - @ai-sdk/openai-compatible@2.0.87

## 1.0.68

### Patch Changes

- b3c2bb4: fix(openai-compatible, groq, alibaba): put reasoning before text in doGenerate
- Updated dependencies [b3c2bb4]
  - @ai-sdk/openai-compatible@2.0.86

## 1.0.67

### Patch Changes

- Updated dependencies [5aa3086]
  - @ai-sdk/openai-compatible@2.0.85
  - @ai-sdk/provider-utils@4.0.61

## 1.0.66

### Patch Changes

- Updated dependencies [739e9f6]
  - @ai-sdk/provider@3.0.19
  - @ai-sdk/openai-compatible@2.0.84
  - @ai-sdk/provider-utils@4.0.60

## 1.0.65

### Patch Changes

- Updated dependencies [d5e7d82]
  - @ai-sdk/provider-utils@4.0.59
  - @ai-sdk/openai-compatible@2.0.83

## 1.0.64

### Patch Changes

- Updated dependencies [604b4d3]
  - @ai-sdk/provider-utils@4.0.58
  - @ai-sdk/openai-compatible@2.0.82

## 1.0.63

### Patch Changes

- 749c9bf: Select Wan video request protocols by version. Later Wan 2 minors retain the Wan 2.7 wire format, and future majors or unknown IDs use the current all-in-one media protocol instead of legacy size and reference fields.

## 1.0.62

### Patch Changes

- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - @ai-sdk/provider-utils@4.0.57
  - @ai-sdk/openai-compatible@2.0.81

## 1.0.61

### Patch Changes

- Updated dependencies [29dc427]
  - @ai-sdk/provider-utils@4.0.56
  - @ai-sdk/openai-compatible@2.0.80

## 1.0.60

### Patch Changes

- Updated dependencies [3983fea]
  - @ai-sdk/provider@3.0.18
  - @ai-sdk/provider-utils@4.0.55
  - @ai-sdk/openai-compatible@2.0.79

## 1.0.59

### Patch Changes

- Updated dependencies [069a945]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
  - @ai-sdk/provider-utils@4.0.54
  - @ai-sdk/openai-compatible@2.0.78

## 1.0.58

### Patch Changes

- Updated dependencies [da2e17b]
  - @ai-sdk/provider@3.0.17
  - @ai-sdk/openai-compatible@2.0.77
  - @ai-sdk/provider-utils@4.0.53

## 1.0.57

### Patch Changes

- 3e59b31: fix(alibaba): use model-specific structured output modes

## 1.0.56

### Patch Changes

- Updated dependencies [82e18b0]
  - @ai-sdk/provider-utils@4.0.52
  - @ai-sdk/openai-compatible@2.0.76

## 1.0.55

### Patch Changes

- def3cdf: feat(alibaba): preserve reasoning in multi-turn requests by default on supported models

## 1.0.54

### Patch Changes

- 4bd2599: fix(deepseek): preserve reasoning streams across empty tool-call deltas

## 1.0.53

### Patch Changes

- Updated dependencies [f3c1980]
- Updated dependencies [1336501]
- Updated dependencies [1a4dbb1]
  - @ai-sdk/openai-compatible@2.0.75
  - @ai-sdk/provider@3.0.16
  - @ai-sdk/provider-utils@4.0.51

## 1.0.52

### Patch Changes

- Updated dependencies [6d44462]
- Updated dependencies [cc23556]
  - @ai-sdk/openai-compatible@2.0.74
  - @ai-sdk/provider-utils@4.0.50

## 1.0.51

### Patch Changes

- Updated dependencies [9a521b9]
  - @ai-sdk/provider-utils@4.0.49
  - @ai-sdk/openai-compatible@2.0.73

## 1.0.50

### Patch Changes

- 8346001: feat(provider/alibaba): support wan3 all-in-one video generation
- 313a441: Prevent negative text output token counts when providers report reasoning tokens. Perplexity reasoning tokens are now treated as separate from completion tokens.
- Updated dependencies [5642849]
  - @ai-sdk/provider-utils@4.0.48
  - @ai-sdk/openai-compatible@2.0.72

## 1.0.49

### Patch Changes

- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47
  - @ai-sdk/openai-compatible@2.0.71

## 1.0.48

### Patch Changes

- Updated dependencies [c79dd10]
  - @ai-sdk/openai-compatible@2.0.70

## 1.0.47

### Patch Changes

- Updated dependencies [7440d89]
  - @ai-sdk/openai-compatible@2.0.69

## 1.0.46

### Patch Changes

- Updated dependencies [31205a4]
  - @ai-sdk/provider-utils@4.0.46
  - @ai-sdk/openai-compatible@2.0.68

## 1.0.45

### Patch Changes

- Updated dependencies [b2a4d5a]
  - @ai-sdk/provider-utils@4.0.45
  - @ai-sdk/openai-compatible@2.0.67

## 1.0.44

### Patch Changes

- Updated dependencies [de18066]
- Updated dependencies [2171d15]
  - @ai-sdk/openai-compatible@2.0.66
  - @ai-sdk/provider@3.0.15
  - @ai-sdk/provider-utils@4.0.44

## 1.0.43

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43
  - @ai-sdk/openai-compatible@2.0.65

## 1.0.42

### Patch Changes

- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42
  - @ai-sdk/openai-compatible@2.0.64

## 1.0.41

### Patch Changes

- Updated dependencies [9ecdefe]
  - @ai-sdk/provider-utils@4.0.41
  - @ai-sdk/openai-compatible@2.0.63

## 1.0.40

### Patch Changes

- Updated dependencies [19093fd]
  - @ai-sdk/provider-utils@4.0.40
  - @ai-sdk/openai-compatible@2.0.62

## 1.0.39

### Patch Changes

- Updated dependencies [94fda5c]
  - @ai-sdk/openai-compatible@2.0.61

## 1.0.38

### Patch Changes

- Updated dependencies [06fb54c]
  - @ai-sdk/provider-utils@4.0.39
  - @ai-sdk/openai-compatible@2.0.60

## 1.0.37

### Patch Changes

- e1af05f: feat (video): support video (not just image) reference inputs in `inputReferences` for reference-to-video generation
- Updated dependencies [e1af05f]
  - @ai-sdk/provider@3.0.14
  - @ai-sdk/openai-compatible@2.0.59
  - @ai-sdk/provider-utils@4.0.38

## 1.0.36

### Patch Changes

- bef93ae: fix(security): prevent streaming tool calls from finalizing on parsable partial JSON

  Streaming tool call arguments were finalized using `isParsableJson()` as a heuristic for completion. If partial accumulated JSON happened to be valid JSON before all chunks arrived, the tool call would be executed with incomplete arguments. Tool call finalization now only occurs in `flush()` after the stream is fully consumed.

- 327642b: fix: more precise default message for tool execution denial
- Updated dependencies [4d4e176]
- Updated dependencies [bef93ae]
- Updated dependencies [d559de9]
- Updated dependencies [327642b]
  - @ai-sdk/openai-compatible@2.0.58
  - @ai-sdk/provider-utils@4.0.37

## 1.0.35

### Patch Changes

- 7dea716: feat(alibaba): support wan2.7 text-to-video and reference-to-video models with the new protocol (`input.media`, `resolution` + `ratio`)
- Updated dependencies [0952964]
  - @ai-sdk/provider-utils@4.0.36
  - @ai-sdk/openai-compatible@2.0.57

## 1.0.34

### Patch Changes

- Updated dependencies [ea1e95b]
  - @ai-sdk/provider-utils@4.0.35
  - @ai-sdk/openai-compatible@2.0.56

## 1.0.33

### Patch Changes

- fa850e6: feat (video): add first-class `frameImages` and `inputReferences` call options for video generation
- Updated dependencies [fa850e6]
  - @ai-sdk/provider@3.0.13
  - @ai-sdk/openai-compatible@2.0.55
  - @ai-sdk/provider-utils@4.0.34

## 1.0.32

### Patch Changes

- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33
  - @ai-sdk/openai-compatible@2.0.54

## 1.0.31

### Patch Changes

- f19334d: feat (video): add first-class `generateAudio` call option
- Updated dependencies [f19334d]
  - @ai-sdk/provider@3.0.12
  - @ai-sdk/openai-compatible@2.0.53
  - @ai-sdk/provider-utils@4.0.32

## 1.0.30

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - @ai-sdk/openai-compatible@2.0.52
  - @ai-sdk/provider-utils@4.0.31
  - @ai-sdk/provider@3.0.11

## 1.0.29

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30
  - @ai-sdk/openai-compatible@2.0.51

## 1.0.28

### Patch Changes

- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
  - @ai-sdk/provider-utils@4.0.29
  - @ai-sdk/openai-compatible@2.0.50

## 1.0.27

### Patch Changes

- Updated dependencies [942f2f8]
  - @ai-sdk/provider-utils@4.0.28
  - @ai-sdk/openai-compatible@2.0.49

## 1.0.26

### Patch Changes

- bc29fbe: feat(aliababa): add embedding model support

## 1.0.25

### Patch Changes

- Updated dependencies [e40e1d4]
  - @ai-sdk/openai-compatible@2.0.48

## 1.0.24

### Patch Changes

- 33b10a2: Add `qwen3.7-max` model ID to Alibaba and AI Gateway.

## 1.0.23

### Patch Changes

- Updated dependencies [f591416]
  - @ai-sdk/provider-utils@4.0.27
  - @ai-sdk/openai-compatible@2.0.47

## 1.0.22

### Patch Changes

- Updated dependencies [38966ab]
  - @ai-sdk/openai-compatible@2.0.46

## 1.0.21

### Patch Changes

- Updated dependencies [6043d24]
  - @ai-sdk/openai-compatible@2.0.45

## 1.0.20

### Patch Changes

- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26
  - @ai-sdk/openai-compatible@2.0.44

## 1.0.19

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [a727da4]
  - @ai-sdk/openai-compatible@2.0.43
  - @ai-sdk/provider-utils@4.0.25
  - @ai-sdk/provider@3.0.10

## 1.0.18

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- Updated dependencies [a7f3c72]
- Updated dependencies [408a2ad]
  - @ai-sdk/openai-compatible@2.0.42
  - @ai-sdk/provider@3.0.9
  - @ai-sdk/provider-utils@4.0.24

## 1.0.17

### Patch Changes

- d42076d: Add AI Gateway hint to provider READMEs
- Updated dependencies [d42076d]
  - @ai-sdk/openai-compatible@2.0.41

## 1.0.16

### Patch Changes

- Updated dependencies [01c9c16]
  - @ai-sdk/openai-compatible@2.0.40

## 1.0.15

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23
  - @ai-sdk/openai-compatible@2.0.39

## 1.0.14

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22
  - @ai-sdk/openai-compatible@2.0.38

## 1.0.13

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
  - @ai-sdk/openai-compatible@2.0.37
  - @ai-sdk/provider-utils@4.0.21

## 1.0.12

### Patch Changes

- 4ed55cb: fix(provider/alibaba): handle single-item content array cache control

## 1.0.11

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20
  - @ai-sdk/openai-compatible@2.0.36

## 1.0.10

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19
  - @ai-sdk/openai-compatible@2.0.35

## 1.0.9

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18
  - @ai-sdk/openai-compatible@2.0.34

## 1.0.8

### Patch Changes

- Updated dependencies [89caf28]
  - @ai-sdk/openai-compatible@2.0.33

## 1.0.7

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17
  - @ai-sdk/openai-compatible@2.0.32

## 1.0.6

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16
  - @ai-sdk/openai-compatible@2.0.31

## 1.0.5

### Patch Changes

- 6fe0630: fix(provider/alibaba): fix cache control for non-system messages

## 1.0.4

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15
  - @ai-sdk/openai-compatible@2.0.30

## 1.0.3

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported
- Updated dependencies [99fbed8]
  - @ai-sdk/openai-compatible@2.0.29

## 1.0.2

### Patch Changes

- 4d8c6b9: feat (provider/alibaba): add video generation support

## 1.0.1

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/openai-compatible@2.0.28
  - @ai-sdk/provider-utils@4.0.14

## 1.0.0

### Major Changes

- aa924c7: feat(provider/alibaba): initial alibaba provider
