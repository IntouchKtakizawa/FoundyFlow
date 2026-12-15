/**
 * Encrypted backups using the browser's Web Crypto API only:
 * PBKDF2-SHA-256 (600,000 iterations, random 16-byte salt) derives a 256-bit
 * AES-GCM key; a random 12-byte IV is used per file. No custom cryptography.
 */
const ITERATIONS = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export interface EncryptedEnvelope {
  format: 'foundyledger-backup-encrypted';
  version: 1;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  ciphertext: string;
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export const MIN_PASSPHRASE_LENGTH = 10;

export async function encryptText(plaintext: string, passphrase: string, iterations = ITERATIONS): Promise<EncryptedEnvelope> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext)));
  return {
    format: 'foundyledger-backup-encrypted',
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
    ciphertext: toB64(ct),
  };
}

export function isEncryptedEnvelope(v: unknown): v is EncryptedEnvelope {
  return !!v && typeof v === 'object' && (v as { format?: unknown }).format === 'foundyledger-backup-encrypted';
}

export async function decryptText(envelope: EncryptedEnvelope, passphrase: string): Promise<string> {
  const iterations = envelope.kdf.iterations;
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 10_000_000) throw new Error('Unsupported backup parameters');
  const key = await deriveKey(passphrase, fromB64(envelope.kdf.salt), iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(envelope.cipher.iv) }, key, fromB64(envelope.ciphertext));
    return dec.decode(pt);
  } catch {
    throw new Error('Wrong passphrase, or the file is damaged');
  }
}
