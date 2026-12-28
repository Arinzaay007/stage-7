// Content hashing for proof cards.
// Uses Web Crypto (global in Node 20+ and every modern browser) so the same
// code path works on the Sprite server and in the static preview.

function stableStringify(value) {
  // Deterministic JSON: object keys sorted, arrays preserved, primitives as-is.
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  const parts = keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`);
  return `{${parts.join(',')}}`;
}

async function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(digest);
}

// Hash of a canonical serialization of the object. Two runs with the same
// content produce the same hash, so judges can verify the proof card.
export async function contentHash(obj) {
  return sha256Hex(stableStringify(obj));
}
