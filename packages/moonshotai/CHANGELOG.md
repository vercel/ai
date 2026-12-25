# @ai-sdk/moonshotai

## 0.0.41

### Patch Changes

- Updated dependencies [0797bb1]
  - @ai-sdk/provider-utils@3.0.49
  - @ai-sdk/openai-compatible@1.0.66

## 0.0.40

### Patch Changes

- Updated dependencies [a503655]
  - @ai-sdk/provider-utils@3.0.48
  - @ai-sdk/openai-compatible@1.0.65

## 0.0.39

### Patch Changes

- Updated dependencies [d4deb3b]
  - @ai-sdk/provider-utils@3.0.47
  - @ai-sdk/openai-compatible@1.0.64

## 0.0.38

### Patch Changes

- 28011ca: Avoid repeatedly normalizing array item schemas when preparing Moonshot tool and response schemas. Normalize object items and rewritten tuple items once while preserving existing prefix item order.
- Updated dependencies [c31e0a2]
  - @ai-sdk/provider-utils@3.0.46
  - @ai-sdk/openai-compatible@1.0.63

## 0.0.37

### Patch Changes

- Updated dependencies [49c554d]
- Updated dependencies [db18e4f]
- Updated dependencies [ce27f15]
- Updated dependencies [b753c03]
  - @ai-sdk/provider-utils@3.0.45
  - @ai-sdk/openai-compatible@1.0.62

## 0.0.36

### Patch Changes

- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
  - @ai-sdk/openai-compatible@1.0.61
  - @ai-sdk/provider-utils@3.0.44

## 0.0.35

### Patch Changes

- Updated dependencies [a1a772f]
  - @ai-sdk/provider-utils@3.0.43
  - @ai-sdk/openai-compatible@1.0.60

## 0.0.34

### Patch Changes

- ecab431: fix(moonshotai): accept root unions of objects (including local `$ref` branches) in tool and response schemas, and keep a root `type: "object"` beside `anyOf`

## 0.0.33

### Patch Changes

- 0a444c6: feat(provider/moonshotai): add kimi-k3.1-pro and kimi-k3.1-pro-highspeed

## 0.0.32

### Patch Changes

- 132eb8a: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [d7b0ffa]
- Updated dependencies [9944649]
- Updated dependencies [4146790]
  - @ai-sdk/provider-utils@3.0.42
  - @ai-sdk/openai-compatible@1.0.59

## 0.0.31

### Patch Changes

- 655c639: Enable structured output for unknown model IDs so future Moonshot models retain JSON schemas instead of silently falling back to JSON object mode.

## 0.0.30

### Patch Changes

- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
  - @ai-sdk/provider-utils@3.0.41
  - @ai-sdk/openai-compatible@1.0.58

## 0.0.29

### Patch Changes

- Updated dependencies [14810cb]
  - @ai-sdk/provider-utils@3.0.40
  - @ai-sdk/openai-compatible@1.0.57

## 0.0.28

### Patch Changes

- Updated dependencies [bf29419]
  - @ai-sdk/provider-utils@3.0.39
  - @ai-sdk/openai-compatible@1.0.56

## 0.0.27

### Patch Changes

- Updated dependencies [594787e]
  - @ai-sdk/provider@2.0.5
  - @ai-sdk/openai-compatible@1.0.55
  - @ai-sdk/provider-utils@3.0.38

## 0.0.26

### Patch Changes

- Updated dependencies [fd889a3]
- Updated dependencies [c2089a9]
- Updated dependencies [ab3990f]
  - @ai-sdk/openai-compatible@1.0.54
  - @ai-sdk/provider@2.0.4
  - @ai-sdk/provider-utils@3.0.37

## 0.0.25

### Patch Changes

- Updated dependencies [26165ee]
  - @ai-sdk/provider-utils@3.0.36
  - @ai-sdk/openai-compatible@1.0.53

## 0.0.24

### Patch Changes

- 9391f70: Add first-class Moonshot V1 auto and vision-preview model IDs while preserving custom and retired model ID support.
- e8a4fca: feat(provider/moonshotai): support Partial Mode for final assistant message prefixes
- 51f05ce: feat(provider/moonshotai): support chat log probabilities
- 497745e: Preserve Moonshot chat response metadata for generated and streamed responses.
- ff9e44b: Preserve documented Moonshot API error codes in HTTP and streaming errors.
- 30a28c2: Add provider-specific names for Moonshot AI system, user, and assistant messages.
- a5854a9: Add support for Moonshot predicted outputs.
- b909d7a: Support Kimi K3 dynamic tool-loading system messages.

## 0.0.23

### Patch Changes

- 71b1bb5: fix(provider/moonshotai): send max output tokens with the current Moonshot request field
- Updated dependencies [77d33c0]
  - @ai-sdk/provider-utils@3.0.35
  - @ai-sdk/openai-compatible@1.0.52

## 0.0.22

### Patch Changes

- cef6cbe: Normalize Moonshot structured output schemas and enable strict validation by default.
- c4c0ba6: Use native JSON Schema structured outputs for official Moonshot V1 models.
- Updated dependencies [e264a35]
  - @ai-sdk/openai-compatible@1.0.51

## 0.0.21

### Patch Changes

- 2836c36: fix(provider/moonshotai): align thinking and reasoning options by model
- 104d4e2: fix(provider/moonshotai): omit unsupported sampling parameters for Kimi models
- 47a3944: Omit required tool choice with a warning for Moonshot Kimi models that reject it.
- Updated dependencies [2fff9f1]
- Updated dependencies [f364ea0]
  - @ai-sdk/provider-utils@3.0.34
  - @ai-sdk/openai-compatible@1.0.50

## 0.0.20

### Patch Changes

- Updated dependencies [9e8e087]
  - @ai-sdk/provider-utils@3.0.33
  - @ai-sdk/openai-compatible@1.0.49

## 0.0.19

### Patch Changes

- Updated dependencies [0e51b7b]
  - @ai-sdk/provider-utils@3.0.32
  - @ai-sdk/openai-compatible@1.0.48

## 0.0.18

### Patch Changes

- Updated dependencies [7a6bdbc]
  - @ai-sdk/provider-utils@3.0.31
  - @ai-sdk/openai-compatible@1.0.47

## 0.0.17

### Patch Changes

- Updated dependencies [2fd6076]
  - @ai-sdk/provider-utils@3.0.30
  - @ai-sdk/openai-compatible@1.0.46

## 0.0.16

### Patch Changes

- 819c7c0: feat: add kimi-k3 model and `reasoningEffort` provider option
- Updated dependencies [21eef03]
  - @ai-sdk/openai-compatible@1.0.45

## 0.0.15

### Patch Changes

- Updated dependencies [514775f]
  - @ai-sdk/openai-compatible@1.0.44

## 0.0.14

### Patch Changes

- Updated dependencies [c6e1d1a]
  - @ai-sdk/provider-utils@3.0.29
  - @ai-sdk/openai-compatible@1.0.43

## 0.0.13

### Patch Changes

- Updated dependencies [b85c4fb]
  - @ai-sdk/provider-utils@3.0.28
  - @ai-sdk/openai-compatible@1.0.42

## 0.0.12

### Patch Changes

- Updated dependencies [9169261]
  - @ai-sdk/provider-utils@3.0.27
  - @ai-sdk/openai-compatible@1.0.41

## 0.0.11

### Patch Changes

- Updated dependencies [9f67efe]
- Updated dependencies [eea9166]
  - @ai-sdk/provider-utils@3.0.26
  - @ai-sdk/openai-compatible@1.0.40

## 0.0.10

### Patch Changes

- Updated dependencies [cb61408]
  - @ai-sdk/openai-compatible@1.0.39

## 0.0.9

### Patch Changes

- 783fa6c: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [783fa6c]
  - @ai-sdk/openai-compatible@1.0.38
  - @ai-sdk/provider-utils@3.0.25
  - @ai-sdk/provider@2.0.3

## 0.0.8

### Patch Changes

- 0a00b9b: trigger release for all packages after provenance setup
- Updated dependencies [0a00b9b]
  - @ai-sdk/openai-compatible@1.0.37
  - @ai-sdk/provider@2.0.2
  - @ai-sdk/provider-utils@3.0.24

## 0.0.7

### Patch Changes

- 5543cd1: Add AI Gateway hint to provider READMEs
- Updated dependencies [5543cd1]
  - @ai-sdk/openai-compatible@1.0.36

## 0.0.6

### Patch Changes

- Updated dependencies [a27a978]
  - @ai-sdk/provider-utils@3.0.23
  - @ai-sdk/openai-compatible@1.0.35

## 0.0.5

### Patch Changes

- Updated dependencies [6a2f01b]
- Updated dependencies [17d64e3]
  - @ai-sdk/provider-utils@3.0.22
  - @ai-sdk/openai-compatible@1.0.34

## 0.0.4

### Patch Changes

- Updated dependencies [20565b8]
  - @ai-sdk/provider-utils@3.0.21
  - @ai-sdk/openai-compatible@1.0.33

## 0.0.3

### Patch Changes

- f46806c: fix (provider/moonshotai): report cached tokens when streaming correctly

## 0.0.2

### Patch Changes

- 4e1117d: fix (provider/moonshotai): include usage when streaming

## 0.0.1

### Patch Changes

- 2adcbf7: feat(provider): add Moonshot AI provider
