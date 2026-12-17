import { webcrypto } from 'node:crypto';

// The Azure SDKs reach for the Web Crypto global, which Node 18 does not
// expose outside of a few contexts. Azure Functions and CI both run Node 20,
// where this is a no-op; the shim only keeps a Node 18 machine working.
const globals = globalThis as unknown as Record<string, unknown>;
if (!globals.crypto) {
  globals.crypto = webcrypto;
}

export {};
