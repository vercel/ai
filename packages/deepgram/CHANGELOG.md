# @ai-sdk/deepgram

## 2.1.3

### Patch Changes

- 2b472f2: fix(deepgram): accept full voice names such as `aura-2-thalia-en` as `voice` and use a default English voice for the `aura`, `aura-2` and `flux` model IDs when `voice` is omitted and no other language is requested

## 2.1.2

### Patch Changes

- 9261a03: feat(deepgram): add `redactUsage` and `keyterm` lists

  - Add the `redactUsage` transcription option, sent as `redact_usage` on `/v1/listen`. Deepgram then stores `[REDACTED]` in its usage records in place of user-supplied text parameters such as `keyterm`, `replace` and `search`.
  - `keyterm` accepts an array of strings. Each entry is sent as its own `keyterm` query parameter; empty and whitespace-only entries are skipped, so a list with nothing left sends no `keyterm`. A single string is sent as before.

- ad28b92: feat(deepgram): return audio intelligence, entities and speaker labels as provider metadata

  Transcription results now include `providerMetadata.deepgram` with the summary, topics, intents, sentiments, entities, speaker labels and utterances that Deepgram returns, and the per-feature usage Deepgram reports for its audio intelligence features (`inputTokens`, `outputTokens`). Each feature, and each item of a list, is parsed on its own, so an unexpected shape drops only that feature or item without failing the transcription. Features Deepgram accepts but does not run (for example for an unsupported language) are reported as `unsupported` warnings on the result. The shape is exported as `DeepgramTranscriptionProviderMetadata`.

- 5451265: feat(deepgram): entity `rawValue` in provider metadata, and a docs correction

  - Entities in `providerMetadata.deepgram` carry `rawValue` (the entity as spoken, before formatting) when Deepgram returns `raw_value`. A malformed `raw_value` is left out without dropping the entity.
  - Speaker labels validate only the words that carry a speaker; the result is unchanged.
  - The provider docs say that `providerMetadata.deepgram`, not `providerMetadata`, is absent when no feature was returned.

## 2.1.1

### Patch Changes

- 86de1cf: fix(deepgram): decode base64 audio before uploading it for transcription

## 2.1.0

### Minor Changes

- 672925d: fix(deepgram): send `diarize` only when it is set

  Transcription requests no longer send `diarize=true` by default. Before, every request asked Deepgram for speaker diarization unless `providerOptions.deepgram.diarize` was `false`; now the parameter is sent only when the option is set, like the other Deepgram request options, and Deepgram's own default (no diarization) applies otherwise.

  This changes requests that leave `diarize` unset (or set it to `null`): the raw Deepgram response (`response.body`) no longer carries speaker labels for them, such as `speaker` and `speaker_confidence` on each word. The text, segments, language and duration that `transcribe` returns are built from fields that diarization does not add. To keep the previous behaviour, set the option explicitly:

  ```ts
  providerOptions: {
    deepgram: {
      diarize: true;
    }
  }
  ```

### Patch Changes

- 672925d: fix(deepgram): stop throwing a `TypeError` for audio without speech samples

  Transcribing audio with no samples (for example a WAV header with no data) threw `TypeError: Cannot read properties of undefined (reading 'alternatives')`, because Deepgram answers it with no channels. A channel with no alternatives threw the same way. The transcription model now returns an empty result for both: `doGenerate` gives `text: ''`, no segments, and Deepgram's reported duration as `durationInSeconds` (`0` for audio with no samples). `transcribe()` treats an empty text as no transcript, so it now throws `NoTranscriptGeneratedError` instead of the `TypeError`.

- 672925d: fix(deepgram): show Deepgram's error message on failed requests

  Deepgram answers failed requests with `{ "err_code", "err_msg", "request_id" }`. The provider did not recognize that shape, so an `APICallError` carried only the HTTP status text (for example `Bad Request`) and no `data`. It now uses `err_msg` as the error message (for example `Invalid 'model' value of 'aura-2'.`) and exposes the parsed body as `data`. The nested `{ "error": { "message", "code" } }` shape is still read as before.

- 672925d: feat(deepgram): add Flux TTS speech models

  `deepgram.speech('flux')` composes a Flux TTS voice from the `voice` and `language` options (`voice: 'haley'` selects `flux-haley-en`), and full Flux voice IDs such as `flux-haley-en` work too. Flux voices are sent to Deepgram's `POST /v2/speak`, which serves them; before, they were sent to `/v1/speak`, which does not. Flux accepts `linear16` at 44100 Hz and more `mp3` bit rates (8000 to 48000) than Aura, and takes the new `expressivity` provider option (an integer from -2 to 2). Aura models keep their output limits and ignore `expressivity` with a warning.

- 672925d: fix(deepgram): send each `redact` entry as its own query parameter

  A `redact` list such as `['pci', 'ssn']` was sent comma-joined (`redact=pci%2Cssn`), which Deepgram rejects with `Invalid 'redact' value of 'pci,ssn'.`. Each entry is now sent as its own parameter (`redact=pci&redact=ssn`), as Deepgram's pre-recorded API expects. A single string is sent as before, and an empty list now sends no `redact` parameter instead of an empty one.

- 672925d: fix(deepgram): send the `intents`, `keyterm`, `paragraphs`, `replace` and `sentiment` transcription options

  These five `providerOptions.deepgram` options were accepted but never sent to Deepgram, so they had no effect. They are now sent as the `intents`, `keyterm`, `paragraphs`, `replace` and `sentiment` query parameters when set (`false` is sent; unset or `null` sends nothing).

  A caller who already passes any of them will now get the feature: for example `sentiment: true` returns Deepgram's sentiment analysis in the raw response, and `replace` (Deepgram's find and replace, `find:replacement`) now changes the transcript text. `paragraphs: true` also turns on punctuation, which Deepgram enables with paragraphs, so it changes the transcript text (on `nova-3`, `hello from the versal ai sdk` becomes `Hello from the Versal AI SDK.`). Deepgram supports `keyterm` on Nova-3 and Flux only: on other models, such as `nova-2`, a request with `keyterm` that used to succeed without it is now rejected with a 400 error (`` `keyterm` is only supported for Nova-3 and Flux. Please use `keywords` instead. ``). Deepgram bills some of these as add-ons on top of transcription: Keyterm Prompting (`keyterm`), Intent Recognition (`intents`) and Sentiment Analysis (`sentiment`); see [Deepgram's pricing](https://deepgram.com/pricing). Remove the option to keep the previous request.

- 672925d: feat(deepgram): report Deepgram's speech response details in `providerMetadata`

  Speech results now include `providerMetadata.deepgram`, read from Deepgram's response headers: `modelName` (for Flux, the voice name such as `haley`), `modelUuid`, `additionalModelUuids`, `charCount` (the billed character count), `breaksApplied`, `pronunciationsApplied` and `requestId`. A field is left out when its header is absent, so a response without these headers gives `{ deepgram: {} }`; before, speech results had no `providerMetadata`. The speech result in this version has no `usage` field, so the character count is reported only as `providerMetadata.deepgram.charCount`. `response.headers` is unchanged.

- 672925d: feat(deepgram): pass the `speed` speech option to Deepgram

  The `generateSpeech` `speed` option is now sent as Deepgram's `speed` query parameter, for Aura and Flux TTS models alike. Before, it was dropped with an `unsupported` warning ("Deepgram TTS REST API does not support speed adjustment"); that warning is removed. Deepgram supports `speed` on Aura-2 voices in English and Spanish (0.7 to 1.5) and on Flux TTS in English (0.5 to 1.5, in 0.05 steps), and rejects every other request with a 400 error: Aura-1 voices and Aura-2 voices in other languages get `Requested model does not support the 'speed' parameter.`, and a value outside the range gets `'speed' must be within documented range.`. A call that passed `speed` and got audio plus a warning before now gets audio at that pace on a supported voice, and is rejected by Deepgram on any other voice or with an out-of-range value. Remove the option to keep the previous request.

- 672925d: fix(deepgram): compose the speech model ID from a voice family, `voice` and `language`

  `deepgram.speech('aura-2')` and `deepgram.speech('aura')` now compose the Deepgram model ID as `<family>-<voice>-<language>` from the `voice` and `language` options (language defaults to `en`; `language: 'auto'` uses `en` with a warning), so `voice: 'thalia'` selects `aura-2-thalia-en`. Before, the bare family ID was sent as the model and Deepgram rejected the request. A family ID without a `voice` now throws before any request. Full voice model IDs such as `aura-2-helena-en` work exactly as before, including the warnings for an ignored `voice` or `language`.

- 672925d: feat(deepgram): add the `mipOptOut` transcription provider option

  `providerOptions.deepgram.mipOptOut` opts a transcription request out of the Deepgram Model Improvement Program, sent as `mip_opt_out`. Before, transcription dropped the option without sending it. It is omitted when unset or `null`, so existing requests are unchanged.

## 2.0.77

### Patch Changes

- 8dc90f7: fix(deepgram): keep caller-controlled warning values on one log line

  Warnings echoed caller-controlled strings verbatim, so a voice or language preference (or a provider option value such as the container or bit rate) containing a line break could add forged lines to plain-text warning logs. Control characters in warning text are now rendered as visible escapes (`\n`, `\r`, `\u2028`), while plain values are unchanged.

## 2.0.76

### Patch Changes

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69

## 2.0.75

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68

## 2.0.74

### Patch Changes

- Updated dependencies [d59eee0]
  - @ai-sdk/provider-utils@4.0.67

## 2.0.73

### Patch Changes

- Updated dependencies [88bb257]
  - @ai-sdk/provider-utils@4.0.66

## 2.0.72

### Patch Changes

- Updated dependencies [f0dee4b]
  - @ai-sdk/provider-utils@4.0.65

## 2.0.71

### Patch Changes

- 8dfbbed: fix (deepgram): reject the speech `callback` provider option instead of returning Deepgram's JSON acknowledgement as audio. With a callback URL, Deepgram processes the request asynchronously and answers with `{"request_id": "..."}` instead of audio, which `generateSpeech` previously returned as corrupt audio bytes. The provider now throws an `InvalidArgumentError` before sending the request, and warns when `callbackMethod` is passed without `callback`.

  If you relied on callback delivery, call Deepgram's `/v1/speak` REST API directly; `generateSpeech` always needs the audio in the response.

## 2.0.70

### Patch Changes

- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - @ai-sdk/provider-utils@4.0.64

## 2.0.69

### Patch Changes

- Updated dependencies [28252da]
  - @ai-sdk/provider-utils@4.0.63

## 2.0.68

### Patch Changes

- 4581b06: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [1183cc4]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62

## 2.0.67

### Patch Changes

- Updated dependencies [5aa3086]
  - @ai-sdk/provider-utils@4.0.61

## 2.0.66

### Patch Changes

- Updated dependencies [739e9f6]
  - @ai-sdk/provider@3.0.19
  - @ai-sdk/provider-utils@4.0.60

## 2.0.65

### Patch Changes

- Updated dependencies [d5e7d82]
  - @ai-sdk/provider-utils@4.0.59

## 2.0.64

### Patch Changes

- Updated dependencies [604b4d3]
  - @ai-sdk/provider-utils@4.0.58

## 2.0.63

### Patch Changes

- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - @ai-sdk/provider-utils@4.0.57

## 2.0.62

### Patch Changes

- Updated dependencies [29dc427]
  - @ai-sdk/provider-utils@4.0.56

## 2.0.61

### Patch Changes

- Updated dependencies [3983fea]
  - @ai-sdk/provider@3.0.18
  - @ai-sdk/provider-utils@4.0.55

## 2.0.60

### Patch Changes

- Updated dependencies [069a945]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
  - @ai-sdk/provider-utils@4.0.54

## 2.0.59

### Patch Changes

- Updated dependencies [da2e17b]
  - @ai-sdk/provider@3.0.17
  - @ai-sdk/provider-utils@4.0.53

## 2.0.58

### Patch Changes

- Updated dependencies [82e18b0]
  - @ai-sdk/provider-utils@4.0.52

## 2.0.57

### Patch Changes

- Updated dependencies [1a4dbb1]
  - @ai-sdk/provider@3.0.16
  - @ai-sdk/provider-utils@4.0.51

## 2.0.56

### Patch Changes

- Updated dependencies [cc23556]
  - @ai-sdk/provider-utils@4.0.50

## 2.0.55

### Patch Changes

- Updated dependencies [9a521b9]
  - @ai-sdk/provider-utils@4.0.49

## 2.0.54

### Patch Changes

- Updated dependencies [5642849]
  - @ai-sdk/provider-utils@4.0.48

## 2.0.53

### Patch Changes

- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47

## 2.0.52

### Patch Changes

- Updated dependencies [31205a4]
  - @ai-sdk/provider-utils@4.0.46

## 2.0.51

### Patch Changes

- Updated dependencies [b2a4d5a]
  - @ai-sdk/provider-utils@4.0.45

## 2.0.50

### Patch Changes

- Updated dependencies [2171d15]
  - @ai-sdk/provider@3.0.15
  - @ai-sdk/provider-utils@4.0.44

## 2.0.49

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43

## 2.0.48

### Patch Changes

- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42

## 2.0.47

### Patch Changes

- Updated dependencies [9ecdefe]
  - @ai-sdk/provider-utils@4.0.41

## 2.0.46

### Patch Changes

- Updated dependencies [19093fd]
  - @ai-sdk/provider-utils@4.0.40

## 2.0.45

### Patch Changes

- Updated dependencies [06fb54c]
  - @ai-sdk/provider-utils@4.0.39

## 2.0.44

### Patch Changes

- Updated dependencies [e1af05f]
  - @ai-sdk/provider@3.0.14
  - @ai-sdk/provider-utils@4.0.38

## 2.0.43

### Patch Changes

- Updated dependencies [d559de9]
  - @ai-sdk/provider-utils@4.0.37

## 2.0.42

### Patch Changes

- Updated dependencies [0952964]
  - @ai-sdk/provider-utils@4.0.36

## 2.0.41

### Patch Changes

- Updated dependencies [ea1e95b]
  - @ai-sdk/provider-utils@4.0.35

## 2.0.40

### Patch Changes

- Updated dependencies [fa850e6]
  - @ai-sdk/provider@3.0.13
  - @ai-sdk/provider-utils@4.0.34

## 2.0.39

### Patch Changes

- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33

## 2.0.38

### Patch Changes

- Updated dependencies [f19334d]
  - @ai-sdk/provider@3.0.12
  - @ai-sdk/provider-utils@4.0.32

## 2.0.37

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - @ai-sdk/provider-utils@4.0.31
  - @ai-sdk/provider@3.0.11

## 2.0.36

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30

## 2.0.35

### Patch Changes

- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
  - @ai-sdk/provider-utils@4.0.29

## 2.0.34

### Patch Changes

- Updated dependencies [942f2f8]
  - @ai-sdk/provider-utils@4.0.28

## 2.0.33

### Patch Changes

- Updated dependencies [f591416]
  - @ai-sdk/provider-utils@4.0.27

## 2.0.32

### Patch Changes

- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26

## 2.0.31

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [a727da4]
  - @ai-sdk/provider-utils@4.0.25
  - @ai-sdk/provider@3.0.10

## 2.0.30

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- Updated dependencies [a7f3c72]
  - @ai-sdk/provider@3.0.9
  - @ai-sdk/provider-utils@4.0.24

## 2.0.29

### Patch Changes

- d42076d: Add AI Gateway hint to provider READMEs

## 2.0.28

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23

## 2.0.27

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22

## 2.0.26

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
  - @ai-sdk/provider-utils@4.0.21

## 2.0.25

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20

## 2.0.24

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19

## 2.0.23

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18

## 2.0.22

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17

## 2.0.21

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16

## 2.0.20

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15

## 2.0.19

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported

## 2.0.18

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/provider-utils@4.0.14

## 2.0.17

### Patch Changes

- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/provider-utils@4.0.13

## 2.0.16

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12

## 2.0.15

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6

## 2.0.14

### Patch Changes

- 1524271: chore: add skill information to README files

## 2.0.13

### Patch Changes

- 3988c08: docs: fix incorrect and outdated provider docs

## 2.0.12

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10

## 2.0.11

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 2.0.10

### Patch Changes

- 2b8369d: chore: add docs to package dist

## 2.0.9

### Patch Changes

- 8dc54db: chore: add src folders to package bundle

## 2.0.8

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/provider-utils@4.0.8

## 2.0.7

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7

## 2.0.6

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3

## 2.0.5

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5

## 2.0.4

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/provider-utils@4.0.4

## 2.0.3

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3

## 2.0.2

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 2.0.1

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1

## 2.0.0

### Major Changes

- dee8b05: ai SDK 6 beta

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- 7f91f36: feat(deepgram): add language detection support

  Add language detection support for Deepgram transcription. When `detectLanguage` is enabled, Deepgram will automatically detect the spoken language and return it in the response via `providerMetadata.deepgram.detectedLanguage`.

- f118108: feat(deepgram): add text-to-speech support

  Add text-to-speech support for Deepgram Aura models via the REST API. Supports all Aura voice models (aura-2-helena-en, aura-2-thalia-en, etc.) with proper audio format validation, encoding/container/sample_rate/bitrate combinations, and comprehensive parameter validation.

- 95f65c2: chore: use import \* from zod/v4
- ed329cb: feat: `Provider-V3`
- 1cad0ab: feat: add provider version to user-agent header
- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- 4616b86: chore: update zod peer depenedency version
- 21e20c0: feat(provider): transcription model v3 spec
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 2.0.0-beta.61

### Patch Changes

- 7f91f36: feat(deepgram): add language detection support

  Add language detection support for Deepgram transcription. When `detectLanguage` is enabled, Deepgram will automatically detect the spoken language and return it in the response via `providerMetadata.deepgram.detectedLanguage`.

## 2.0.0-beta.60

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 2.0.0-beta.59

### Patch Changes

- Updated dependencies [2625a04]
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 2.0.0-beta.58

### Patch Changes

- Updated dependencies [cbf52cd]
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 2.0.0-beta.57

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 2.0.0-beta.56

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55

## 2.0.0-beta.55

### Patch Changes

- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28

## 2.0.0-beta.54

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- Updated dependencies [366f50b]
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 2.0.0-beta.53

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52

## 2.0.0-beta.52

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51

## 2.0.0-beta.51

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50

## 2.0.0-beta.50

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49

## 2.0.0-beta.49

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48

## 2.0.0-beta.48

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47

## 2.0.0-beta.47

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46

## 2.0.0-beta.46

### Patch Changes

- Updated dependencies [3bd2689]
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 2.0.0-beta.45

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 2.0.0-beta.44

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/provider@3.0.0-beta.24

## 2.0.0-beta.43

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42

## 2.0.0-beta.42

### Patch Changes

- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.23

## 2.0.0-beta.41

### Patch Changes

- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/provider@3.0.0-beta.22

## 2.0.0-beta.40

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/provider@3.0.0-beta.21

## 2.0.0-beta.39

### Patch Changes

- Updated dependencies [03849b0]
  - @ai-sdk/provider-utils@4.0.0-beta.38

## 2.0.0-beta.38

### Patch Changes

- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- Updated dependencies [457318b]
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 2.0.0-beta.37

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

## 2.0.0-beta.36

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 2.0.0-beta.35

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 2.0.0-beta.34

### Patch Changes

- f118108: feat(deepgram): add text-to-speech support

  Add text-to-speech support for Deepgram Aura models via the REST API. Supports all Aura voice models (aura-2-helena-en, aura-2-thalia-en, etc.) with proper audio format validation, encoding/container/sample_rate/bitrate combinations, and comprehensive parameter validation.

## 2.0.0-beta.33

### Patch Changes

- Updated dependencies [b681d7d]
  - @ai-sdk/provider@3.0.0-beta.16
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 2.0.0-beta.32

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32

## 2.0.0-beta.31

### Patch Changes

- Updated dependencies [bb36798]
  - @ai-sdk/provider@3.0.0-beta.15
  - @ai-sdk/provider-utils@4.0.0-beta.31

## 2.0.0-beta.30

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30

## 2.0.0-beta.29

### Patch Changes

- Updated dependencies [af3780b]
  - @ai-sdk/provider@3.0.0-beta.14
  - @ai-sdk/provider-utils@4.0.0-beta.29

## 2.0.0-beta.28

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28

## 2.0.0-beta.27

### Patch Changes

- Updated dependencies [37c58a0]
  - @ai-sdk/provider@3.0.0-beta.13
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 2.0.0-beta.26

### Patch Changes

- Updated dependencies [d1bdadb]
  - @ai-sdk/provider@3.0.0-beta.12
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 2.0.0-beta.25

### Patch Changes

- Updated dependencies [4c44a5b]
  - @ai-sdk/provider@3.0.0-beta.11
  - @ai-sdk/provider-utils@4.0.0-beta.25

## 2.0.0-beta.24

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- Updated dependencies [0c3b58b]
  - @ai-sdk/provider@3.0.0-beta.10
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 2.0.0-beta.23

### Patch Changes

- Updated dependencies [a755db5]
  - @ai-sdk/provider@3.0.0-beta.9
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 2.0.0-beta.22

### Patch Changes

- Updated dependencies [58920e0]
  - @ai-sdk/provider-utils@4.0.0-beta.22

## 2.0.0-beta.21

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21

## 2.0.0-beta.20

### Patch Changes

- Updated dependencies [fca786b]
  - @ai-sdk/provider-utils@4.0.0-beta.20

## 2.0.0-beta.19

### Patch Changes

- Updated dependencies [3794514]
  - @ai-sdk/provider-utils@4.0.0-beta.19
  - @ai-sdk/provider@3.0.0-beta.8

## 2.0.0-beta.18

### Patch Changes

- Updated dependencies [81d4308]
  - @ai-sdk/provider@3.0.0-beta.7
  - @ai-sdk/provider-utils@4.0.0-beta.18

## 2.0.0-beta.17

### Patch Changes

- Updated dependencies [703459a]
  - @ai-sdk/provider-utils@4.0.0-beta.17

## 2.0.0-beta.16

### Patch Changes

- Updated dependencies [6306603]
  - @ai-sdk/provider-utils@4.0.0-beta.16

## 2.0.0-beta.15

### Patch Changes

- Updated dependencies [f0b2157]
  - @ai-sdk/provider-utils@4.0.0-beta.15

## 2.0.0-beta.14

### Patch Changes

- Updated dependencies [3b1d015]
  - @ai-sdk/provider-utils@4.0.0-beta.14

## 2.0.0-beta.13

### Patch Changes

- Updated dependencies [d116b4b]
  - @ai-sdk/provider-utils@4.0.0-beta.13

## 2.0.0-beta.12

### Patch Changes

- Updated dependencies [7e32fea]
  - @ai-sdk/provider-utils@4.0.0-beta.12

## 2.0.0-beta.11

### Patch Changes

- 95f65c2: chore: use import \* from zod/v4
- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.11

## 2.0.0-beta.10

### Major Changes

- dee8b05: ai SDK 6 beta

### Patch Changes

- Updated dependencies [dee8b05]
  - @ai-sdk/provider@3.0.0-beta.6
  - @ai-sdk/provider-utils@4.0.0-beta.10

## 1.1.0-beta.9

### Patch Changes

- Updated dependencies [521c537]
  - @ai-sdk/provider-utils@3.1.0-beta.9

## 1.1.0-beta.8

### Patch Changes

- Updated dependencies [e06565c]
  - @ai-sdk/provider-utils@3.1.0-beta.8

## 1.1.0-beta.7

### Patch Changes

- 21e20c0: feat(provider): transcription model v3 spec
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.5
  - @ai-sdk/provider-utils@3.1.0-beta.7

## 1.1.0-beta.6

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.6
  - @ai-sdk/provider@2.1.0-beta.4

## 1.1.0-beta.5

### Patch Changes

- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies [8dac895]
  - @ai-sdk/provider-utils@3.1.0-beta.5
  - @ai-sdk/provider@2.1.0-beta.3

## 1.1.0-beta.4

### Patch Changes

- 4616b86: chore: update zod peer depenedency version
- Updated dependencies [4616b86]
  - @ai-sdk/provider-utils@3.1.0-beta.4

## 1.1.0-beta.3

### Patch Changes

- ed329cb: feat: `Provider-V3`
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.2
  - @ai-sdk/provider-utils@3.1.0-beta.3

## 1.1.0-beta.2

### Patch Changes

- 1cad0ab: feat: add provider version to user-agent header
- Updated dependencies [0c4822d]
  - @ai-sdk/provider@2.1.0-beta.1
  - @ai-sdk/provider-utils@3.1.0-beta.2

## 1.1.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/test-server@1.0.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.1

## 1.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- Updated dependencies [78928cb]
  - @ai-sdk/provider@2.1.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.0

## 1.0.9

### Patch Changes

- Updated dependencies [0294b58]
  - @ai-sdk/provider-utils@3.0.9

## 1.0.8

### Patch Changes

- Updated dependencies [99964ed]
  - @ai-sdk/provider-utils@3.0.8

## 1.0.7

### Patch Changes

- Updated dependencies [886e7cd]
  - @ai-sdk/provider-utils@3.0.7

## 1.0.6

### Patch Changes

- Updated dependencies [1b5a3d3]
  - @ai-sdk/provider-utils@3.0.6

## 1.0.5

### Patch Changes

- Updated dependencies [0857788]
  - @ai-sdk/provider-utils@3.0.5

## 1.0.4

### Patch Changes

- Updated dependencies [68751f9]
  - @ai-sdk/provider-utils@3.0.4

## 1.0.3

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.3

## 1.0.2

### Patch Changes

- Updated dependencies [38ac190]
  - @ai-sdk/provider-utils@3.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [90d212f]
  - @ai-sdk/provider-utils@3.0.1

## 1.0.0

### Patch Changes

- cd47bc4: feat(providers/deepgram): add transcribe
- cb68df0: feat: add transcription and speech model support to provider registry
- d1a034f: feature: using Zod 4 for internal stuff
- 205077b: fix: improve Zod compatibility
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0
  - @ai-sdk/provider@2.0.0

## 1.0.0-beta.10

### Patch Changes

- Updated dependencies [88a8ee5]
  - @ai-sdk/provider-utils@3.0.0-beta.10

## 1.0.0-beta.9

### Patch Changes

- Updated dependencies [27deb4d]
  - @ai-sdk/provider@2.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 1.0.0-beta.8

### Patch Changes

- Updated dependencies [dd5fd43]
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 1.0.0-beta.7

### Patch Changes

- Updated dependencies [e7fcc86]
  - @ai-sdk/provider-utils@3.0.0-beta.7

## 1.0.0-beta.6

### Patch Changes

- Updated dependencies [ac34802]
  - @ai-sdk/provider-utils@3.0.0-beta.6

## 1.0.0-beta.5

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.5

## 1.0.0-beta.4

### Patch Changes

- 205077b: fix: improve Zod compatibility
- Updated dependencies [205077b]
  - @ai-sdk/provider-utils@3.0.0-beta.4

## 1.0.0-beta.3

### Patch Changes

- Updated dependencies [05d2819]
  - @ai-sdk/provider-utils@3.0.0-beta.3

## 1.0.0-beta.2

### Patch Changes

- d1a034f: feature: using Zod 4 for internal stuff
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.2

## 1.0.0-beta.1

### Patch Changes

- cb68df0: feat: add transcription and speech model support to provider registry
- Updated dependencies
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1

## 1.0.0-alpha.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15

## 1.0.0-alpha.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 1.0.0-alpha.13

### Patch Changes

- Updated dependencies [68ecf2f]
  - @ai-sdk/provider@2.0.0-alpha.13
  - @ai-sdk/provider-utils@3.0.0-alpha.13

## 1.0.0-alpha.12

### Patch Changes

- Updated dependencies [e2aceaf]
  - @ai-sdk/provider@2.0.0-alpha.12
  - @ai-sdk/provider-utils@3.0.0-alpha.12

## 1.0.0-alpha.11

### Patch Changes

- Updated dependencies [c1e6647]
  - @ai-sdk/provider@2.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 1.0.0-alpha.10

### Patch Changes

- Updated dependencies [c4df419]
  - @ai-sdk/provider@2.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 1.0.0-alpha.9

### Patch Changes

- Updated dependencies [811dff3]
  - @ai-sdk/provider@2.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 1.0.0-alpha.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-alpha.8
  - @ai-sdk/provider@2.0.0-alpha.8

## 1.0.0-alpha.7

### Patch Changes

- Updated dependencies [5c56081]
  - @ai-sdk/provider@2.0.0-alpha.7
  - @ai-sdk/provider-utils@3.0.0-alpha.7

## 1.0.0-alpha.6

### Patch Changes

- Updated dependencies [0d2c085]
  - @ai-sdk/provider@2.0.0-alpha.6
  - @ai-sdk/provider-utils@3.0.0-alpha.6

## 1.0.0-alpha.4

### Patch Changes

- Updated dependencies [dc714f3]
  - @ai-sdk/provider@2.0.0-alpha.4
  - @ai-sdk/provider-utils@3.0.0-alpha.4

## 1.0.0-alpha.3

### Patch Changes

- Updated dependencies [6b98118]
  - @ai-sdk/provider@2.0.0-alpha.3
  - @ai-sdk/provider-utils@3.0.0-alpha.3

## 1.0.0-alpha.2

### Patch Changes

- Updated dependencies [26535e0]
  - @ai-sdk/provider@2.0.0-alpha.2
  - @ai-sdk/provider-utils@3.0.0-alpha.2

## 1.0.0-alpha.1

### Patch Changes

- Updated dependencies [3f2f00c]
  - @ai-sdk/provider@2.0.0-alpha.1
  - @ai-sdk/provider-utils@3.0.0-alpha.1

## 1.0.0-canary.12

### Patch Changes

- Updated dependencies [faf8446]
  - @ai-sdk/provider-utils@3.0.0-canary.19

## 1.0.0-canary.11

### Patch Changes

- Updated dependencies [40acf9b]
  - @ai-sdk/provider-utils@3.0.0-canary.18

## 1.0.0-canary.10

### Patch Changes

- Updated dependencies [ea7a7c9]
  - @ai-sdk/provider-utils@3.0.0-canary.17

## 1.0.0-canary.9

### Patch Changes

- Updated dependencies [87b828f]
  - @ai-sdk/provider-utils@3.0.0-canary.16

## 1.0.0-canary.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.14

## 1.0.0-canary.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.13

## 1.0.0-canary.6

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.13

## 1.0.0-canary.5

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 1.0.0-canary.4

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.11
  - @ai-sdk/provider@2.0.0-canary.10

## 1.0.0-canary.3

### Patch Changes

- Updated dependencies [e86be6f]
  - @ai-sdk/provider@2.0.0-canary.9
  - @ai-sdk/provider-utils@3.0.0-canary.10

## 1.0.0-canary.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.8
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 1.0.0-canary.1

### Patch Changes

- cd47bc4: feat(providers/deepgram): add transcribe
