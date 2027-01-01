# @ai-sdk/tool-bash

## 2.0.24

### Patch Changes

- ai@7.1.24

## 2.0.23

### Patch Changes

- ai@7.1.23

## 2.0.22

### Patch Changes

- Updated dependencies [fec9dbf]
  - ai@7.1.22

## 2.0.21

### Patch Changes

- Updated dependencies [5c62c90]
  - ai@7.1.21

## 2.0.20

### Patch Changes

- Updated dependencies [a49fdd1]
  - ai@7.1.20

## 2.0.19

### Patch Changes

- Updated dependencies [b6942d3]
- Updated dependencies [58718c8]
  - ai@7.1.19

## 2.0.18

### Patch Changes

- Updated dependencies [b76cfed]
- Updated dependencies [f1338f1]
- Updated dependencies [c3e7b1f]
  - ai@7.1.18

## 2.0.17

### Patch Changes

- Updated dependencies [14e5a14]
- Updated dependencies [1e1b321]
- Updated dependencies [dd0b991]
- Updated dependencies [3297dfe]
- Updated dependencies [fdcbe05]
- Updated dependencies [9bd9af3]
- Updated dependencies [18f20c1]
  - ai@7.1.17

## 2.0.16

### Patch Changes

- Updated dependencies [ea8c63b]
- Updated dependencies [94bffe0]
- Updated dependencies [ce6307f]
- Updated dependencies [0d9be52]
- Updated dependencies [56d8d1e]
- Updated dependencies [61a6a13]
- Updated dependencies [9224ff8]
- Updated dependencies [4175d36]
  - ai@7.1.16

## 2.0.15

### Patch Changes

- Updated dependencies [824f1f5]
- Updated dependencies [bb46f0c]
  - ai@7.1.15

## 2.0.14

### Patch Changes

- Updated dependencies [808ed47]
- Updated dependencies [d4d07c1]
- Updated dependencies [85e5691]
- Updated dependencies [94e47c0]
- Updated dependencies [74b142e]
- Updated dependencies [81bdf5a]
- Updated dependencies [38a108e]
- Updated dependencies [298c5ff]
  - ai@7.1.14

## 2.0.13

### Patch Changes

- Updated dependencies [24f345b]
  - ai@7.1.13

## 2.0.12

### Patch Changes

- Updated dependencies [56dde4b]
- Updated dependencies [56dde4b]
  - ai@7.1.12

## 2.0.11

### Patch Changes

- ai@7.1.11

## 2.0.10

### Patch Changes

- ai@7.1.10

## 2.0.9

### Patch Changes

- Updated dependencies [105c6d3]
  - ai@7.1.9

## 2.0.8

### Patch Changes

- Updated dependencies [8f17ea9]
- Updated dependencies [96916f5]
- Updated dependencies [ea7d695]
- Updated dependencies [1a4307a]
- Updated dependencies [05fc2d1]
  - ai@7.1.8

## 2.0.7

### Patch Changes

- ai@7.1.7

## 2.0.6

### Patch Changes

- Updated dependencies [0aa9b3f]
- Updated dependencies [f91a433]
  - ai@7.1.6

## 2.0.5

### Patch Changes

- Updated dependencies [958a7bf]
- Updated dependencies [9ac8756]
- Updated dependencies [d18fcc9]
- Updated dependencies [8f41d40]
- Updated dependencies [2a7964a]
  - ai@7.1.5

## 2.0.4

### Patch Changes

- Updated dependencies [c1966ec]
- Updated dependencies [93b8ff6]
  - ai@7.1.4

## 2.0.3

### Patch Changes

- Updated dependencies [8706855]
- Updated dependencies [f4b9fb9]
- Updated dependencies [654dd0d]
- Updated dependencies [bbcb309]
- Updated dependencies [c7e6ee8]
  - ai@7.1.3

## 2.0.2

### Patch Changes

- Updated dependencies [f6c4ee4]
- Updated dependencies [4c55494]
  - ai@7.1.2

## 2.0.1

### Patch Changes

- Updated dependencies [b039b9a]
  - ai@7.1.1

## 2.0.0

### Patch Changes

- Updated dependencies [0a479ef]
- Updated dependencies [38fc845]
  - ai@7.1.0

## 1.0.43

### Patch Changes

- ai@7.0.189

## 1.0.42

### Patch Changes

- 6adfd2d: Use the sandbox supplied through `experimental_sandbox` for bash tool execution and descriptions. `createBashTool()` now returns synchronously without requiring a sandbox, and creates custom working directories during execution in the current sandbox.

  Resolve dynamic tool descriptions in `HarnessAgent` using the current tool context and sandbox before sending them to the runtime.

  - ai@7.0.188

## 1.0.41

### Patch Changes

- Updated dependencies [db4d3bd]
- Updated dependencies [8246e9a]
- Updated dependencies [f958ef0]
- Updated dependencies [317a048]
- Updated dependencies [a13a1da]
  - ai@7.0.187

## 1.0.40

### Patch Changes

- 7c8923b: Promote `createBashTool` (`@ai-sdk/tool-bash`) and `createWebFetchTool` (`@ai-sdk/tool-web-fetch`) to stable exports, with deprecated experimental aliases for backwards compatibility.
  - ai@7.0.186

## 1.0.39

### Patch Changes

- ai@7.0.185

## 1.0.38

### Patch Changes

- ai@7.0.184

## 1.0.37

### Patch Changes

- ai@7.0.183

## 1.0.36

### Patch Changes

- Updated dependencies [ac22e59]
  - ai@7.0.182

## 1.0.35

### Patch Changes

- Updated dependencies [d834c5b]
- Updated dependencies [7760e33]
- Updated dependencies [28d17e6]
- Updated dependencies [797dc02]
  - ai@7.0.181

## 1.0.34

### Patch Changes

- ai@7.0.180

## 1.0.33

### Patch Changes

- Updated dependencies [7e55599]
  - ai@7.0.179

## 1.0.32

### Patch Changes

- 1d2c2ff: Bound bash tool output collection before returning it from supporting sandbox adapters, and copy retained prefixes so truncated results do not keep large source strings alive. Preserve output text, omission counts, command completion, exit codes, and timeout behavior. Custom sandbox implementations remain compatible; just-bash's interpreter buffering remains subject to its native execution limits.
- Updated dependencies [0b8cbfa]
- Updated dependencies [6815153]
- Updated dependencies [15bfd6b]
- Updated dependencies [15bfd6b]
- Updated dependencies [2613bb4]
- Updated dependencies [63593a7]
  - ai@7.0.178

## 1.0.31

### Patch Changes

- Updated dependencies [e403988]
- Updated dependencies [b792b56]
  - ai@7.0.177

## 1.0.30

### Patch Changes

- ai@7.0.176

## 1.0.29

### Patch Changes

- ai@7.0.175

## 1.0.28

### Patch Changes

- f630e0d: fix(tool-bash, tool-web-fetch): update zod dependency from 3.25.76 to 4.6.7 to address GHSA-mrhx-c7xc-m3w5
- Updated dependencies [3bea041]
- Updated dependencies [30d35eb]
- Updated dependencies [fab7478]
- Updated dependencies [10ff0b1]
- Updated dependencies [718824c]
- Updated dependencies [d99098a]
  - ai@7.0.174

## 1.0.27

### Patch Changes

- Updated dependencies [3c09e00]
- Updated dependencies [f43ee39]
- Updated dependencies [7ce7ffc]
- Updated dependencies [f6809e3]
- Updated dependencies [2559173]
- Updated dependencies [f1de9cb]
  - ai@7.0.173

## 1.0.26

### Patch Changes

- Updated dependencies [79d2004]
  - ai@7.0.172

## 1.0.25

### Patch Changes

- Updated dependencies [11323f9]
- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
- Updated dependencies [ceeee29]
- Updated dependencies [1a94af3]
  - ai@7.0.171

## 1.0.24

### Patch Changes

- Updated dependencies [91a67c2]
- Updated dependencies [84b1cb0]
  - ai@7.0.170

## 1.0.23

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [d9dd2b7]
  - ai@7.0.169

## 1.0.22

### Patch Changes

- Updated dependencies [65aa669]
- Updated dependencies [8585d7e]
  - ai@7.0.168

## 1.0.21

### Patch Changes

- Updated dependencies [9f37b45]
- Updated dependencies [404ce3b]
  - ai@7.0.167

## 1.0.20

### Patch Changes

- ai@7.0.166

## 1.0.19

### Patch Changes

- Updated dependencies [883fcde]
- Updated dependencies [6d21e8e]
  - ai@7.0.165

## 1.0.18

### Patch Changes

- ai@7.0.164

## 1.0.17

### Patch Changes

- Updated dependencies [5d18351]
- Updated dependencies [8da48db]
- Updated dependencies [fd7e8a7]
- Updated dependencies [36802d4]
- Updated dependencies [933dae3]
- Updated dependencies [e0143b0]
- Updated dependencies [934100c]
- Updated dependencies [c389374]
- Updated dependencies [892af4d]
- Updated dependencies [1a1da8d]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [2e44144]
  - ai@7.0.163

## 1.0.16

### Patch Changes

- Updated dependencies [857ca45]
- Updated dependencies [4d6d830]
  - ai@7.0.162

## 1.0.15

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
  - ai@7.0.161

## 1.0.14

### Patch Changes

- Updated dependencies [a71172d]
- Updated dependencies [cf27969]
- Updated dependencies [17b6923]
  - ai@7.0.160

## 1.0.13

### Patch Changes

- ai@7.0.159

## 1.0.12

### Patch Changes

- Updated dependencies [8ba3a5c]
- Updated dependencies [5c247e9]
  - ai@7.0.158

## 1.0.11

### Patch Changes

- Updated dependencies [0cc4921]
- Updated dependencies [077cfb3]
- Updated dependencies [eb768e2]
  - ai@7.0.157

## 1.0.10

### Patch Changes

- ai@7.0.156

## 1.0.9

### Patch Changes

- Updated dependencies [b6b9dca]
  - ai@7.0.155

## 1.0.8

### Patch Changes

- Updated dependencies [47236dd]
- Updated dependencies [c8e8866]
- Updated dependencies [1cf95c6]
  - ai@7.0.154

## 1.0.7

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
  - ai@7.0.153

## 1.0.6

### Patch Changes

- ai@7.0.152

## 1.0.5

### Patch Changes

- ai@7.0.151

## 1.0.4

### Patch Changes

- Updated dependencies [8e18d59]
  - ai@7.0.150

## 1.0.3

### Patch Changes

- Updated dependencies [1727442]
- Updated dependencies [0a5d0e7]
- Updated dependencies [10026d1]
  - ai@7.0.149

## 1.0.2

### Patch Changes

- e5b95d3: Add an optional per-command `timeout` in milliseconds to the bash tool.
  - ai@7.0.148

## 1.0.1

### Patch Changes

- d00577b: chore(tool-bash): mark the bash tool as experimental
- Updated dependencies [66e74dc]
  - ai@7.0.147

## 1.0.0

### Major Changes

- f64657e: feat(tool-bash): add the first-party bash tool

### Patch Changes

- Updated dependencies [0c2a9de]
- Updated dependencies [3785b2e]
- Updated dependencies [ab8eb61]
  - ai@7.0.146
