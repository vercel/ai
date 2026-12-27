# @ai-sdk/voyage

## 2.0.101

### Patch Changes

- Updated dependencies [b6942d3]
  - @ai-sdk/provider-utils@5.0.99

## 2.0.100

### Patch Changes

- Updated dependencies [9bd9af3]
- Updated dependencies [07cec96]
  - @ai-sdk/provider-utils@5.0.98

## 2.0.99

### Patch Changes

- Updated dependencies [645ac88]
- Updated dependencies [e281018]
  - @ai-sdk/provider-utils@5.0.97

## 2.0.98

### Patch Changes

- Updated dependencies [d4d07c1]
- Updated dependencies [38a108e]
  - @ai-sdk/provider-utils@5.0.96

## 2.0.97

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - @ai-sdk/provider-utils@5.0.95

## 2.0.96

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [ea7d695]
- Updated dependencies [759022f]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42

## 2.0.95

### Patch Changes

- fcf320a: Add model-aware typed `providerOptions` across all model types for Tier 3 providers.
- Updated dependencies [0aa9b3f]
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/provider-utils@5.0.93

## 2.0.94

### Patch Changes

- Updated dependencies [9ac8756]
  - @ai-sdk/provider-utils@5.0.92

## 2.0.93

### Patch Changes

- Updated dependencies [93b8ff6]
  - @ai-sdk/provider-utils@5.0.91

## 2.0.92

### Patch Changes

- Updated dependencies [654dd0d]
  - @ai-sdk/provider-utils@5.0.90

## 2.0.91

### Patch Changes

- Updated dependencies [4c55494]
  - @ai-sdk/provider-utils@5.0.89

## 2.0.90

### Patch Changes

- 52a423f: Export provider-specific model capability lookup functions with typed model IDs, endpoint-specific capabilities, and provider option descriptions and support, without API requests or configuration.
- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88

## 2.0.89

### Patch Changes

- Updated dependencies [f958ef0]
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87

## 2.0.88

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86

## 2.0.87

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85

## 2.0.86

### Patch Changes

- Updated dependencies [aa7cb79]
  - @ai-sdk/provider-utils@5.0.84

## 2.0.85

### Patch Changes

- Updated dependencies [1d2c2ff]
  - @ai-sdk/provider-utils@5.0.83

## 2.0.84

### Patch Changes

- Updated dependencies [10ff0b1]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82

## 2.0.83

### Patch Changes

- f5fc6ba: Derive known model ID suggestions from each provider's model catalog declarations so catalog updates automatically update autocomplete, while preserving existing suggestions, endpoint-specific model lists, and support for custom model IDs.

## 2.0.82

### Patch Changes

- Updated dependencies [6d50947]
  - @ai-sdk/provider-utils@5.0.81

## 2.0.81

### Patch Changes

- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/provider@4.0.38

## 2.0.80

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79

## 2.0.79

### Patch Changes

- Updated dependencies [88b9575]
  - @ai-sdk/provider-utils@5.0.78

## 2.0.78

### Patch Changes

- Updated dependencies [9f37b45]
  - @ai-sdk/provider-utils@5.0.77

## 2.0.77

### Patch Changes

- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [cab9c1f]
- Updated dependencies [c70adf6]
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/provider@4.0.37

## 2.0.76

### Patch Changes

- 793220f: Refactor Voyage model ID logic into a model catalog that declares capabilities and provider options, and generate provider capability documentation from it. Request behavior is unchanged.

## 2.0.75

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

## 2.0.74

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74

## 2.0.73

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - @ai-sdk/provider-utils@5.0.73

## 2.0.72

### Patch Changes

- 7716e18: Support promises and synchronous or asynchronous callbacks in provider API key and token settings. Resolve credentials per authenticated request while preserving existing authentication behavior and synchronous credential serialization.

  The experimental OpenAI Live `getServerWebSocketConfig()` method can now resolve asynchronously. Await its result before using the connection settings.

- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/provider@4.0.35

## 2.0.71

### Patch Changes

- Updated dependencies [61a315e]
  - @ai-sdk/provider-utils@5.0.71

## 2.0.70

### Patch Changes

- Updated dependencies [57086ff]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70

## 2.0.69

### Patch Changes

- Updated dependencies [e64ed82]
  - @ai-sdk/provider-utils@5.0.69

## 2.0.68

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - @ai-sdk/provider-utils@5.0.68

## 2.0.67

### Patch Changes

- Updated dependencies [8202f5b]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/provider@4.0.33

## 2.0.66

### Patch Changes

- Updated dependencies [10026d1]
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/provider-utils@5.0.66

## 2.0.65

### Patch Changes

- 1df9c88: Defer construction of provider validation schemas until first use to reduce package import time.
- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65

## 2.0.64

### Patch Changes

- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64

## 2.0.63

### Patch Changes

- Updated dependencies [60cc252]
  - @ai-sdk/provider@4.0.30
  - @ai-sdk/provider-utils@5.0.63

## 2.0.62

### Patch Changes

- Updated dependencies [0957554]
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62

## 2.0.61

### Patch Changes

- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - @ai-sdk/provider-utils@5.0.61

## 2.0.60

### Patch Changes

- Updated dependencies [2e89fa4]
  - @ai-sdk/provider-utils@5.0.60

## 2.0.59

### Patch Changes

- Updated dependencies [9667bf2]
- Updated dependencies [e57803c]
- Updated dependencies [81663cc]
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27

## 2.0.58

### Patch Changes

- 5cf13d2: feat: map the top level embedding dimensions to provider settings
- Updated dependencies [4dbc902]
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/provider-utils@5.0.58

## 2.0.57

### Patch Changes

- Updated dependencies [9184a35]
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57

## 2.0.56

### Patch Changes

- Updated dependencies [d3bcad9]
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/provider-utils@5.0.56

## 2.0.55

### Patch Changes

- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/provider@4.0.23

## 2.0.54

### Patch Changes

- Updated dependencies [2959d35]
- Updated dependencies [59116e6]
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54

## 2.0.53

### Patch Changes

- Updated dependencies [8c65988]
- Updated dependencies [527a163]
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53

## 2.0.52

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [ede5b89]
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 2.0.51

### Patch Changes

- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/provider-utils@5.0.51

## 2.0.50

### Patch Changes

- Updated dependencies [e3605f6]
- Updated dependencies [525efc5]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/provider@4.0.19

## 2.0.49

### Patch Changes

- Updated dependencies [af9597b]
- Updated dependencies [bc49f78]
  - @ai-sdk/provider-utils@5.0.49

## 2.0.48

### Patch Changes

- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48

## 2.0.47

### Patch Changes

- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [771e74b]
  - @ai-sdk/provider-utils@5.0.47

## 2.0.46

### Patch Changes

- Updated dependencies [ffb0e76]
  - @ai-sdk/provider@4.0.18
  - @ai-sdk/provider-utils@5.0.46

## 2.0.45

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45

## 2.0.44

### Patch Changes

- Updated dependencies [0455398]
  - @ai-sdk/provider-utils@5.0.44

## 2.0.43

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [a7dd893]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/provider@4.0.17

## 2.0.42

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/provider@4.0.16

## 2.0.41

### Patch Changes

- Updated dependencies [5c0054d]
- Updated dependencies [39535af]
  - @ai-sdk/provider@4.0.15
  - @ai-sdk/provider-utils@5.0.41

## 2.0.40

### Patch Changes

- Updated dependencies [5ec21a6]
- Updated dependencies [7469a3b]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/provider@4.0.14
  - @ai-sdk/provider-utils@5.0.40

## 2.0.39

### Patch Changes

- Updated dependencies [9942196]
  - @ai-sdk/provider@4.0.13
  - @ai-sdk/provider-utils@5.0.39

## 2.0.38

### Patch Changes

- Updated dependencies [912fb01]
  - @ai-sdk/provider@4.0.12
  - @ai-sdk/provider-utils@5.0.38

## 2.0.37

### Patch Changes

- Updated dependencies [a4ba394]
- Updated dependencies [45099da]
- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - @ai-sdk/provider@4.0.11
  - @ai-sdk/provider-utils@5.0.37

## 2.0.36

### Patch Changes

- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36

## 2.0.35

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider@4.0.10
  - @ai-sdk/provider-utils@5.0.35

## 2.0.34

### Patch Changes

- Updated dependencies [aa45741]
  - @ai-sdk/provider@4.0.9
  - @ai-sdk/provider-utils@5.0.34

## 2.0.33

### Patch Changes

- Updated dependencies [90192f1]
  - @ai-sdk/provider-utils@5.0.33

## 2.0.32

### Patch Changes

- Updated dependencies [3e125ba]
  - @ai-sdk/provider-utils@5.0.32

## 2.0.31

### Patch Changes

- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
  - @ai-sdk/provider-utils@5.0.31

## 2.0.30

### Patch Changes

- Updated dependencies [591d25b]
  - @ai-sdk/provider@4.0.8
  - @ai-sdk/provider-utils@5.0.30

## 2.0.29

### Patch Changes

- Updated dependencies [b74971f]
  - @ai-sdk/provider-utils@5.0.29

## 2.0.28

### Patch Changes

- Updated dependencies [e6087c9]
  - @ai-sdk/provider-utils@5.0.28

## 2.0.27

### Patch Changes

- Updated dependencies [7fbfc6d]
  - @ai-sdk/provider-utils@5.0.27

## 2.0.26

### Patch Changes

- Updated dependencies [401a4ba]
  - @ai-sdk/provider-utils@5.0.26

## 2.0.25

### Patch Changes

- Updated dependencies [ad6a650]
- Updated dependencies [81cd026]
  - @ai-sdk/provider@4.0.7
  - @ai-sdk/provider-utils@5.0.25

## 2.0.24

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24

## 2.0.23

### Patch Changes

- Updated dependencies [3469d0c]
  - @ai-sdk/provider@4.0.6
  - @ai-sdk/provider-utils@5.0.23

## 2.0.22

### Patch Changes

- Updated dependencies [2b60826]
  - @ai-sdk/provider-utils@5.0.22

## 2.0.21

### Patch Changes

- Updated dependencies [1bec07d]
  - @ai-sdk/provider-utils@5.0.21

## 2.0.20

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20

## 2.0.19

### Patch Changes

- Updated dependencies [79e133c]
  - @ai-sdk/provider@4.0.5
  - @ai-sdk/provider-utils@5.0.19

## 2.0.18

### Patch Changes

- Updated dependencies [5fc7da5]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18

## 2.0.17

### Patch Changes

- Updated dependencies [fa95504]
  - @ai-sdk/provider-utils@5.0.17

## 2.0.16

### Patch Changes

- Updated dependencies [d8210b6]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16

## 2.0.15

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [6a5bdff]
  - @ai-sdk/provider-utils@5.0.15

## 2.0.14

### Patch Changes

- Updated dependencies [0c464d9]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14

## 2.0.13

### Patch Changes

- Updated dependencies [1e2f324]
  - @ai-sdk/provider@4.0.4
  - @ai-sdk/provider-utils@5.0.13

## 2.0.12

### Patch Changes

- Updated dependencies [02ffdcb]
- Updated dependencies [76cb673]
  - @ai-sdk/provider-utils@5.0.12

## 2.0.11

### Patch Changes

- Updated dependencies [cd06458]
  - @ai-sdk/provider-utils@5.0.11

## 2.0.10

### Patch Changes

- Updated dependencies [31c7be8]
  - @ai-sdk/provider-utils@5.0.10

## 2.0.9

### Patch Changes

- Updated dependencies [4be62c1]
- Updated dependencies [7805e4a]
- Updated dependencies [cd12954]
  - @ai-sdk/provider-utils@5.0.9

## 2.0.8

### Patch Changes

- Updated dependencies [e193290]
  - @ai-sdk/provider-utils@5.0.8

## 2.0.7

### Patch Changes

- Updated dependencies [0f93c57]
  - @ai-sdk/provider@4.0.3
  - @ai-sdk/provider-utils@5.0.7

## 2.0.6

### Patch Changes

- Updated dependencies [ac306ed]
  - @ai-sdk/provider-utils@5.0.6

## 2.0.5

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.
- Updated dependencies [5c5c0f5]
  - @ai-sdk/provider@4.0.2
  - @ai-sdk/provider-utils@5.0.5

## 2.0.4

### Patch Changes

- Updated dependencies [c6f5e62]
  - @ai-sdk/provider-utils@5.0.4

## 2.0.3

### Patch Changes

- Updated dependencies [8c616f0]
  - @ai-sdk/provider-utils@5.0.3

## 2.0.2

### Patch Changes

- Updated dependencies [0274f34]
  - @ai-sdk/provider@4.0.1
  - @ai-sdk/provider-utils@5.0.2

## 2.0.1

### Patch Changes

- Updated dependencies [6a436e3]
  - @ai-sdk/provider-utils@5.0.1

## 2.0.0

### Major Changes

- 4963f11: add voyage ai provider with embedding and reranking support
- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup
- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- 0c4c275: trigger initial canary release
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- b8396f0: trigger initial beta release
- c25eb7a: chore(voyage): trigger canary release at 2.0.0

## 2.0.0-beta.25

### Patch Changes

- Updated dependencies [0416e3e]
  - @ai-sdk/provider@4.0.0-beta.20
  - @ai-sdk/provider-utils@5.0.0-beta.50

## 2.0.0-beta.24

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/provider-utils@5.0.0-beta.49
  - @ai-sdk/provider@4.0.0-beta.19

## 2.0.0-canary.23

### Patch Changes

- Updated dependencies [aeda373]
- Updated dependencies [375fdd7]
- Updated dependencies [b4507d5]
  - @ai-sdk/provider-utils@5.0.0-canary.48

## 2.0.0-canary.22

### Patch Changes

- Updated dependencies [bae5e2b]
  - @ai-sdk/provider-utils@5.0.0-canary.47

## 2.0.0-canary.21

### Patch Changes

- Updated dependencies [ce769dd]
  - @ai-sdk/provider@4.0.0-canary.18
  - @ai-sdk/provider-utils@5.0.0-canary.46

## 2.0.0-canary.20

### Patch Changes

- Updated dependencies [ee798eb]
- Updated dependencies [daf6637]
  - @ai-sdk/provider-utils@5.0.0-canary.45

## 2.0.0-canary.19

### Patch Changes

- Updated dependencies [6c93e36]
- Updated dependencies [f617ac2]
  - @ai-sdk/provider-utils@5.0.0-canary.44

## 2.0.0-canary.18

### Patch Changes

- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- Updated dependencies [7fc6bd6]
  - @ai-sdk/provider-utils@5.0.0-canary.43
  - @ai-sdk/provider@4.0.0-canary.17

## 2.0.0-canary.17

### Patch Changes

- Updated dependencies [a6617c5]
  - @ai-sdk/provider-utils@5.0.0-canary.42

## 2.0.0-canary.16

### Patch Changes

- Updated dependencies [28dfa06]
- Updated dependencies [e93fa91]
  - @ai-sdk/provider-utils@5.0.0-canary.41

## 2.0.0-canary.15

### Patch Changes

- Updated dependencies [a7de9c9]
  - @ai-sdk/provider-utils@5.0.0-canary.40

## 2.0.0-canary.14

### Patch Changes

- Updated dependencies [105f95b]
  - @ai-sdk/provider-utils@5.0.0-canary.39

## 2.0.0-canary.13

### Patch Changes

- Updated dependencies [ca446f8]
  - @ai-sdk/provider-utils@5.0.0-canary.38

## 2.0.0-canary.12

### Patch Changes

- Updated dependencies [d848405]
  - @ai-sdk/provider-utils@5.0.0-canary.37

## 2.0.0-canary.11

### Patch Changes

- Updated dependencies [ca39020]
  - @ai-sdk/provider-utils@5.0.0-canary.36

## 2.0.0-canary.10

### Patch Changes

- Updated dependencies [f634bac]
  - @ai-sdk/provider-utils@5.0.0-canary.35

## 2.0.0-canary.9

### Patch Changes

- Updated dependencies [69254e0]
- Updated dependencies [3015fc3]
  - @ai-sdk/provider-utils@5.0.0-canary.34

## 2.0.0-canary.8

### Patch Changes

- c25eb7a: chore(voyage): trigger canary release at 2.0.0

## 1.0.0-canary.7

### Patch Changes

- Updated dependencies [2427d88]
  - @ai-sdk/provider-utils@5.0.0-canary.33

## 1.0.0-canary.6

### Patch Changes

- Updated dependencies [5463d0d]
  - @ai-sdk/provider-utils@5.0.0-canary.32
  - @ai-sdk/provider@4.0.0-canary.16

## 1.0.0-canary.5

### Patch Changes

- 0c4c275: trigger initial canary release
- Updated dependencies [0c4c275]
  - @ai-sdk/provider-utils@5.0.0-canary.31
  - @ai-sdk/provider@4.0.0-canary.15

## 1.0.0-beta.4

### Major Changes

- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- Updated dependencies [08d2129]
  - @ai-sdk/provider-utils@5.0.0-beta.30

## 1.0.0-beta.3

### Patch Changes

- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [9bd6512]
- Updated dependencies [258c093]
- Updated dependencies [b6783da]
  - @ai-sdk/provider-utils@5.0.0-beta.29
  - @ai-sdk/provider@4.0.0-beta.14

## 1.0.0-beta.2

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup
- Updated dependencies [9f0e36c]
  - @ai-sdk/provider@4.0.0-beta.13
  - @ai-sdk/provider-utils@5.0.0-beta.28

## 1.0.0-beta.1

### Patch Changes

- Updated dependencies [785fe16]
- Updated dependencies [67df0a0]
- Updated dependencies [befb78c]
- Updated dependencies [0458559]
- Updated dependencies [5852c0a]
- Updated dependencies [fc92055]
  - @ai-sdk/provider-utils@5.0.0-beta.27

## 1.0.0-beta.0

### Major Changes

- 4963f11: add voyage ai provider with embedding and reranking support

### Patch Changes

- Updated dependencies [2e98477]
  - @ai-sdk/provider-utils@5.0.0-beta.26
