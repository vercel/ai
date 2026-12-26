---
'@ai-sdk/assemblyai': patch
---

Support native URL transcription. HTTP(S) audio URLs are sent to AssemblyAI as `audio_url` without downloading and re-uploading them. If AssemblyAI cannot download the URL, the SDK falls back to its local download and upload. Media fragments are stripped, and URLs that are not HTTP(S) or carry userinfo are rejected.
