# Migration-only test fixtures

These inputs originate at repository revision `dcfe46c`. They exercise the
historical identity, conversion, and client contracts against synthetic data.
The local-import CLI is omitted; native ESM imports include their extensions.
No application or Worker entry point may import these fixtures.
The current website and production Worker are tested by snapshot-runtime and
local-stack, not by this legacy group.
