---
'@ai-sdk/react': patch
---

fix(react): abort chats when their `useChat` id changes during a stream

The hook now stops the chat it created when that chat is replaced (for example
after an `id` change) or when the hook unmounts, which aborts its in-flight
request. Pass a `chat` instance to keep a stream alive across unmounts.
