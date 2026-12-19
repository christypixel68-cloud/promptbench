import type { EvalSuite } from '../types';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function compressBytes(input: Uint8Array): Promise<{ compressed: boolean; data: Uint8Array }> {
  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      await writer.write(input as unknown as BufferSource);
      await writer.close();
      const chunks: Uint8Array[] = [];
      const reader = cs.readable.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
      const total = chunks.reduce((s, c) => s + c.length, 0);
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      return { compressed: true, data: merged };
    } catch {
      // fall through
    }
  }
  return { compressed: false, data: input };
}

async function decompressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream not available in this environment.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  await writer.write(input as unknown as BufferSource);
  await writer.close();
  const chunks: Uint8Array[] = [];
  const reader = ds.readable.getReader();
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      if (total > 512_000) throw new Error('Shared suite payload exceeds 512KB safety cap.');
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

/**
 * Encodes an EvalSuite into a compact URL hash fragment (`#pb=z:...` or `#pb=r:...`)
 * with zero backend storage required.
 */
export async function encodeSuiteToHash(suite: EvalSuite): Promise<string> {
  const json = JSON.stringify(suite);
  const rawBytes = new TextEncoder().encode(json);
  const { compressed, data } = await compressBytes(rawBytes);
  const prefix = compressed ? 'z:' : 'r:';
  return `#pb=${prefix}${bytesToBase64Url(data)}`;
}

/**
 * Decodes and validates an EvalSuite from a `#pb=...` URL hash fragment.
 */
export async function decodeSuiteFromHash(hash: string): Promise<EvalSuite | null> {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!trimmed.startsWith('pb=')) return null;
  const payload = trimmed.slice(3);
  if (payload.length < 4 || payload.length > 180_000) return null;

  let jsonBytes: Uint8Array;
  if (payload.startsWith('z:')) {
    jsonBytes = await decompressBytes(base64UrlToBytes(payload.slice(2)));
  } else if (payload.startsWith('r:')) {
    jsonBytes = base64UrlToBytes(payload.slice(2));
  } else {
    return null;
  }

  const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as Partial<EvalSuite>;
  if (
    !parsed ||
    typeof parsed.name !== 'string' ||
    !Array.isArray(parsed.variants) ||
    parsed.variants.length === 0 ||
    !Array.isArray(parsed.testCases) ||
    parsed.testCases.length === 0
  ) {
    return null;
  }

  return {
    id: String(parsed.id || `shared-${Date.now()}`),
    name: parsed.name.slice(0, 120),
    category: String(parsed.category || 'Shared'),
    description: String(parsed.description || 'Imported via shareable PromptBench link.'),
    variants: parsed.variants,
    defaultAssertions: Array.isArray(parsed.defaultAssertions) ? parsed.defaultAssertions : [],
    testCases: parsed.testCases,
  };
}
