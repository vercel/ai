---
'@ai-sdk/provider-utils': patch
---

fix(provider-utils): block private IPv4 addresses encoded as 6to4 (2002::/16) in validateDownloadUrl

The SSRF literal guard already blocks IPv4-mapped and NAT64 IPv6 forms of private
addresses, but it did not recognize 6to4 (`2002::/16`), which encodes the IPv4
address in the second and third hextets. As a result literals such as
`2002:7f00:1::1` (127.0.0.1) and `2002:a9fe:a9fe::1` (169.254.169.254) passed the
check. The embedded IPv4 is now extracted and run through the existing
private-range checks, so 6to4 forms of private addresses are blocked while 6to4
of a public address stays allowed.
