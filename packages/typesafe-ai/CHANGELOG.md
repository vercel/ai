# @ai-sdk/typesafe-ai

## 3.0.59

### Patch Changes

- Updated dependencies [b6942d3]
  - @ai-sdk/provider-utils@5.0.99

## 3.0.58

### Patch Changes

- Updated dependencies [9bd9af3]
- Updated dependencies [07cec96]
  - @ai-sdk/provider-utils@5.0.98

## 3.0.57

### Patch Changes

- Updated dependencies [645ac88]
- Updated dependencies [e281018]
  - @ai-sdk/provider-utils@5.0.97

## 3.0.56

### Patch Changes

- Updated dependencies [d4d07c1]
- Updated dependencies [38a108e]
  - @ai-sdk/provider-utils@5.0.96

## 3.0.55

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - @ai-sdk/provider-utils@5.0.95

## 3.0.54

### Patch Changes

- a4d3a8c: feat(provider/typesafe-ai,gateway): add Jev 1.16.0 to the TypeSafe AI and AI Gateway decision model catalogs

## 3.0.53

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [ea7d695]
- Updated dependencies [759022f]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42

## 3.0.52

### Patch Changes

- 3b51e8b: Add model-aware typed `providerOptions` across all model types for Tier 4 providers.
- Updated dependencies [0aa9b3f]
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/provider-utils@5.0.93

## 3.0.51

### Patch Changes

- Updated dependencies [9ac8756]
  - @ai-sdk/provider-utils@5.0.92

## 3.0.50

### Patch Changes

- Updated dependencies [93b8ff6]
  - @ai-sdk/provider-utils@5.0.91

## 3.0.49

### Patch Changes

- Updated dependencies [654dd0d]
  - @ai-sdk/provider-utils@5.0.90

## 3.0.48

### Patch Changes

- Updated dependencies [4c55494]
  - @ai-sdk/provider-utils@5.0.89

## 3.0.47

### Patch Changes

- 52a423f: Export provider-specific model capability lookup functions with typed model IDs, endpoint-specific capabilities, and provider option descriptions and support, without API requests or configuration.
- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88

## 3.0.46

### Patch Changes

- Updated dependencies [f958ef0]
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87

## 3.0.45

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86

## 3.0.44

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85

## 3.0.43

### Patch Changes

- Updated dependencies [aa7cb79]
  - @ai-sdk/provider-utils@5.0.84

## 3.0.42

### Patch Changes

- Updated dependencies [1d2c2ff]
  - @ai-sdk/provider-utils@5.0.83

## 3.0.41

### Patch Changes

- Updated dependencies [10ff0b1]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82

## 3.0.40

### Patch Changes

- Updated dependencies [6d50947]
  - @ai-sdk/provider-utils@5.0.81

## 3.0.39

### Patch Changes

- 05bf552: Add a TypeSafe AI decision model catalog for model ID suggestions, supported question types, image inputs, and call-level and file-part provider options.
- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/provider@4.0.38

## 3.0.38

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79

## 3.0.37

### Patch Changes

- Updated dependencies [88b9575]
  - @ai-sdk/provider-utils@5.0.78

## 3.0.36

### Patch Changes

- Updated dependencies [9f37b45]
  - @ai-sdk/provider-utils@5.0.77

## 3.0.35

### Patch Changes

- c70adf6: Fix TypeSafe decision requests with primitive JSON state by serializing those values as text, reject empty criteria and null or undefined Score levels before sending a request, and expose structured Score legends in provider metadata. Allow omitted or null Box instructions and null Boolean criteria in experimental decision question types.
- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [cab9c1f]
- Updated dependencies [c70adf6]
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/provider@4.0.37

## 3.0.34

### Patch Changes

- Updated dependencies [36802d4]
- Updated dependencies [e0143b0]
- Updated dependencies [934100c]
- Updated dependencies [892af4d]
- Updated dependencies [89aff56]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [4bb73b0]
- Updated dependencies [2e44144]
  - @ai-sdk/provider@4.0.36
  - @ai-sdk/provider-utils@5.0.75

## 3.0.33

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74

## 3.0.32

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - @ai-sdk/provider-utils@5.0.73

## 3.0.31

### Patch Changes

- 7716e18: Support promises and synchronous or asynchronous callbacks in provider API key and token settings. Resolve credentials per authenticated request while preserving existing authentication behavior and synchronous credential serialization.

  The experimental OpenAI Live `getServerWebSocketConfig()` method can now resolve asynchronously. Await its result before using the connection settings.

- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/provider@4.0.35

## 3.0.30

### Patch Changes

- Updated dependencies [61a315e]
  - @ai-sdk/provider-utils@5.0.71

## 3.0.29

### Patch Changes

- Updated dependencies [57086ff]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70

## 3.0.28

### Patch Changes

- Updated dependencies [e64ed82]
  - @ai-sdk/provider-utils@5.0.69

## 3.0.27

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - @ai-sdk/provider-utils@5.0.68

## 3.0.26

### Patch Changes

- Updated dependencies [8202f5b]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/provider@4.0.33

## 3.0.25

### Patch Changes

- Updated dependencies [10026d1]
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/provider-utils@5.0.66

## 3.0.24

### Patch Changes

- b9f9a30: Defer construction of provider validation schemas until first use to reduce package import time.
- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65

## 3.0.23

### Patch Changes

- 0c2a9de: Add `maxOutputTokens` and `reasoning` to experimental decision calls and forward them to language-model-backed decisions. Language-model adapters keep reasoning disabled when omitted. Native decision providers warn when either setting is unsupported.
- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64

## 3.0.22

### Patch Changes

- Updated dependencies [60cc252]
  - @ai-sdk/provider@4.0.30
  - @ai-sdk/provider-utils@5.0.63

## 3.0.21

### Patch Changes

- 0957554: Add `box` decision question type with image bounds for TypeSafe AI.
- Updated dependencies [0957554]
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62

## 3.0.20

### Patch Changes

- 8c5a1d7: feat(typesafe): avoid duplicate image references and add insertReference
- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - @ai-sdk/provider-utils@5.0.61

## 3.0.19

### Patch Changes

- cd724ba: Add PNG and JPEG image input support to decision models using multipart uploads, including the required image header and file-level `typesafe.reference` provider options for referencing images in instructions and criteria.

  Add the `typesafe.longContext` provider option to enable experimental 262k-token context limits, and add the `jev-1.13.0`, `jev-1.14.0`, and `jev-preview` model IDs alongside `jev-latest`.

- Updated dependencies [2e89fa4]
  - @ai-sdk/provider-utils@5.0.60

## 3.0.18

### Patch Changes

- Updated dependencies [9667bf2]
- Updated dependencies [e57803c]
- Updated dependencies [81663cc]
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27

## 3.0.17

### Patch Changes

- Updated dependencies [4dbc902]
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/provider-utils@5.0.58

## 3.0.16

### Patch Changes

- 9184a35: Add ordered text, file, and JSON parts to experimental decision state. Support image input in OpenAI Decisions and language model adapters. Gateway retains its existing string and JSON request format and rejects files, as does TypeSafe AI.

  Arrays passed directly as state now contain decision state parts. Wrap JSON arrays in an object or a json part.

  Normalize all public state forms into an array of parts before calling decision providers. Providers receive text and JSON objects as text and json parts.

  Serialize decision file bytes as base64 in OpenTelemetry state attributes. Model-call spans record normalized state parts, while outer spans retain public state inputs.

  Preserve native JSON state in TypeSafe AI when state contains one JSON part. Label shared state in language-model decision prompts.

- Updated dependencies [9184a35]
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57

## 3.0.15

### Patch Changes

- Updated dependencies [d3bcad9]
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/provider-utils@5.0.56

## 3.0.14

### Patch Changes

- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/provider@4.0.23

## 3.0.13

### Patch Changes

- 2959d35: feat: rename `evaluate` to `decide`
- e6d6dab: feat(typesafe-ai): read `TYPESAFE_AI_BASE_URL` when no explicit base URL is configured
- Updated dependencies [2959d35]
- Updated dependencies [59116e6]
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54

## 3.0.12

### Patch Changes

- Updated dependencies [8c65988]
- Updated dependencies [527a163]
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53

## 3.0.11

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [ede5b89]
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 3.0.10

### Patch Changes

- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/provider-utils@5.0.51

## 3.0.9

### Patch Changes

- Updated dependencies [e3605f6]
- Updated dependencies [525efc5]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/provider@4.0.19

## 3.0.8

### Patch Changes

- Updated dependencies [af9597b]
- Updated dependencies [bc49f78]
  - @ai-sdk/provider-utils@5.0.49

## 3.0.7

### Patch Changes

- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48

## 3.0.6

### Patch Changes

- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [771e74b]
  - @ai-sdk/provider-utils@5.0.47

## 3.0.5

### Patch Changes

- Updated dependencies [ffb0e76]
  - @ai-sdk/provider@4.0.18
  - @ai-sdk/provider-utils@5.0.46

## 3.0.4

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45

## 3.0.3

### Patch Changes

- Updated dependencies [0455398]
  - @ai-sdk/provider-utils@5.0.44

## 3.0.2

### Patch Changes

- 7fb07aa: fix(typesafe-ai): surface the error_type code instead of a generic failure message

## 3.0.1

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [a7dd893]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/provider@4.0.17

## 3.0.0

### Major Changes

- 8c4aa22: Add the TypeSafe provider for `experimental_evaluate`, supporting native Choice, Score, and Boolean questions in one request, structured JSON rubrics, probability distributions, confidence metadata, and workflow serialization.

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/provider@4.0.16
