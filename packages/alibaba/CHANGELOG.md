# @ai-sdk/alibaba

## 0.0.42

### Patch Changes

- Updated dependencies [0797bb1]
  - @ai-sdk/provider-utils@3.0.49
  - @ai-sdk/openai-compatible@1.0.66

## 0.0.41

### Patch Changes

- Updated dependencies [a503655]
  - @ai-sdk/provider-utils@3.0.48
  - @ai-sdk/openai-compatible@1.0.65

## 0.0.40

### Patch Changes

- Updated dependencies [d4deb3b]
  - @ai-sdk/provider-utils@3.0.47
  - @ai-sdk/openai-compatible@1.0.64

## 0.0.39

### Patch Changes

- 4ddb1fa: Prevent streaming tool calls from finalizing on parsable partial JSON. A tool call was treated as complete as soon as its accumulated arguments parsed as JSON, so a stream that sent valid JSON early and more argument text in later deltas ran the tool with truncated arguments. Tool calls are now finalized when the stream ends.

## 0.0.38

### Patch Changes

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

- ef8266b: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [d7b0ffa]
- Updated dependencies [9944649]
- Updated dependencies [4146790]
  - @ai-sdk/provider-utils@3.0.42
  - @ai-sdk/openai-compatible@1.0.59

## 0.0.33

### Patch Changes

- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
  - @ai-sdk/provider-utils@3.0.41
  - @ai-sdk/openai-compatible@1.0.58

## 0.0.32

### Patch Changes

- Updated dependencies [14810cb]
  - @ai-sdk/provider-utils@3.0.40
  - @ai-sdk/openai-compatible@1.0.57

## 0.0.31

### Patch Changes

- Updated dependencies [bf29419]
  - @ai-sdk/provider-utils@3.0.39
  - @ai-sdk/openai-compatible@1.0.56

## 0.0.30

### Patch Changes

- Updated dependencies [594787e]
  - @ai-sdk/provider@2.0.5
  - @ai-sdk/openai-compatible@1.0.55
  - @ai-sdk/provider-utils@3.0.38

## 0.0.29

### Patch Changes

- 1f0e0af: fix(alibaba): use model-specific structured output modes

## 0.0.28

### Patch Changes

- b6cae9b: feat(alibaba): preserve reasoning in multi-turn requests by default on supported models

## 0.0.27

### Patch Changes

- 2c72feb: fix(deepseek): preserve reasoning streams across empty tool-call deltas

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

- Updated dependencies [77d33c0]
  - @ai-sdk/provider-utils@3.0.35
  - @ai-sdk/openai-compatible@1.0.52

## 0.0.23

### Patch Changes

- Updated dependencies [e264a35]
  - @ai-sdk/openai-compatible@1.0.51

## 0.0.22

### Patch Changes

- Updated dependencies [2fff9f1]
- Updated dependencies [f364ea0]
  - @ai-sdk/provider-utils@3.0.34
  - @ai-sdk/openai-compatible@1.0.50

## 0.0.21

### Patch Changes

- Updated dependencies [9e8e087]
  - @ai-sdk/provider-utils@3.0.33
  - @ai-sdk/openai-compatible@1.0.49

## 0.0.20

### Patch Changes

- Updated dependencies [0e51b7b]
  - @ai-sdk/provider-utils@3.0.32
  - @ai-sdk/openai-compatible@1.0.48

## 0.0.19

### Patch Changes

- Updated dependencies [7a6bdbc]
  - @ai-sdk/provider-utils@3.0.31
  - @ai-sdk/openai-compatible@1.0.47

## 0.0.18

### Patch Changes

- Updated dependencies [2fd6076]
  - @ai-sdk/provider-utils@3.0.30
  - @ai-sdk/openai-compatible@1.0.46

## 0.0.17

### Patch Changes

- Updated dependencies [21eef03]
  - @ai-sdk/openai-compatible@1.0.45

## 0.0.16

### Patch Changes

- Updated dependencies [514775f]
  - @ai-sdk/openai-compatible@1.0.44

## 0.0.15

### Patch Changes

- Updated dependencies [c6e1d1a]
  - @ai-sdk/provider-utils@3.0.29
  - @ai-sdk/openai-compatible@1.0.43

## 0.0.14

### Patch Changes

- Updated dependencies [b85c4fb]
  - @ai-sdk/provider-utils@3.0.28
  - @ai-sdk/openai-compatible@1.0.42

## 0.0.13

### Patch Changes

- Updated dependencies [9169261]
  - @ai-sdk/provider-utils@3.0.27
  - @ai-sdk/openai-compatible@1.0.41

## 0.0.12

### Patch Changes

- Updated dependencies [9f67efe]
- Updated dependencies [eea9166]
  - @ai-sdk/provider-utils@3.0.26
  - @ai-sdk/openai-compatible@1.0.40

## 0.0.11

### Patch Changes

- 990e4a7: feat(alibaba): add embedding model support

## 0.0.10

### Patch Changes

- 544fbab: Add `qwen3.7-max` model ID to Alibaba and AI Gateway.

## 0.0.9

### Patch Changes

- Updated dependencies [cb61408]
  - @ai-sdk/openai-compatible@1.0.39

## 0.0.8

### Patch Changes

- 783fa6c: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [783fa6c]
  - @ai-sdk/openai-compatible@1.0.38
  - @ai-sdk/provider-utils@3.0.25
  - @ai-sdk/provider@2.0.3

## 0.0.7

### Patch Changes

- 0a00b9b: trigger release for all packages after provenance setup
- Updated dependencies [0a00b9b]
  - @ai-sdk/openai-compatible@1.0.37
  - @ai-sdk/provider@2.0.2
  - @ai-sdk/provider-utils@3.0.24

## 0.0.6

### Patch Changes

- 5543cd1: Add AI Gateway hint to provider READMEs
- Updated dependencies [5543cd1]
  - @ai-sdk/openai-compatible@1.0.36

## 0.0.5

### Patch Changes

- Updated dependencies [a27a978]
  - @ai-sdk/provider-utils@3.0.23
  - @ai-sdk/openai-compatible@1.0.35

## 0.0.4

### Patch Changes

- d00c757: fix(provider/alibaba): handle single-item content array cache control

## 0.0.3

### Patch Changes

- Updated dependencies [6a2f01b]
- Updated dependencies [17d64e3]
  - @ai-sdk/provider-utils@3.0.22
  - @ai-sdk/openai-compatible@1.0.34

## 0.0.2

### Patch Changes

- 1fab23f: fix(provider/alibaba): fix cache control for non-system messages

## 0.0.1

### Patch Changes

- decc312: feat (provider/alibaba): initial alibaba provider
