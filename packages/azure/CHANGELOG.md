# @ai-sdk/azure

## 3.0.163

### Patch Changes

- Updated dependencies [7d6f745]
  - @ai-sdk/openai@3.0.151

## 3.0.162

### Patch Changes

- 902835a: fix(azure): route mai-transcribe-2.5 to the Azure Speech API

## 3.0.161

### Patch Changes

- ec5ec0e: fix(azure): read `promptCacheBreakpoint` on messages and content parts under both `providerOptions.azure` and `providerOptions.openai` for Azure OpenAI Responses models. A breakpoint under `openai` was ignored, so it was not sent.
- Updated dependencies [ec5ec0e]
- Updated dependencies [6ab4428]
  - @ai-sdk/openai@3.0.150

## 3.0.160

### Patch Changes

- Updated dependencies [e2da4bf]
- Updated dependencies [1813680]
- Updated dependencies [54d2aab]
  - @ai-sdk/openai@3.0.149

## 3.0.159

### Patch Changes

- Updated dependencies [d97e656]
  - @ai-sdk/openai@3.0.148

## 3.0.158

### Patch Changes

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69
  - @ai-sdk/openai@3.0.147
  - @ai-sdk/deepseek@2.0.84

## 3.0.157

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68
  - @ai-sdk/deepseek@2.0.83
  - @ai-sdk/openai@3.0.146

## 3.0.156

### Patch Changes

- Updated dependencies [4acbcc9]
  - @ai-sdk/openai@3.0.145

## 3.0.155

### Patch Changes

- 0bf4ade: feat(azure): support MAI-Image-2.7 and MAI-Image-2.7-Flash with the `background` option
- Updated dependencies [7be5eed]
- Updated dependencies [d59eee0]
  - @ai-sdk/openai@3.0.144
  - @ai-sdk/provider-utils@4.0.67
  - @ai-sdk/deepseek@2.0.82

## 3.0.154

### Patch Changes

- Updated dependencies [61c32d9]
  - @ai-sdk/openai@3.0.143

## 3.0.153

### Patch Changes

- Updated dependencies [5a14668]
- Updated dependencies [5a14668]
  - @ai-sdk/openai@3.0.142

## 3.0.152

### Patch Changes

- Updated dependencies [cbfe771]
  - @ai-sdk/openai@3.0.141

## 3.0.151

### Patch Changes

- Updated dependencies [e38b209]
- Updated dependencies [88bb257]
  - @ai-sdk/openai@3.0.140
  - @ai-sdk/provider-utils@4.0.66
  - @ai-sdk/deepseek@2.0.81

## 3.0.150

### Patch Changes

- Updated dependencies [f0dee4b]
  - @ai-sdk/provider-utils@4.0.65
  - @ai-sdk/deepseek@2.0.80
  - @ai-sdk/openai@3.0.139

## 3.0.149

### Patch Changes

- Updated dependencies [c6d995a]
- Updated dependencies [98eb47b]
- Updated dependencies [c21fadf]
  - @ai-sdk/openai@3.0.138

## 3.0.148

### Patch Changes

- Updated dependencies [afde897]
  - @ai-sdk/openai@3.0.137

## 3.0.147

### Patch Changes

- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - @ai-sdk/deepseek@2.0.79
  - @ai-sdk/openai@3.0.136
  - @ai-sdk/provider-utils@4.0.64

## 3.0.146

### Patch Changes

- Updated dependencies [28252da]
  - @ai-sdk/provider-utils@4.0.63
  - @ai-sdk/deepseek@2.0.78
  - @ai-sdk/openai@3.0.135

## 3.0.145

### Patch Changes

- Updated dependencies [84a2231]
- Updated dependencies [84a2231]
  - @ai-sdk/openai@3.0.134

## 3.0.144

### Patch Changes

- bf75974: fix(azure): treat all Azure Speech 502s as retryable again. MAI-Voice-2.1 now rejects unknown voices and unsupported styles with a 400, so the Envoy protocol-error 502 special case is removed.
- Updated dependencies [90fad7b]
- Updated dependencies [529492f]
  - @ai-sdk/openai@3.0.133

## 3.0.143

### Patch Changes

- 766eebd: add azure.tools.toolSearch and support azure provider options on responses function tools
- Updated dependencies [766eebd]
  - @ai-sdk/openai@3.0.132

## 3.0.142

### Patch Changes

- a7e1746: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [1183cc4]
- Updated dependencies [69664c4]
- Updated dependencies [6afa8a8]
- Updated dependencies [aad3b66]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62
  - @ai-sdk/deepseek@2.0.77
  - @ai-sdk/openai@3.0.131

## 3.0.141

### Patch Changes

- Updated dependencies [5aa3086]
  - @ai-sdk/provider-utils@4.0.61
  - @ai-sdk/deepseek@2.0.76
  - @ai-sdk/openai@3.0.130

## 3.0.140

### Patch Changes

- Updated dependencies [739e9f6]
  - @ai-sdk/provider@3.0.19
  - @ai-sdk/openai@3.0.129
  - @ai-sdk/deepseek@2.0.75
  - @ai-sdk/provider-utils@4.0.60

## 3.0.139

### Patch Changes

- Updated dependencies [d5e7d82]
  - @ai-sdk/provider-utils@4.0.59
  - @ai-sdk/deepseek@2.0.74
  - @ai-sdk/openai@3.0.128

## 3.0.138

### Patch Changes

- Updated dependencies [604b4d3]
- Updated dependencies [347b939]
  - @ai-sdk/provider-utils@4.0.58
  - @ai-sdk/openai@3.0.127
  - @ai-sdk/deepseek@2.0.73

## 3.0.137

### Patch Changes

- Updated dependencies [fd1b82b]
- Updated dependencies [e8ce454]
  - @ai-sdk/deepseek@2.0.72
  - @ai-sdk/openai@3.0.126

## 3.0.136

### Patch Changes

- Updated dependencies [ce4202b]
- Updated dependencies [fde0b6c]
  - @ai-sdk/openai@3.0.125

## 3.0.135

### Patch Changes

- ba91e05: feat(azure): support MAI-Image models through the MAI image API

## 3.0.134

### Patch Changes

- 6373ac7: fix(azure): report the Azure Speech voice-reset 502 as a non-retryable 400. An unknown voice or unsupported style on MAI-Voice-2.1 makes Azure Speech reset the connection with an Envoy `protocol error` 502; since this is a client input error, the resulting `APICallError` now carries `statusCode: 400` so HTTP clients and gateways do not retry it as a server error.

## 3.0.133

### Patch Changes

- fd352cd: feat(azure): support MAI-Voice-2.1 and MAI-Voice-2.1-Flash speech generation. Unknown MAI voices or styles now fail with a descriptive, non-retryable error.
- Updated dependencies [d131a3b]
  - @ai-sdk/openai@3.0.124

## 3.0.132

### Patch Changes

- Updated dependencies [f56545c]
  - @ai-sdk/openai@3.0.123

## 3.0.131

### Patch Changes

- b98e43b: Route `mai-transcribe-1.5` to the Azure Speech API by default, like `mai-transcribe-2`. MAI-Transcribe-1.5 requests no longer send the `segment` timestamps default, which the model rejects.
- 2443982: Add MAI-Voice-2-Flash and MAI-Voice-2 speech generation through `azure.speech()` using Azure Speech text to speech (SSML), with voice, output format, speed, and `style`/`styleDegree` provider options. `language` picks a default voice when no voice is set. Select the API with `providerOptions.azure.api` to override model-based routing, and add `azure.speechModel()` as an alias of `azure.speech()`.
- e66dcd5: Reject an Azure `resourceName` that is not a single DNS label, so a malformed value cannot rewrite the request host.

## 3.0.130

### Patch Changes

- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - @ai-sdk/provider-utils@4.0.57
  - @ai-sdk/deepseek@2.0.71
  - @ai-sdk/openai@3.0.122

## 3.0.129

### Patch Changes

- Updated dependencies [4972874]
- Updated dependencies [f6a20b4]
  - @ai-sdk/openai@3.0.121
  - @ai-sdk/deepseek@2.0.70

## 3.0.128

### Patch Changes

- 8fff951: Add MAI-Transcribe-2 file transcription through `azure.transcription()` using the Azure Speech API, with diarization, word/segment timestamps, transcript styles, locale forcing, and phrase lists. Select the API with `providerOptions.azure.api` to override model-based routing, add a `speechBaseURL` setting for the Speech endpoint, and add `azure.transcriptionModel()` as an alias of `azure.transcription()`.
- Updated dependencies [29dc427]
  - @ai-sdk/provider-utils@4.0.56
  - @ai-sdk/openai@3.0.120
  - @ai-sdk/deepseek@2.0.69

## 3.0.127

### Patch Changes

- Updated dependencies [3983fea]
  - @ai-sdk/provider@3.0.18
  - @ai-sdk/provider-utils@4.0.55
  - @ai-sdk/deepseek@2.0.68
  - @ai-sdk/openai@3.0.119

## 3.0.126

### Patch Changes

- 0fb3a22: Export `OpenAIResponsesSystemMessageOptions` for typed message-level reasoning effort updates in Azure Responses models.
- Updated dependencies [0fb3a22]
  - @ai-sdk/openai@3.0.118

## 3.0.125

### Patch Changes

- Updated dependencies [a3e970b]
- Updated dependencies [069a945]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
- Updated dependencies [57256a0]
  - @ai-sdk/openai@3.0.117
  - @ai-sdk/provider-utils@4.0.54
  - @ai-sdk/deepseek@2.0.67

## 3.0.124

### Patch Changes

- Updated dependencies [ad8de8d]
- Updated dependencies [da2e17b]
- Updated dependencies [0b9d00b]
  - @ai-sdk/openai@3.0.116
  - @ai-sdk/provider@3.0.17
  - @ai-sdk/deepseek@2.0.66
  - @ai-sdk/provider-utils@4.0.53

## 3.0.123

### Patch Changes

- Updated dependencies [82e18b0]
  - @ai-sdk/provider-utils@4.0.52
  - @ai-sdk/deepseek@2.0.65
  - @ai-sdk/openai@3.0.115

## 3.0.122

### Patch Changes

- Updated dependencies [e53d917]
  - @ai-sdk/openai@3.0.114

## 3.0.121

### Patch Changes

- Updated dependencies [90757ce]
  - @ai-sdk/openai@3.0.113

## 3.0.120

### Patch Changes

- Updated dependencies [1b70db6]
- Updated dependencies [4bd2599]
  - @ai-sdk/deepseek@2.0.64

## 3.0.119

### Patch Changes

- Updated dependencies [1336501]
- Updated dependencies [1a4dbb1]
  - @ai-sdk/openai@3.0.112
  - @ai-sdk/provider@3.0.16
  - @ai-sdk/deepseek@2.0.63
  - @ai-sdk/provider-utils@4.0.51

## 3.0.118

### Patch Changes

- 1f75808: Include explicit message item types in Azure AI Foundry Responses requests.
- Updated dependencies [1f75808]
- Updated dependencies [65150c2]
  - @ai-sdk/openai@3.0.111

## 3.0.117

### Patch Changes

- Updated dependencies [447ba18]
- Updated dependencies [46c6820]
  - @ai-sdk/openai@3.0.110

## 3.0.116

### Patch Changes

- Updated dependencies [7f3b8f0]
  - @ai-sdk/openai@3.0.109

## 3.0.115

### Patch Changes

- Updated dependencies [019eec8]
  - @ai-sdk/openai@3.0.108

## 3.0.114

### Patch Changes

- Updated dependencies [8844beb]
- Updated dependencies [cf1ba03]
  - @ai-sdk/openai@3.0.107

## 3.0.113

### Patch Changes

- 9ec31aa: Construct OpenAI v1 URLs for Azure AI Foundry (`*.services.ai.azure.com`) and Cognitive Services (`*.cognitiveservices.azure.com`) hostnames while preserving complete v1 and Foundry project base URLs.
- Updated dependencies [85ba0b0]
  - @ai-sdk/openai@3.0.106

## 3.0.112

### Patch Changes

- Updated dependencies [cc23556]
  - @ai-sdk/provider-utils@4.0.50
  - @ai-sdk/deepseek@2.0.62
  - @ai-sdk/openai@3.0.105

## 3.0.111

### Patch Changes

- Updated dependencies [32e32c4]
  - @ai-sdk/deepseek@2.0.61

## 3.0.110

### Patch Changes

- Updated dependencies [426c9b3]
- Updated dependencies [34d045d]
  - @ai-sdk/openai@3.0.104

## 3.0.109

### Patch Changes

- 9a521b9: Split OpenAI and Azure OpenAI embedding requests by a conservative UTF-8 byte budget derived from their aggregate token limit, in addition to input count limits.
- Updated dependencies [9a521b9]
  - @ai-sdk/openai@3.0.103
  - @ai-sdk/provider-utils@4.0.49
  - @ai-sdk/deepseek@2.0.60

## 3.0.108

### Patch Changes

- Updated dependencies [087d7e2]
  - @ai-sdk/openai@3.0.102

## 3.0.107

### Patch Changes

- df5a697: Warn and omit deprecated or ineffective DeepSeek sampling options while
  preserving penalty sampling for Azure-hosted DeepSeek models.
- Updated dependencies [5642849]
- Updated dependencies [df5a697]
- Updated dependencies [ae1a6de]
- Updated dependencies [00bfad5]
- Updated dependencies [52095cb]
- Updated dependencies [7d45c74]
- Updated dependencies [5beec8d]
- Updated dependencies [f682d94]
- Updated dependencies [793a38d]
- Updated dependencies [313a441]
- Updated dependencies [ce3fccc]
- Updated dependencies [c35e7e1]
- Updated dependencies [344484d]
  - @ai-sdk/provider-utils@4.0.48
  - @ai-sdk/deepseek@2.0.59
  - @ai-sdk/openai@3.0.101

## 3.0.106

### Patch Changes

- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47
  - @ai-sdk/deepseek@2.0.58
  - @ai-sdk/openai@3.0.100

## 3.0.105

### Patch Changes

- Updated dependencies [504da15]
  - @ai-sdk/deepseek@2.0.57

## 3.0.104

### Patch Changes

- Updated dependencies [f40afcf]
  - @ai-sdk/openai@3.0.99

## 3.0.103

### Patch Changes

- Updated dependencies [91880b9]
  - @ai-sdk/openai@3.0.98

## 3.0.102

### Patch Changes

- Updated dependencies [31205a4]
  - @ai-sdk/provider-utils@4.0.46
  - @ai-sdk/deepseek@2.0.56
  - @ai-sdk/openai@3.0.97

## 3.0.101

### Patch Changes

- Updated dependencies [64facff]
  - @ai-sdk/openai@3.0.96

## 3.0.100

### Patch Changes

- Updated dependencies [bdb46fe]
  - @ai-sdk/openai@3.0.95

## 3.0.99

### Patch Changes

- Updated dependencies [d3247d7]
- Updated dependencies [b2a4d5a]
  - @ai-sdk/openai@3.0.94
  - @ai-sdk/provider-utils@4.0.45
  - @ai-sdk/deepseek@2.0.55

## 3.0.98

### Patch Changes

- Updated dependencies [f471a1c]
- Updated dependencies [2171d15]
  - @ai-sdk/openai@3.0.93
  - @ai-sdk/provider@3.0.15
  - @ai-sdk/deepseek@2.0.54
  - @ai-sdk/provider-utils@4.0.44

## 3.0.97

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43
  - @ai-sdk/deepseek@2.0.53
  - @ai-sdk/openai@3.0.92

## 3.0.96

### Patch Changes

- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42
  - @ai-sdk/deepseek@2.0.52
  - @ai-sdk/openai@3.0.91

## 3.0.95

### Patch Changes

- Updated dependencies [9ecdefe]
  - @ai-sdk/provider-utils@4.0.41
  - @ai-sdk/deepseek@2.0.51
  - @ai-sdk/openai@3.0.90

## 3.0.94

### Patch Changes

- 23632b1: Add blocked domain filters to the OpenAI and Azure Responses API web search tools.
- Updated dependencies [23632b1]
  - @ai-sdk/openai@3.0.89

## 3.0.93

### Patch Changes

- Updated dependencies [8100830]
  - @ai-sdk/openai@3.0.88

## 3.0.92

### Patch Changes

- Updated dependencies [2f11af1]
  - @ai-sdk/openai@3.0.87

## 3.0.91

### Patch Changes

- Updated dependencies [19093fd]
  - @ai-sdk/provider-utils@4.0.40
  - @ai-sdk/deepseek@2.0.50
  - @ai-sdk/openai@3.0.86

## 3.0.90

### Patch Changes

- 55be323: fix: Azure DeepSeek structured output returns JSON in reasoning with empty text
- Updated dependencies [55be323]
  - @ai-sdk/deepseek@2.0.49

## 3.0.89

### Patch Changes

- Updated dependencies [06fb54c]
  - @ai-sdk/provider-utils@4.0.39
  - @ai-sdk/deepseek@2.0.48
  - @ai-sdk/openai@3.0.85

## 3.0.88

### Patch Changes

- Updated dependencies [356918c]
  - @ai-sdk/openai@3.0.84

## 3.0.87

### Patch Changes

- Updated dependencies [34b5acc]
- Updated dependencies [e1af05f]
  - @ai-sdk/openai@3.0.83
  - @ai-sdk/provider@3.0.14
  - @ai-sdk/deepseek@2.0.47
  - @ai-sdk/provider-utils@4.0.38

## 3.0.86

### Patch Changes

- Updated dependencies [bef93ae]
- Updated dependencies [d559de9]
- Updated dependencies [327642b]
- Updated dependencies [ae00aeb]
  - @ai-sdk/openai@3.0.82
  - @ai-sdk/deepseek@2.0.46
  - @ai-sdk/provider-utils@4.0.37

## 3.0.85

### Patch Changes

- Updated dependencies [0952964]
  - @ai-sdk/provider-utils@4.0.36
  - @ai-sdk/deepseek@2.0.45
  - @ai-sdk/openai@3.0.81

## 3.0.84

### Patch Changes

- 58c5e3f: fix(azure): use custom base urls if provided

## 3.0.83

### Patch Changes

- Updated dependencies [ea1e95b]
  - @ai-sdk/provider-utils@4.0.35
  - @ai-sdk/deepseek@2.0.44
  - @ai-sdk/openai@3.0.80

## 3.0.82

### Patch Changes

- Updated dependencies [fa850e6]
  - @ai-sdk/provider@3.0.13
  - @ai-sdk/deepseek@2.0.43
  - @ai-sdk/openai@3.0.79
  - @ai-sdk/provider-utils@4.0.34

## 3.0.81

### Patch Changes

- Updated dependencies [64a701d]
  - @ai-sdk/openai@3.0.78

## 3.0.80

### Patch Changes

- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33
  - @ai-sdk/deepseek@2.0.42
  - @ai-sdk/openai@3.0.77

## 3.0.79

### Patch Changes

- Updated dependencies [2ee1700]
- Updated dependencies [f19334d]
  - @ai-sdk/openai@3.0.76
  - @ai-sdk/provider@3.0.12
  - @ai-sdk/deepseek@2.0.41
  - @ai-sdk/provider-utils@4.0.32

## 3.0.78

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - @ai-sdk/deepseek@2.0.40
  - @ai-sdk/openai@3.0.75
  - @ai-sdk/provider-utils@4.0.31
  - @ai-sdk/provider@3.0.11

## 3.0.77

### Patch Changes

- Updated dependencies [466544d]
  - @ai-sdk/openai@3.0.74

## 3.0.76

### Patch Changes

- Updated dependencies [1274c07]
  - @ai-sdk/openai@3.0.73

## 3.0.75

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30
  - @ai-sdk/deepseek@2.0.39
  - @ai-sdk/openai@3.0.72

## 3.0.74

### Patch Changes

- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
  - @ai-sdk/provider-utils@4.0.29
  - @ai-sdk/deepseek@2.0.38
  - @ai-sdk/openai@3.0.71

## 3.0.73

### Patch Changes

- Updated dependencies [942f2f8]
  - @ai-sdk/provider-utils@4.0.28
  - @ai-sdk/deepseek@2.0.37
  - @ai-sdk/openai@3.0.70

## 3.0.72

### Patch Changes

- 79f0ae6: feat(azure): add deepseek model support to azure
- Updated dependencies [79f0ae6]
  - @ai-sdk/deepseek@2.0.36

## 3.0.71

### Patch Changes

- Updated dependencies [9a55f6d]
  - @ai-sdk/openai@3.0.69

## 3.0.70

### Patch Changes

- Updated dependencies [c65c952]
  - @ai-sdk/openai@3.0.68

## 3.0.69

### Patch Changes

- cbc161a: Add Microsoft Entra ID token provider authentication for Azure OpenAI.

## 3.0.68

### Patch Changes

- c679fec: feat(provider/azure):web search tool in the Azure OpenAI Responses API.
- Updated dependencies [c679fec]
  - @ai-sdk/openai@3.0.67

## 3.0.67

### Patch Changes

- Updated dependencies [c82ab42]
  - @ai-sdk/openai@3.0.66

## 3.0.66

### Patch Changes

- Updated dependencies [eb52378]
  - @ai-sdk/openai@3.0.65

## 3.0.65

### Patch Changes

- Updated dependencies [b7ed8bd]
  - @ai-sdk/openai@3.0.64

## 3.0.64

### Patch Changes

- Updated dependencies [f591416]
  - @ai-sdk/provider-utils@4.0.27
  - @ai-sdk/openai@3.0.63

## 3.0.63

### Patch Changes

- Updated dependencies [65edcca]
  - @ai-sdk/openai@3.0.62

## 3.0.62

### Patch Changes

- Updated dependencies [b93f9b4]
  - @ai-sdk/openai@3.0.61

## 3.0.61

### Patch Changes

- Updated dependencies [6dcd8e6]
  - @ai-sdk/openai@3.0.60

## 3.0.60

### Patch Changes

- Updated dependencies [38966ab]
  - @ai-sdk/openai@3.0.59

## 3.0.59

### Patch Changes

- Updated dependencies [2370948]
  - @ai-sdk/openai@3.0.58

## 3.0.58

### Patch Changes

- Updated dependencies [d33e7cc]
  - @ai-sdk/openai@3.0.57

## 3.0.57

### Patch Changes

- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26
  - @ai-sdk/openai@3.0.56

## 3.0.56

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [a727da4]
  - @ai-sdk/provider-utils@4.0.25
  - @ai-sdk/provider@3.0.10
  - @ai-sdk/openai@3.0.55

## 3.0.55

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- Updated dependencies [a7f3c72]
- Updated dependencies [408a2ad]
- Updated dependencies [c71ad14]
  - @ai-sdk/openai@3.0.54
  - @ai-sdk/provider@3.0.9
  - @ai-sdk/provider-utils@4.0.24

## 3.0.54

### Patch Changes

- Updated dependencies [953385d]
  - @ai-sdk/openai@3.0.53

## 3.0.53

### Patch Changes

- d42076d: Add AI Gateway hint to provider READMEs
- Updated dependencies [d42076d]
  - @ai-sdk/openai@3.0.52

## 3.0.52

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23
  - @ai-sdk/openai@3.0.51

## 3.0.51

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22
  - @ai-sdk/openai@3.0.50

## 3.0.50

### Patch Changes

- Updated dependencies [bc01093]
  - @ai-sdk/openai@3.0.49

## 3.0.49

### Patch Changes

- Updated dependencies [9c548de]
- Updated dependencies [bcb04df]
  - @ai-sdk/openai@3.0.48

## 3.0.48

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
  - @ai-sdk/provider-utils@4.0.21
  - @ai-sdk/openai@3.0.47

## 3.0.47

### Patch Changes

- Updated dependencies [75fc0e7]
  - @ai-sdk/openai@3.0.46

## 3.0.46

### Patch Changes

- Updated dependencies [023088c]
  - @ai-sdk/openai@3.0.45

## 3.0.45

### Patch Changes

- Updated dependencies [f4a734a]
  - @ai-sdk/openai@3.0.44

## 3.0.44

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20
  - @ai-sdk/openai@3.0.43

## 3.0.43

### Patch Changes

- Updated dependencies [2589004]
  - @ai-sdk/openai@3.0.42

## 3.0.42

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19
  - @ai-sdk/openai@3.0.41

## 3.0.41

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18
  - @ai-sdk/openai@3.0.40

## 3.0.40

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17
  - @ai-sdk/openai@3.0.39

## 3.0.39

### Patch Changes

- Updated dependencies [64a8fae]
  - @ai-sdk/openai@3.0.38

## 3.0.38

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/openai@3.0.37
  - @ai-sdk/provider-utils@4.0.16

## 3.0.37

### Patch Changes

- Updated dependencies [53bdfa5]
  - @ai-sdk/openai@3.0.36

## 3.0.36

### Patch Changes

- Updated dependencies [5e18272]
  - @ai-sdk/openai@3.0.35

## 3.0.35

### Patch Changes

- Updated dependencies [66a374c]
  - @ai-sdk/openai@3.0.34

## 3.0.34

### Patch Changes

- Updated dependencies [624e651]
  - @ai-sdk/openai@3.0.33

## 3.0.33

### Patch Changes

- Updated dependencies [0c9395b]
  - @ai-sdk/openai@3.0.32

## 3.0.32

### Patch Changes

- Updated dependencies [d5f7312]
  - @ai-sdk/openai@3.0.31

## 3.0.31

### Patch Changes

- Updated dependencies [ff12133]
  - @ai-sdk/openai@3.0.30

## 3.0.30

### Patch Changes

- Updated dependencies [e2ee705]
  - @ai-sdk/openai@3.0.29

## 3.0.29

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15
  - @ai-sdk/openai@3.0.28

## 3.0.28

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported
- Updated dependencies [99fbed8]
  - @ai-sdk/openai@3.0.27

## 3.0.27

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/openai@3.0.26
  - @ai-sdk/provider-utils@4.0.14

## 3.0.26

### Patch Changes

- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/openai@3.0.25
  - @ai-sdk/provider-utils@4.0.13

## 3.0.25

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12
  - @ai-sdk/openai@3.0.24

## 3.0.24

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6
  - @ai-sdk/openai@3.0.23

## 3.0.23

### Patch Changes

- 1524271: chore: add skill information to README files
- Updated dependencies [1524271]
  - @ai-sdk/openai@3.0.22

## 3.0.22

### Patch Changes

- 3988c08: docs: fix incorrect and outdated provider docs

## 3.0.21

### Patch Changes

- Updated dependencies [2c70b90]
  - @ai-sdk/openai@3.0.21

## 3.0.20

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10
  - @ai-sdk/openai@3.0.20

## 3.0.19

### Patch Changes

- 04c89b1: Provide Responses API providerMetadata types at the message / reasoning level.

  - Export the following types for use in client code:
    - `OpenaiResponsesProviderMetadata`
    - `OpenaiResponsesReasoningProviderMetadata`
    - `AzureResponsesProviderMetadata`
    - `AzureResponsesReasoningProviderMetadata`

- Updated dependencies [04c89b1]
  - @ai-sdk/openai@3.0.19

## 3.0.18

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/openai@3.0.18
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 3.0.17

### Patch Changes

- Updated dependencies [4218f86]
  - @ai-sdk/openai@3.0.17

## 3.0.16

### Patch Changes

- 2b8369d: chore: add docs to package dist
- Updated dependencies [2b8369d]
  - @ai-sdk/openai@3.0.16

## 3.0.15

### Patch Changes

- 8dc54db: chore: add src folders to package bundle
- Updated dependencies [8dc54db]
  - @ai-sdk/openai@3.0.15

## 3.0.14

### Patch Changes

- Updated dependencies [d21d016]
  - @ai-sdk/openai@3.0.14

## 3.0.13

### Patch Changes

- Updated dependencies [000fa96]
  - @ai-sdk/openai@3.0.13

## 3.0.12

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/openai@3.0.12
  - @ai-sdk/provider-utils@4.0.8

## 3.0.11

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7
  - @ai-sdk/openai@3.0.11

## 3.0.10

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3
  - @ai-sdk/openai@3.0.10

## 3.0.9

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5
  - @ai-sdk/openai@3.0.9

## 3.0.8

### Patch Changes

- 330bd92: Fix Responses `code_interpreter` annotations and add typed providerMetadata

  - Align Responses API `code_interpreter` annotation types with the official spec.
  - Add tests to ensure the overlapping parts of the Zod schemas used by `doGenerate` and `doStream` stay in sync.
  - Export the following types for use in client code:
    - `OpenaiResponsesTextProviderMetadata`
    - `OpenaiResponsesSourceDocumentProviderMetadata`
    - `AzureResponsesTextProviderMetadata`
    - `AzureResponsesSourceDocumentProviderMetadata`

- Updated dependencies [330bd92]
  - @ai-sdk/openai@3.0.8

## 3.0.7

### Patch Changes

- Updated dependencies [89202fb]
  - @ai-sdk/openai@3.0.7

## 3.0.6

### Patch Changes

- Updated dependencies [dc87517]
  - @ai-sdk/openai@3.0.6

## 3.0.5

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/openai@3.0.5
  - @ai-sdk/provider-utils@4.0.4

## 3.0.4

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3
  - @ai-sdk/openai@3.0.4

## 3.0.3

### Patch Changes

- Updated dependencies [55cd1a4]
  - @ai-sdk/openai@3.0.3

## 3.0.2

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/openai@3.0.2
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 3.0.1

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1
  - @ai-sdk/openai@3.0.1

## 3.0.0

### Major Changes

- dee8b05: ai SDK 6 beta

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- 68cedbf: Update default Azure Provider to use Responses API
- 046aa3b: feat(provider): speech model v3 spec
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- d64ece9: enables image_generation capabilities in the Azure provider through the Responses API.
- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- 77f2b20: enables code_interpreter and file_search capabilities in the Azure provider through the Responses API
- 0c4822d: feat: `EmbeddingModelV3`
- e8109d3: feat: tool execution approval
- ed329cb: feat: `Provider-V3`
- 3bd2689: feat: extended token usage
- 1cad0ab: feat: add provider version to user-agent header
- 423ba08: Set the annotations from the Responses API to doStream
- 8dac895: feat: `LanguageModelV3`
- f1eed1c: Support idempotent doGenerate/doStream with pre-supplied result chunks in Responses API tests.
- 9061dc0: feat: image editing
- 3771a27: The default api-version for Microsoft Azure OpenAI has been changed from preview to v1
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- 4616b86: chore: update zod peer depenedency version
- 64aa48f: Azure OpenAI enabled web-search-preview
- 21e20c0: feat(provider): transcription model v3 spec
- 522f6b8: feat: `ImageModelV3`
- cbf52cd: feat: expose raw finish reason
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- d86b52f: distinguish between OpenAI and Azure in Responses API providerMetadata
- Updated dependencies
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/openai@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 3.0.0-beta.114

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/openai@3.0.0-beta.112
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 3.0.0-beta.113

### Patch Changes

- Updated dependencies [304222e]
  - @ai-sdk/openai@3.0.0-beta.111

## 3.0.0-beta.112

### Patch Changes

- Updated dependencies [2625a04]
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/openai@3.0.0-beta.110
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 3.0.0-beta.111

### Patch Changes

- cbf52cd: feat: expose raw finish reason
- Updated dependencies [cbf52cd]
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/openai@3.0.0-beta.109
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 3.0.0-beta.110

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/openai@3.0.0-beta.108
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 3.0.0-beta.109

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55
  - @ai-sdk/openai@3.0.0-beta.107

## 3.0.0-beta.108

### Patch Changes

- 9061dc0: feat: image editing
- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28
  - @ai-sdk/openai@3.0.0-beta.106

## 3.0.0-beta.107

### Patch Changes

- Updated dependencies [88574c1]
  - @ai-sdk/openai@3.0.0-beta.105

## 3.0.0-beta.106

### Patch Changes

- Updated dependencies [61c52dc]
  - @ai-sdk/openai@3.0.0-beta.104

## 3.0.0-beta.105

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- Updated dependencies [366f50b]
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/openai@3.0.0-beta.103
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 3.0.0-beta.104

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52
  - @ai-sdk/openai@3.0.0-beta.102

## 3.0.0-beta.103

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@3.0.0-beta.101

## 3.0.0-beta.102

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51
  - @ai-sdk/openai@3.0.0-beta.100

## 3.0.0-beta.101

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50
  - @ai-sdk/openai@3.0.0-beta.99

## 3.0.0-beta.100

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49
  - @ai-sdk/openai@3.0.0-beta.98

## 3.0.0-beta.99

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48
  - @ai-sdk/openai@3.0.0-beta.97

## 3.0.0-beta.98

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@3.0.0-beta.96

## 3.0.0-beta.97

### Patch Changes

- Updated dependencies [40dc7fa]
  - @ai-sdk/openai@3.0.0-beta.95

## 3.0.0-beta.96

### Patch Changes

- Updated dependencies [f18ef7f]
  - @ai-sdk/openai@3.0.0-beta.94

## 3.0.0-beta.95

### Patch Changes

- Updated dependencies [d2039d7]
  - @ai-sdk/openai@3.0.0-beta.93

## 3.0.0-beta.94

### Patch Changes

- Updated dependencies [5bf101a]
  - @ai-sdk/openai@3.0.0-beta.92

## 3.0.0-beta.93

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47
  - @ai-sdk/openai@3.0.0-beta.91

## 3.0.0-beta.92

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46
  - @ai-sdk/openai@3.0.0-beta.90

## 3.0.0-beta.91

### Patch Changes

- 3bd2689: feat: extended token usage
- Updated dependencies [3bd2689]
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/openai@3.0.0-beta.89
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 3.0.0-beta.90

### Patch Changes

- Updated dependencies [92c6241]
  - @ai-sdk/openai@3.0.0-beta.88

## 3.0.0-beta.89

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/openai@3.0.0-beta.87
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 3.0.0-beta.88

### Patch Changes

- Updated dependencies [0153bfa]
  - @ai-sdk/openai@3.0.0-beta.86

## 3.0.0-beta.87

### Patch Changes

- Updated dependencies [78f813e]
  - @ai-sdk/openai@3.0.0-beta.85

## 3.0.0-beta.86

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/provider@3.0.0-beta.24
  - @ai-sdk/openai@3.0.0-beta.84

## 3.0.0-beta.85

### Patch Changes

- Updated dependencies [ef739fa]
  - @ai-sdk/openai@3.0.0-beta.83

## 3.0.0-beta.84

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42
  - @ai-sdk/openai@3.0.0-beta.82

## 3.0.0-beta.83

### Patch Changes

- Updated dependencies [cad6445]
  - @ai-sdk/openai@3.0.0-beta.81

## 3.0.0-beta.82

### Patch Changes

- Updated dependencies [b60d2e2]
  - @ai-sdk/openai@3.0.0-beta.80

## 3.0.0-beta.81

### Patch Changes

- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.23
  - @ai-sdk/openai@3.0.0-beta.79

## 3.0.0-beta.80

### Patch Changes

- Updated dependencies [2c0a758]
  - @ai-sdk/openai@3.0.0-beta.78

## 3.0.0-beta.79

### Patch Changes

- Updated dependencies [d270a5d]
  - @ai-sdk/openai@3.0.0-beta.77

## 3.0.0-beta.78

### Patch Changes

- Updated dependencies [88edc28]
  - @ai-sdk/openai@3.0.0-beta.76

## 3.0.0-beta.77

### Patch Changes

- Updated dependencies [73d9883]
  - @ai-sdk/openai@3.0.0-beta.75

## 3.0.0-beta.76

### Patch Changes

- Updated dependencies [88fc415]
  - @ai-sdk/openai@3.0.0-beta.74

## 3.0.0-beta.75

### Patch Changes

- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/provider@3.0.0-beta.22
  - @ai-sdk/openai@3.0.0-beta.73

## 3.0.0-beta.74

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/provider@3.0.0-beta.21
  - @ai-sdk/openai@3.0.0-beta.72

## 3.0.0-beta.73

### Patch Changes

- Updated dependencies [03849b0]
  - @ai-sdk/provider-utils@4.0.0-beta.38
  - @ai-sdk/openai@3.0.0-beta.71

## 3.0.0-beta.72

### Patch Changes

- Updated dependencies [457318b]
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/openai@3.0.0-beta.70
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 3.0.0-beta.71

### Patch Changes

- Updated dependencies [1d0de66]
  - @ai-sdk/openai@3.0.0-beta.69

## 3.0.0-beta.70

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
  - @ai-sdk/openai@3.0.0-beta.68
  - @ai-sdk/provider-utils@4.0.0-beta.36

## 3.0.0-beta.69

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/openai@3.0.0-beta.67
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 3.0.0-beta.68

### Patch Changes

- d86b52f: distinguish between OpenAI and Azure in Responses API providerMetadata
- Updated dependencies [d86b52f]
  - @ai-sdk/openai@3.0.0-beta.66

## 3.0.0-beta.67

### Patch Changes

- Updated dependencies [38a4035]
  - @ai-sdk/openai@3.0.0-beta.65

## 3.0.0-beta.66

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/openai@3.0.0-beta.64
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 3.0.0-beta.65

### Patch Changes

- 423ba08: Set the annotations from the Responses API to doStream
- Updated dependencies [423ba08]
  - @ai-sdk/openai@3.0.0-beta.63

## 3.0.0-beta.64

### Patch Changes

- 64aa48f: Azure OpenAI enabled web-search-preview
- Updated dependencies [64aa48f]
  - @ai-sdk/openai@3.0.0-beta.62

## 3.0.0-beta.63

### Patch Changes

- Updated dependencies [23f132b]
  - @ai-sdk/openai@3.0.0-beta.61

## 3.0.0-beta.62

### Patch Changes

- Updated dependencies [0877683]
  - @ai-sdk/openai@3.0.0-beta.60

## 3.0.0-beta.61

### Patch Changes

- Updated dependencies [d0f1baf]
  - @ai-sdk/openai@3.0.0-beta.59

## 3.0.0-beta.60

### Patch Changes

- Updated dependencies [79b4e46]
  - @ai-sdk/openai@3.0.0-beta.58

## 3.0.0-beta.59

### Patch Changes

- Updated dependencies [b681d7d]
  - @ai-sdk/provider@3.0.0-beta.16
  - @ai-sdk/openai@3.0.0-beta.57
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 3.0.0-beta.58

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32
  - @ai-sdk/openai@3.0.0-beta.56

## 3.0.0-beta.57

### Patch Changes

- 68cedbf: Update default Azure Provider to use Responses API

## 3.0.0-beta.56

### Patch Changes

- Updated dependencies [831b6cc]
  - @ai-sdk/openai@3.0.0-beta.55

## 3.0.0-beta.55

### Patch Changes

- Updated dependencies [40d5419]
  - @ai-sdk/openai@3.0.0-beta.54

## 3.0.0-beta.54

### Patch Changes

- Updated dependencies [dae2185]
  - @ai-sdk/openai@3.0.0-beta.53

## 3.0.0-beta.53

### Patch Changes

- Updated dependencies [348fd10]
  - @ai-sdk/openai@3.0.0-beta.52

## 3.0.0-beta.52

### Patch Changes

- Updated dependencies [b82987c]
  - @ai-sdk/openai@3.0.0-beta.51

## 3.0.0-beta.51

### Patch Changes

- Updated dependencies [bb36798]
  - @ai-sdk/provider@3.0.0-beta.15
  - @ai-sdk/openai@3.0.0-beta.50
  - @ai-sdk/provider-utils@4.0.0-beta.31

## 3.0.0-beta.50

### Patch Changes

- Updated dependencies [0273b74]
  - @ai-sdk/openai@3.0.0-beta.49

## 3.0.0-beta.49

### Patch Changes

- Updated dependencies [60f4775]
  - @ai-sdk/openai@3.0.0-beta.48

## 3.0.0-beta.48

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30
  - @ai-sdk/openai@3.0.0-beta.47

## 3.0.0-beta.47

### Patch Changes

- Updated dependencies [af3780b]
  - @ai-sdk/provider@3.0.0-beta.14
  - @ai-sdk/openai@3.0.0-beta.46
  - @ai-sdk/provider-utils@4.0.0-beta.29

## 3.0.0-beta.46

### Patch Changes

- f1eed1c: Support idempotent doGenerate/doStream with pre-supplied result chunks in Responses API tests.

## 3.0.0-beta.45

### Patch Changes

- Updated dependencies [fd47df5]
  - @ai-sdk/openai@3.0.0-beta.45

## 3.0.0-beta.44

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28
  - @ai-sdk/openai@3.0.0-beta.44

## 3.0.0-beta.43

### Patch Changes

- Updated dependencies [37c58a0]
  - @ai-sdk/provider@3.0.0-beta.13
  - @ai-sdk/openai@3.0.0-beta.43
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 3.0.0-beta.42

### Patch Changes

- Updated dependencies [d1bdadb]
  - @ai-sdk/provider@3.0.0-beta.12
  - @ai-sdk/openai@3.0.0-beta.42
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 3.0.0-beta.41

### Patch Changes

- Updated dependencies [4c44a5b]
  - @ai-sdk/provider@3.0.0-beta.11
  - @ai-sdk/openai@3.0.0-beta.41
  - @ai-sdk/provider-utils@4.0.0-beta.25

## 3.0.0-beta.40

### Patch Changes

- Updated dependencies [1b982e6]
  - @ai-sdk/openai@3.0.0-beta.40

## 3.0.0-beta.39

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- Updated dependencies [0c3b58b]
  - @ai-sdk/provider@3.0.0-beta.10
  - @ai-sdk/openai@3.0.0-beta.39
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 3.0.0-beta.38

### Patch Changes

- Updated dependencies [a755db5]
  - @ai-sdk/provider@3.0.0-beta.9
  - @ai-sdk/openai@3.0.0-beta.38
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 3.0.0-beta.37

### Patch Changes

- Updated dependencies [e85fa2f]
  - @ai-sdk/openai@3.0.0-beta.37

## 3.0.0-beta.36

### Patch Changes

- Updated dependencies [58920e0]
  - @ai-sdk/provider-utils@4.0.0-beta.22
  - @ai-sdk/openai@3.0.0-beta.36

## 3.0.0-beta.35

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21
  - @ai-sdk/openai@3.0.0-beta.35

## 3.0.0-beta.34

### Patch Changes

- Updated dependencies [fca786b]
  - @ai-sdk/provider-utils@4.0.0-beta.20
  - @ai-sdk/openai@3.0.0-beta.34

## 3.0.0-beta.33

### Patch Changes

- Updated dependencies [7756857]
  - @ai-sdk/openai@3.0.0-beta.33

## 3.0.0-beta.32

### Patch Changes

- Updated dependencies [3794514]
  - @ai-sdk/provider-utils@4.0.0-beta.19
  - @ai-sdk/provider@3.0.0-beta.8
  - @ai-sdk/openai@3.0.0-beta.32

## 3.0.0-beta.31

### Patch Changes

- Updated dependencies [81d4308]
  - @ai-sdk/provider@3.0.0-beta.7
  - @ai-sdk/openai@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.18

## 3.0.0-beta.30

### Patch Changes

- Updated dependencies [703459a]
  - @ai-sdk/provider-utils@4.0.0-beta.17
  - @ai-sdk/openai@3.0.0-beta.30

## 3.0.0-beta.29

### Patch Changes

- Updated dependencies [0b9fdd5]
  - @ai-sdk/openai@3.0.0-beta.29

## 3.0.0-beta.28

### Patch Changes

- Updated dependencies [401f561]
  - @ai-sdk/openai@3.0.0-beta.28

## 3.0.0-beta.27

### Patch Changes

- Updated dependencies [f1277fe]
  - @ai-sdk/openai@3.0.0-beta.27

## 3.0.0-beta.26

### Patch Changes

- Updated dependencies [edc5548]
  - @ai-sdk/openai@3.0.0-beta.26

## 3.0.0-beta.25

### Patch Changes

- Updated dependencies [6306603]
  - @ai-sdk/provider-utils@4.0.0-beta.16
  - @ai-sdk/openai@3.0.0-beta.25

## 3.0.0-beta.24

### Patch Changes

- Updated dependencies [f0b2157]
  - @ai-sdk/provider-utils@4.0.0-beta.15
  - @ai-sdk/openai@3.0.0-beta.24

## 3.0.0-beta.23

### Patch Changes

- Updated dependencies [3b1d015]
  - @ai-sdk/provider-utils@4.0.0-beta.14
  - @ai-sdk/openai@3.0.0-beta.23

## 3.0.0-beta.22

### Patch Changes

- Updated dependencies [d116b4b]
  - @ai-sdk/provider-utils@4.0.0-beta.13
  - @ai-sdk/openai@3.0.0-beta.22

## 3.0.0-beta.21

### Patch Changes

- Updated dependencies [7e32fea]
  - @ai-sdk/provider-utils@4.0.0-beta.12
  - @ai-sdk/openai@3.0.0-beta.21

## 3.0.0-beta.20

### Patch Changes

- Updated dependencies [68c6187]
  - @ai-sdk/openai@3.0.0-beta.20

## 3.0.0-beta.19

### Patch Changes

- Updated dependencies [484aa93]
  - @ai-sdk/openai@3.0.0-beta.19

## 3.0.0-beta.18

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.11
  - @ai-sdk/openai@3.0.0-beta.18

## 3.0.0-beta.17

### Major Changes

- dee8b05: ai SDK 6 beta

### Patch Changes

- Updated dependencies [dee8b05]
  - @ai-sdk/openai@3.0.0-beta.17
  - @ai-sdk/provider@3.0.0-beta.6
  - @ai-sdk/provider-utils@4.0.0-beta.10

## 2.1.0-beta.16

### Patch Changes

- Updated dependencies [521c537]
  - @ai-sdk/provider-utils@3.1.0-beta.9
  - @ai-sdk/openai@2.1.0-beta.16

## 2.1.0-beta.15

### Patch Changes

- Updated dependencies [e06565c]
  - @ai-sdk/provider-utils@3.1.0-beta.8
  - @ai-sdk/openai@2.1.0-beta.15

## 2.1.0-beta.14

### Patch Changes

- Updated dependencies [000e87b]
  - @ai-sdk/openai@2.1.0-beta.14

## 2.1.0-beta.13

### Patch Changes

- 3771a27: The default api-version for Microsoft Azure OpenAI has been changed from preview to v1
- Updated dependencies [357cfd7]
  - @ai-sdk/openai@2.1.0-beta.13

## 2.1.0-beta.12

### Patch Changes

- 046aa3b: feat(provider): speech model v3 spec
- e8109d3: feat: tool execution approval
- 21e20c0: feat(provider): transcription model v3 spec
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.5
  - @ai-sdk/openai@2.1.0-beta.12
  - @ai-sdk/provider-utils@3.1.0-beta.7

## 2.1.0-beta.11

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.6
  - @ai-sdk/provider@2.1.0-beta.4
  - @ai-sdk/openai@2.1.0-beta.11

## 2.1.0-beta.10

### Patch Changes

- d64ece9: enables image_generation capabilities in the Azure provider through the Responses API.
- Updated dependencies [d64ece9]
  - @ai-sdk/openai@2.1.0-beta.10

## 2.1.0-beta.9

### Patch Changes

- Updated dependencies [9a51b92]
  - @ai-sdk/openai@2.1.0-beta.9

## 2.1.0-beta.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.1.0-beta.8

## 2.1.0-beta.7

### Patch Changes

- 77f2b20: enables code_interpreter and file_search capabilities in the Azure provider through the Responses API
- 8dac895: feat: `LanguageModelV3`
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies
  - @ai-sdk/openai@2.1.0-beta.7
  - @ai-sdk/provider-utils@3.1.0-beta.5
  - @ai-sdk/provider@2.1.0-beta.3

## 2.1.0-beta.6

### Patch Changes

- Updated dependencies [fe49278]
  - @ai-sdk/openai@2.1.0-beta.6

## 2.1.0-beta.5

### Patch Changes

- 4616b86: chore: update zod peer depenedency version
- Updated dependencies [4616b86]
  - @ai-sdk/provider-utils@3.1.0-beta.4
  - @ai-sdk/openai@2.1.0-beta.5

## 2.1.0-beta.4

### Patch Changes

- ed329cb: feat: `Provider-V3`
- 522f6b8: feat: `ImageModelV3`
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.2
  - @ai-sdk/openai@2.1.0-beta.4
  - @ai-sdk/provider-utils@3.1.0-beta.3

## 2.1.0-beta.3

### Patch Changes

- Updated dependencies [2e86082]
  - @ai-sdk/openai@2.1.0-beta.3

## 2.1.0-beta.2

### Patch Changes

- 0c4822d: feat: `EmbeddingModelV3`
- 1cad0ab: feat: add provider version to user-agent header
- Updated dependencies
  - @ai-sdk/openai@2.1.0-beta.2
  - @ai-sdk/provider@2.1.0-beta.1
  - @ai-sdk/provider-utils@3.1.0-beta.2

## 2.1.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/test-server@1.0.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.1
  - @ai-sdk/openai@2.1.0-beta.1

## 2.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- Updated dependencies [78928cb]
  - @ai-sdk/openai@2.1.0-beta.0
  - @ai-sdk/provider@2.1.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.0

## 2.0.32

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.32

## 2.0.31

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.31

## 2.0.30

### Patch Changes

- Updated dependencies [0294b58]
  - @ai-sdk/provider-utils@3.0.9
  - @ai-sdk/openai@2.0.30

## 2.0.29

### Patch Changes

- Updated dependencies [4235eb3]
  - @ai-sdk/openai@2.0.29

## 2.0.28

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.28

## 2.0.27

### Patch Changes

- Updated dependencies [2338c79]
  - @ai-sdk/openai@2.0.27

## 2.0.26

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.26

## 2.0.25

### Patch Changes

- Updated dependencies [fb45ade]
  - @ai-sdk/openai@2.0.25

## 2.0.24

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.8
  - @ai-sdk/openai@2.0.24

## 2.0.23

### Patch Changes

- Updated dependencies [a9a61b7]
  - @ai-sdk/openai@2.0.23

## 2.0.22

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.7
  - @ai-sdk/openai@2.0.22

## 2.0.21

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.6
  - @ai-sdk/openai@2.0.21

## 2.0.20

### Patch Changes

- Updated dependencies [974de40]
  - @ai-sdk/openai@2.0.20

## 2.0.19

### Patch Changes

- Updated dependencies [0857788]
  - @ai-sdk/provider-utils@3.0.5
  - @ai-sdk/openai@2.0.19

## 2.0.18

### Patch Changes

- Updated dependencies [5e47d00]
  - @ai-sdk/openai@2.0.18

## 2.0.17

### Patch Changes

- Updated dependencies [70bb696]
  - @ai-sdk/openai@2.0.17

## 2.0.16

### Patch Changes

- Updated dependencies [68751f9]
  - @ai-sdk/provider-utils@3.0.4
  - @ai-sdk/openai@2.0.16

## 2.0.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.15

## 2.0.14

### Patch Changes

- Updated dependencies [7f47105]
  - @ai-sdk/openai@2.0.14

## 2.0.13

### Patch Changes

- Updated dependencies [ddc9d99]
  - @ai-sdk/openai@2.0.13

## 2.0.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.3
  - @ai-sdk/openai@2.0.12

## 2.0.11

### Patch Changes

- 097b452: feat(openai, azure): add configurable file ID prefixes for Responses API

  - Added `fileIdPrefixes` option to OpenAI Responses API configuration
  - Azure OpenAI now supports `assistant-` prefixed file IDs (replacing previous `file-` prefix support)
  - OpenAI maintains backward compatibility with default `file-` prefix
  - File ID detection is disabled when `fileIdPrefixes` is undefined, gracefully falling back to base64 processing

- 0853d6b: fix(provider/azure): add deployment-based URL support for transcription compatibility
- Updated dependencies
  - @ai-sdk/openai@2.0.11
  - @ai-sdk/provider-utils@3.0.2

## 2.0.10

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.10

## 2.0.9

### Patch Changes

- Updated dependencies [8f8a521]
  - @ai-sdk/openai@2.0.9

## 2.0.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.8

## 2.0.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.7

## 2.0.6

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.6

## 2.0.5

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.5

## 2.0.4

### Patch Changes

- Updated dependencies [c9e0f52]
  - @ai-sdk/openai@2.0.4

## 2.0.3

### Patch Changes

- Updated dependencies [90d212f]
  - @ai-sdk/provider-utils@3.0.1
  - @ai-sdk/openai@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies [63e2016]
  - @ai-sdk/openai@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies [bc45e29]
  - @ai-sdk/openai@2.0.1

## 2.0.0

### Major Changes

- d5f588f: AI SDK 5
- 516be5b: ### Move Image Model Settings into generate options

  Image Models no longer have settings. Instead, `maxImagesPerCall` can be passed directly to `generateImage()`. All other image settings can be passed to `providerOptions[provider]`.

  Before

  ```js
  await generateImage({
    model: luma.image("photon-flash-1", {
      maxImagesPerCall: 5,
      pollIntervalMillis: 500,
    }),
    prompt,
    n: 10,
  });
  ```

  After

  ```js
  await generateImage({
    model: luma.image("photon-flash-1"),
    prompt,
    n: 10,
    maxImagesPerCall: 5,
    providerOptions: {
      luma: { pollIntervalMillis: 5 },
    },
  });
  ```

  Pull Request: https://github.com/vercel/ai/pull/6180

### Patch Changes

- c467b38: feat (provider/azure): add OpenAI responses API support
- 004fb17: feat(azure): add speech model support and fix transcription
- 3b13ccf: feat(providers/azure): add transcribe
- e2aceaf: feat: add raw chunk support
- eb173f1: chore (providers): remove model shorthand deprecation warnings
- db72adc: chore(providers/openai): update completion model to use providerOptions
- 9bf7291: chore(providers/openai): enable structuredOutputs by default & switch to provider option
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- 3db5258: update: Azure OpenAI provider to v1 API format
- 4617fab: chore(embedding-models): remove remaining settings
- 52ce942: chore(providers/openai): remove & enable strict compatibility by default
- 205077b: fix: improve Zod compatibility
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0
  - @ai-sdk/provider@2.0.0
  - @ai-sdk/openai@2.0.0

## 2.0.0-beta.16

### Patch Changes

- Updated dependencies [88a8ee5]
  - @ai-sdk/provider-utils@3.0.0-beta.10
  - @ai-sdk/openai@2.0.0-beta.16

## 2.0.0-beta.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-beta.15
  - @ai-sdk/provider@2.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 2.0.0-beta.14

### Patch Changes

- 004fb17: feat(azure): add speech model support and fix transcription
- eb173f1: chore (providers): remove model shorthand deprecation warnings
- Updated dependencies
  - @ai-sdk/openai@2.0.0-beta.14
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 2.0.0-beta.13

### Patch Changes

- Updated dependencies [e7fcc86]
  - @ai-sdk/provider-utils@3.0.0-beta.7
  - @ai-sdk/openai@2.0.0-beta.13

## 2.0.0-beta.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-beta.12
  - @ai-sdk/provider-utils@3.0.0-beta.6

## 2.0.0-beta.11

### Patch Changes

- 3db5258: update: Azure OpenAI provider to v1 API format
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.5
  - @ai-sdk/openai@2.0.0-beta.11

## 2.0.0-beta.10

### Patch Changes

- 205077b: fix: improve Zod compatibility
- Updated dependencies
  - @ai-sdk/openai@2.0.0-beta.10
  - @ai-sdk/provider-utils@3.0.0-beta.4

## 2.0.0-beta.9

### Patch Changes

- Updated dependencies [faea29f]
  - @ai-sdk/openai@2.0.0-beta.9

## 2.0.0-beta.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.3
  - @ai-sdk/openai@2.0.0-beta.8

## 2.0.0-beta.7

### Patch Changes

- Updated dependencies [209256d]
  - @ai-sdk/openai@2.0.0-beta.7

## 2.0.0-beta.6

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-beta.6

## 2.0.0-beta.5

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-beta.5

## 2.0.0-beta.4

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-beta.4

## 2.0.0-beta.3

### Patch Changes

- Updated dependencies [efc3a62]
  - @ai-sdk/openai@2.0.0-beta.3

## 2.0.0-beta.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.2
  - @ai-sdk/openai@2.0.0-beta.2

## 2.0.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1
  - @ai-sdk/openai@2.0.0-beta.1

## 2.0.0-alpha.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15
  - @ai-sdk/openai@2.0.0-alpha.15

## 2.0.0-alpha.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.14
  - @ai-sdk/openai@2.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 2.0.0-alpha.13

### Patch Changes

- Updated dependencies [68ecf2f]
  - @ai-sdk/provider@2.0.0-alpha.13
  - @ai-sdk/openai@2.0.0-alpha.13
  - @ai-sdk/provider-utils@3.0.0-alpha.13

## 2.0.0-alpha.12

### Patch Changes

- e2aceaf: feat: add raw chunk support
- Updated dependencies
  - @ai-sdk/openai@2.0.0-alpha.12
  - @ai-sdk/provider@2.0.0-alpha.12
  - @ai-sdk/provider-utils@3.0.0-alpha.12

## 2.0.0-alpha.11

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-alpha.11
  - @ai-sdk/provider@2.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 2.0.0-alpha.10

### Patch Changes

- Updated dependencies [c4df419]
  - @ai-sdk/provider@2.0.0-alpha.10
  - @ai-sdk/openai@2.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 2.0.0-alpha.9

### Patch Changes

- Updated dependencies [811dff3]
  - @ai-sdk/provider@2.0.0-alpha.9
  - @ai-sdk/openai@2.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 2.0.0-alpha.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-alpha.8
  - @ai-sdk/provider@2.0.0-alpha.8
  - @ai-sdk/openai@2.0.0-alpha.8

## 2.0.0-alpha.7

### Patch Changes

- Updated dependencies [5c56081]
  - @ai-sdk/provider@2.0.0-alpha.7
  - @ai-sdk/openai@2.0.0-alpha.7
  - @ai-sdk/provider-utils@3.0.0-alpha.7

## 2.0.0-alpha.6

### Patch Changes

- Updated dependencies [0d2c085]
  - @ai-sdk/provider@2.0.0-alpha.6
  - @ai-sdk/openai@2.0.0-alpha.6
  - @ai-sdk/provider-utils@3.0.0-alpha.6

## 2.0.0-alpha.4

### Patch Changes

- Updated dependencies [dc714f3]
  - @ai-sdk/provider@2.0.0-alpha.4
  - @ai-sdk/openai@2.0.0-alpha.4
  - @ai-sdk/provider-utils@3.0.0-alpha.4

## 2.0.0-alpha.3

### Patch Changes

- Updated dependencies [6b98118]
  - @ai-sdk/provider@2.0.0-alpha.3
  - @ai-sdk/openai@2.0.0-alpha.3
  - @ai-sdk/provider-utils@3.0.0-alpha.3

## 2.0.0-alpha.2

### Patch Changes

- Updated dependencies [26535e0]
  - @ai-sdk/provider@2.0.0-alpha.2
  - @ai-sdk/openai@2.0.0-alpha.2
  - @ai-sdk/provider-utils@3.0.0-alpha.2

## 2.0.0-alpha.1

### Patch Changes

- Updated dependencies [3f2f00c]
  - @ai-sdk/provider@2.0.0-alpha.1
  - @ai-sdk/openai@2.0.0-alpha.1
  - @ai-sdk/provider-utils@3.0.0-alpha.1

## 2.0.0-canary.21

### Patch Changes

- Updated dependencies [faf8446]
  - @ai-sdk/provider-utils@3.0.0-canary.19
  - @ai-sdk/openai@2.0.0-canary.20

## 2.0.0-canary.20

### Patch Changes

- Updated dependencies [40acf9b]
  - @ai-sdk/provider-utils@3.0.0-canary.18
  - @ai-sdk/openai@2.0.0-canary.19

## 2.0.0-canary.19

### Major Changes

- 516be5b: ### Move Image Model Settings into generate options

  Image Models no longer have settings. Instead, `maxImagesPerCall` can be passed directly to `generateImage()`. All other image settings can be passed to `providerOptions[provider]`.

  Before

  ```js
  await generateImage({
    model: luma.image("photon-flash-1", {
      maxImagesPerCall: 5,
      pollIntervalMillis: 500,
    }),
    prompt,
    n: 10,
  });
  ```

  After

  ```js
  await generateImage({
    model: luma.image("photon-flash-1"),
    prompt,
    n: 10,
    maxImagesPerCall: 5,
    providerOptions: {
      luma: { pollIntervalMillis: 5 },
    },
  });
  ```

  Pull Request: https://github.com/vercel/ai/pull/6180

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-canary.18
  - @ai-sdk/provider-utils@3.0.0-canary.17

## 2.0.0-canary.18

### Patch Changes

- 52ce942: chore(providers/openai): remove & enable strict compatibility by default
- Updated dependencies
  - @ai-sdk/openai@2.0.0-canary.17
  - @ai-sdk/provider-utils@3.0.0-canary.16

## 2.0.0-canary.17

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.14
  - @ai-sdk/openai@2.0.0-canary.16

## 2.0.0-canary.16

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.14
  - @ai-sdk/openai@2.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.13

## 2.0.0-canary.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.13
  - @ai-sdk/openai@2.0.0-canary.14

## 2.0.0-canary.14

### Patch Changes

- 9bf7291: chore(providers/openai): enable structuredOutputs by default & switch to provider option
- 4617fab: chore(embedding-models): remove remaining settings
- Updated dependencies
  - @ai-sdk/openai@2.0.0-canary.13
  - @ai-sdk/provider@2.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 2.0.0-canary.13

### Patch Changes

- db72adc: chore(providers/openai): update completion model to use providerOptions
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- Updated dependencies
  - @ai-sdk/openai@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.11
  - @ai-sdk/provider@2.0.0-canary.10

## 2.0.0-canary.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.9
  - @ai-sdk/openai@2.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.10

## 2.0.0-canary.11

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.8
  - @ai-sdk/openai@2.0.0-canary.10
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 2.0.0-canary.10

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-canary.9

## 2.0.0-canary.9

### Patch Changes

- 3b13ccf: feat(providers/azure): add transcribe
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.8
  - @ai-sdk/provider@2.0.0-canary.7
  - @ai-sdk/openai@2.0.0-canary.8

## 2.0.0-canary.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.6
  - @ai-sdk/openai@2.0.0-canary.7
  - @ai-sdk/provider-utils@3.0.0-canary.7

## 2.0.0-canary.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@2.0.0-canary.6
  - @ai-sdk/provider@2.0.0-canary.5
  - @ai-sdk/provider-utils@3.0.0-canary.6

## 2.0.0-canary.6

### Patch Changes

- Updated dependencies [6f6bb89]
  - @ai-sdk/provider@2.0.0-canary.4
  - @ai-sdk/openai@2.0.0-canary.5
  - @ai-sdk/provider-utils@3.0.0-canary.5

## 2.0.0-canary.5

### Patch Changes

- Updated dependencies [d1a1aa1]
  - @ai-sdk/provider@2.0.0-canary.3
  - @ai-sdk/openai@2.0.0-canary.4
  - @ai-sdk/provider-utils@3.0.0-canary.4

## 2.0.0-canary.4

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.3
  - @ai-sdk/provider@2.0.0-canary.2
  - @ai-sdk/openai@2.0.0-canary.3

## 2.0.0-canary.3

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.1
  - @ai-sdk/openai@2.0.0-canary.2
  - @ai-sdk/provider-utils@3.0.0-canary.2

## 2.0.0-canary.2

### Patch Changes

- c467b38: feat (provider/azure): add OpenAI responses API support

## 2.0.0-canary.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.1
  - @ai-sdk/openai@2.0.0-canary.1

## 2.0.0-canary.0

### Major Changes

- d5f588f: AI SDK 5

### Patch Changes

- Updated dependencies [d5f588f]
  - @ai-sdk/provider-utils@3.0.0-canary.0
  - @ai-sdk/openai@2.0.0-canary.0
  - @ai-sdk/provider@2.0.0-canary.0

## 1.3.6

### Patch Changes

- Updated dependencies [28be004]
  - @ai-sdk/provider-utils@2.2.3
  - @ai-sdk/openai@1.3.6

## 1.3.5

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@1.3.5
  - @ai-sdk/provider-utils@2.2.2

## 1.3.4

### Patch Changes

- Updated dependencies [b520dba]
  - @ai-sdk/openai@1.3.4

## 1.3.3

### Patch Changes

- Updated dependencies [24befd8]
  - @ai-sdk/openai@1.3.3

## 1.3.2

### Patch Changes

- Updated dependencies [db15028]
  - @ai-sdk/openai@1.3.2

## 1.3.1

### Patch Changes

- Updated dependencies [f10f0fa]
  - @ai-sdk/provider-utils@2.2.1
  - @ai-sdk/openai@1.3.1

## 1.3.0

### Minor Changes

- 5bc638d: AI SDK 4.2

### Patch Changes

- Updated dependencies [5bc638d]
  - @ai-sdk/openai@1.3.0
  - @ai-sdk/provider@1.1.0
  - @ai-sdk/provider-utils@2.2.0

## 1.2.8

### Patch Changes

- Updated dependencies [9f4f1bc]
  - @ai-sdk/openai@1.2.8

## 1.2.7

### Patch Changes

- Updated dependencies [d0c4659]
  - @ai-sdk/provider-utils@2.1.15
  - @ai-sdk/openai@1.2.7

## 1.2.6

### Patch Changes

- Updated dependencies [0bd5bc6]
  - @ai-sdk/provider@1.0.12
  - @ai-sdk/openai@1.2.6
  - @ai-sdk/provider-utils@2.1.14

## 1.2.5

### Patch Changes

- Updated dependencies [2e1101a]
  - @ai-sdk/provider@1.0.11
  - @ai-sdk/openai@1.2.5
  - @ai-sdk/provider-utils@2.1.13

## 1.2.4

### Patch Changes

- Updated dependencies [523f128]
  - @ai-sdk/openai@1.2.4

## 1.2.3

### Patch Changes

- Updated dependencies [1531959]
  - @ai-sdk/provider-utils@2.1.12
  - @ai-sdk/openai@1.2.3

## 1.2.2

### Patch Changes

- Updated dependencies [e3a389e]
  - @ai-sdk/openai@1.2.2

## 1.2.1

### Patch Changes

- Updated dependencies [e1d3d42]
  - @ai-sdk/provider@1.0.10
  - @ai-sdk/openai@1.2.1
  - @ai-sdk/provider-utils@2.1.11

## 1.2.0

### Minor Changes

- ede6d1b: feat (provider/azure): Add Azure image model support

### Patch Changes

- Updated dependencies [ede6d1b]
  - @ai-sdk/openai@1.2.0

## 1.1.15

### Patch Changes

- Updated dependencies [d8216f8]
  - @ai-sdk/openai@1.1.15

## 1.1.14

### Patch Changes

- Updated dependencies [ddf9740]
  - @ai-sdk/provider@1.0.9
  - @ai-sdk/openai@1.1.14
  - @ai-sdk/provider-utils@2.1.10

## 1.1.13

### Patch Changes

- Updated dependencies [2761f06]
  - @ai-sdk/provider@1.0.8
  - @ai-sdk/openai@1.1.13
  - @ai-sdk/provider-utils@2.1.9

## 1.1.12

### Patch Changes

- Updated dependencies [ea159cb]
  - @ai-sdk/openai@1.1.12

## 1.1.11

### Patch Changes

- Updated dependencies [2e898b4]
  - @ai-sdk/provider-utils@2.1.8
  - @ai-sdk/openai@1.1.11

## 1.1.10

### Patch Changes

- Updated dependencies [3ff4ef8]
  - @ai-sdk/provider-utils@2.1.7
  - @ai-sdk/openai@1.1.10

## 1.1.9

### Patch Changes

- Updated dependencies [c55b81a]
  - @ai-sdk/openai@1.1.9

## 1.1.8

### Patch Changes

- Updated dependencies [161be90]
  - @ai-sdk/openai@1.1.8

## 1.1.7

### Patch Changes

- Updated dependencies [0a2f026]
  - @ai-sdk/openai@1.1.7

## 1.1.6

### Patch Changes

- Updated dependencies [d89c3b9]
  - @ai-sdk/provider@1.0.7
  - @ai-sdk/openai@1.1.6
  - @ai-sdk/provider-utils@2.1.6

## 1.1.5

### Patch Changes

- Updated dependencies [3a602ca]
  - @ai-sdk/provider-utils@2.1.5
  - @ai-sdk/openai@1.1.5

## 1.1.4

### Patch Changes

- Updated dependencies [066206e]
  - @ai-sdk/provider-utils@2.1.4
  - @ai-sdk/openai@1.1.4

## 1.1.3

### Patch Changes

- Updated dependencies [39e5c1f]
  - @ai-sdk/provider-utils@2.1.3
  - @ai-sdk/openai@1.1.3

## 1.1.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.1.2
  - @ai-sdk/openai@1.1.2
  - @ai-sdk/provider@1.0.6

## 1.1.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.1.1
  - @ai-sdk/openai@1.1.1
  - @ai-sdk/provider@1.0.5

## 1.1.0

### Minor Changes

- 62ba5ad: release: AI SDK 4.1

### Patch Changes

- Updated dependencies [62ba5ad]
  - @ai-sdk/openai@1.1.0
  - @ai-sdk/provider-utils@2.1.0

## 1.0.22

### Patch Changes

- Updated dependencies [00114c5]
  - @ai-sdk/provider-utils@2.0.8
  - @ai-sdk/openai@1.0.20

## 1.0.21

### Patch Changes

- Updated dependencies [218d001]
  - @ai-sdk/openai@1.0.19

## 1.0.20

### Patch Changes

- Updated dependencies [fe816e4]
  - @ai-sdk/openai@1.0.18

## 1.0.19

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@1.0.17

## 1.0.18

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.7
  - @ai-sdk/openai@1.0.16

## 1.0.17

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@1.0.15

## 1.0.16

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@1.0.14
  - @ai-sdk/provider@1.0.4
  - @ai-sdk/provider-utils@2.0.6

## 1.0.15

### Patch Changes

- Updated dependencies [b19aa82]
  - @ai-sdk/openai@1.0.13

## 1.0.14

### Patch Changes

- Updated dependencies [a4241ff]
  - @ai-sdk/openai@1.0.12

## 1.0.13

### Patch Changes

- 5ed5e45: chore (config): Use ts-library.json tsconfig for no-UI libs.
- Updated dependencies [5ed5e45]
  - @ai-sdk/provider-utils@2.0.5
  - @ai-sdk/provider@1.0.3
  - @ai-sdk/openai@1.0.11

## 1.0.12

### Patch Changes

- Updated dependencies [d4fad4e]
  - @ai-sdk/openai@1.0.10

## 1.0.11

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@1.0.9

## 1.0.10

### Patch Changes

- Updated dependencies [09a9cab]
  - @ai-sdk/provider@1.0.2
  - @ai-sdk/openai@1.0.8
  - @ai-sdk/provider-utils@2.0.4

## 1.0.9

### Patch Changes

- Updated dependencies [0984f0b]
  - @ai-sdk/provider-utils@2.0.3
  - @ai-sdk/openai@1.0.7

## 1.0.8

### Patch Changes

- Updated dependencies [a9a19cb]
  - @ai-sdk/openai@1.0.6

## 1.0.7

### Patch Changes

- Updated dependencies [fc18132]
  - @ai-sdk/openai@1.0.5

## 1.0.6

### Patch Changes

- 153c563: feat (provider/azure): add api version provider option

## 1.0.5

### Patch Changes

- Updated dependencies [b446ae5]
  - @ai-sdk/provider@1.0.1
  - @ai-sdk/openai@1.0.4
  - @ai-sdk/provider-utils@2.0.2

## 1.0.4

### Patch Changes

- Updated dependencies [b748dfb]
  - @ai-sdk/openai@1.0.3

## 1.0.3

### Patch Changes

- Updated dependencies [c3ab5de]
  - @ai-sdk/provider-utils@2.0.1
  - @ai-sdk/openai@1.0.2

## 1.0.2

### Patch Changes

- 700b2be: chore (provider/azure): update Azure OpenAI API version to 2024-10-01-preview

## 1.0.1

### Patch Changes

- Updated dependencies [5e6419a]
  - @ai-sdk/openai@1.0.1

## 1.0.0

### Major Changes

- 66060f7: chore (release): bump major version to 4.0

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0
  - @ai-sdk/provider@1.0.0
  - @ai-sdk/openai@1.0.0

## 1.0.0-canary.3

### Patch Changes

- Updated dependencies [8426f55]
  - @ai-sdk/provider-utils@2.0.0-canary.3
  - @ai-sdk/openai@1.0.0-canary.3

## 1.0.0-canary.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0-canary.2
  - @ai-sdk/openai@1.0.0-canary.2

## 1.0.0-canary.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@1.0.0-canary.1
  - @ai-sdk/provider-utils@2.0.0-canary.1

## 1.0.0-canary.0

### Major Changes

- 66060f7: chore (release): bump major version to 4.0

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0-canary.0
  - @ai-sdk/provider@1.0.0-canary.0
  - @ai-sdk/openai@1.0.0-canary.0

## 0.0.52

### Patch Changes

- Updated dependencies [0bc4115]
  - @ai-sdk/openai@0.0.72

## 0.0.51

### Patch Changes

- Updated dependencies [54a3a59]
  - @ai-sdk/openai@0.0.71

## 0.0.50

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.22
  - @ai-sdk/provider@0.0.26
  - @ai-sdk/openai@0.0.70

## 0.0.49

### Patch Changes

- Updated dependencies [b9b0d7b]
  - @ai-sdk/provider@0.0.25
  - @ai-sdk/openai@0.0.69
  - @ai-sdk/provider-utils@1.0.21

## 0.0.48

### Patch Changes

- Updated dependencies [741ca51]
  - @ai-sdk/openai@0.0.68

## 0.0.47

### Patch Changes

- 861fb35: fix (provider/azure): support token usage information when streaming

## 0.0.46

### Patch Changes

- Updated dependencies [39fccee]
  - @ai-sdk/openai@0.0.67

## 0.0.45

### Patch Changes

- Updated dependencies [3f29c10]
  - @ai-sdk/openai@0.0.66

## 0.0.44

### Patch Changes

- Updated dependencies [e8aed44]
  - @ai-sdk/openai@0.0.65

## 0.0.43

### Patch Changes

- Updated dependencies [5aa576d]
  - @ai-sdk/openai@0.0.64

## 0.0.42

### Patch Changes

- 9994f55: chore (provider/azure): update Azure OpenAI API version to 2024-08-01-preview

## 0.0.41

### Patch Changes

- Updated dependencies [d595d0d]
  - @ai-sdk/provider@0.0.24
  - @ai-sdk/openai@0.0.63
  - @ai-sdk/provider-utils@1.0.20

## 0.0.40

### Patch Changes

- Updated dependencies [7efa867]
  - @ai-sdk/openai@0.0.62

## 0.0.39

### Patch Changes

- Updated dependencies [8132a60]
  - @ai-sdk/openai@0.0.61

## 0.0.38

### Patch Changes

- Updated dependencies [273f696]
  - @ai-sdk/provider-utils@1.0.19
  - @ai-sdk/openai@0.0.60

## 0.0.37

### Patch Changes

- Updated dependencies [a0991ec]
  - @ai-sdk/openai@0.0.59

## 0.0.36

### Patch Changes

- Updated dependencies [e0c36bd]
  - @ai-sdk/openai@0.0.58

## 0.0.35

### Patch Changes

- Updated dependencies [d1aaeae]
  - @ai-sdk/openai@0.0.57

## 0.0.34

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.18
  - @ai-sdk/provider@0.0.23
  - @ai-sdk/openai@0.0.56

## 0.0.33

### Patch Changes

- Updated dependencies [28cbf2e]
  - @ai-sdk/openai@0.0.55

## 0.0.32

### Patch Changes

- 26515cb: feat (ai/provider): introduce ProviderV1 specification
- Updated dependencies [26515cb]
  - @ai-sdk/provider@0.0.22
  - @ai-sdk/openai@0.0.54
  - @ai-sdk/provider-utils@1.0.17

## 0.0.31

### Patch Changes

- Updated dependencies [09f895f]
  - @ai-sdk/provider-utils@1.0.16
  - @ai-sdk/openai@0.0.53

## 0.0.30

### Patch Changes

- Updated dependencies [d5b6a15]
  - @ai-sdk/openai@0.0.52

## 0.0.29

### Patch Changes

- Updated dependencies [d67fa9c]
  - @ai-sdk/provider-utils@1.0.15
  - @ai-sdk/openai@0.0.51

## 0.0.28

### Patch Changes

- Updated dependencies [f2c025e]
  - @ai-sdk/provider@0.0.21
  - @ai-sdk/openai@0.0.50
  - @ai-sdk/provider-utils@1.0.14

## 0.0.27

### Patch Changes

- Updated dependencies [f42d9bd]
  - @ai-sdk/openai@0.0.49

## 0.0.26

### Patch Changes

- Updated dependencies [6ac355e]
  - @ai-sdk/provider@0.0.20
  - @ai-sdk/openai@0.0.48
  - @ai-sdk/provider-utils@1.0.13

## 0.0.25

### Patch Changes

- dd712ac: fix: use FetchFunction type to prevent self-reference
- Updated dependencies
  - @ai-sdk/openai@0.0.47
  - @ai-sdk/provider-utils@1.0.12

## 0.0.24

### Patch Changes

- Updated dependencies
  - @ai-sdk/openai@0.0.46
  - @ai-sdk/provider@0.0.19
  - @ai-sdk/provider-utils@1.0.11

## 0.0.23

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.10
  - @ai-sdk/provider@0.0.18
  - @ai-sdk/openai@0.0.45

## 0.0.22

### Patch Changes

- Updated dependencies [029af4c]
  - @ai-sdk/provider@0.0.17
  - @ai-sdk/openai@0.0.44
  - @ai-sdk/provider-utils@1.0.9

## 0.0.21

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@0.0.16
  - @ai-sdk/openai@0.0.43
  - @ai-sdk/provider-utils@1.0.8

## 0.0.20

### Patch Changes

- Updated dependencies [96aed25]
  - @ai-sdk/provider@0.0.15
  - @ai-sdk/openai@0.0.42
  - @ai-sdk/provider-utils@1.0.7

## 0.0.19

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.6
  - @ai-sdk/openai@0.0.41

## 0.0.18

### Patch Changes

- b99180b5: feat (provider/azure): update Azure API version to 2024-06-01

## 0.0.17

### Patch Changes

- Updated dependencies [a8d1c9e9]
  - @ai-sdk/provider-utils@1.0.5
  - @ai-sdk/provider@0.0.14
  - @ai-sdk/openai@0.0.40

## 0.0.16

### Patch Changes

- Updated dependencies [4f88248f]
  - @ai-sdk/provider-utils@1.0.4
  - @ai-sdk/openai@0.0.39

## 0.0.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@0.0.13
  - @ai-sdk/openai@0.0.38
  - @ai-sdk/provider-utils@1.0.3

## 0.0.14

### Patch Changes

- 68066fea: feat (provider/azure): add baseURL configuration option

## 0.0.13

### Patch Changes

- Updated dependencies [89947fc5]
  - @ai-sdk/openai@0.0.37

## 0.0.12

### Patch Changes

- Updated dependencies [b7290943]
  - @ai-sdk/provider@0.0.12
  - @ai-sdk/openai@0.0.36
  - @ai-sdk/provider-utils@1.0.2

## 0.0.11

### Patch Changes

- Updated dependencies [d481729f]
  - @ai-sdk/provider-utils@1.0.1
  - @ai-sdk/openai@0.0.35

## 0.0.10

### Patch Changes

- 5edc6110: feat (ai/core): add custom request header support
- Updated dependencies
  - @ai-sdk/provider@0.0.11
  - @ai-sdk/openai@0.0.34
  - @ai-sdk/provider-utils@1.0.0

## 0.0.9

### Patch Changes

- Updated dependencies [02f6a088]
  - @ai-sdk/provider-utils@0.0.16
  - @ai-sdk/openai@0.0.33

## 0.0.8

### Patch Changes

- Updated dependencies [1b37b8b9]
  - @ai-sdk/openai@0.0.32

## 0.0.7

### Patch Changes

- eba071dd: feat (@ai-sdk/azure): add azure openai completion support
- 1ea890fe: feat (@ai-sdk/azure): add azure openai completion support
- Updated dependencies
  - @ai-sdk/openai@0.0.31

## 0.0.6

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@0.0.15
  - @ai-sdk/openai@0.0.30

## 0.0.5

### Patch Changes

- 4728c37f: feat (core): add text embedding model support to provider registry
- 7910ae84: feat (providers): support custom fetch implementations
- Updated dependencies
  - @ai-sdk/openai@0.0.29
  - @ai-sdk/provider-utils@0.0.14

## 0.0.4

### Patch Changes

- Updated dependencies [f9db8fd6]
  - @ai-sdk/openai@0.0.28

## 0.0.3

### Patch Changes

- Updated dependencies [fc9552ec]
  - @ai-sdk/openai@0.0.27

## 0.0.2

### Patch Changes

- Updated dependencies [7530f861]
  - @ai-sdk/openai@0.0.26

## 0.0.1

### Patch Changes

- 8b1362a7: feat (@ai-sdk/azure): add Azure OpenAI provider
- Updated dependencies [8b1362a7]
  - @ai-sdk/openai@0.0.25
