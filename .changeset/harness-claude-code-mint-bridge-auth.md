---
'@ai-sdk/harness': patch
'@ai-sdk/harness-claude-code': patch
---

feat(harness-claude-code): add the optional `mintBridgeAuthKeyPair` setting so a host can derive the bridge credential and reach a bridge that another process started

The adapter creates a fresh Ed25519 bridge key pair per start and keeps the private key in host-side resume state, so a process that never received that state (a takeover after a crash or timeout, or a stop request on another invocation) cannot authenticate to the running bridge. The new `mintBridgeAuthKeyPair` callback returns the pair in place of the random one, which lets every host process derive it, for example from a server secret and the sandbox id. Only the public key reaches the sandbox. The callback may return the pair or a promise for it, and the adapter validates the pair (`parseBridgeAuthKeyPair`) and fails the start when the public key does not belong to the private key.
