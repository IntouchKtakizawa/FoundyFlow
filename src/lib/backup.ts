/** JSON backup format, validation and (optional) encryption. */
import { z } from 'zod';
import type { FullExport } from '../db/types';
import { COLLECTION_NAMES, type CollectionName, SCHEMA_VERSION, safeParseEntity } from '../types/schemas';
import { APP_VERSION } from './version';
import { decryptText, encryptText, isEncryptedEnvelope } from './crypto';

export const BACKUP_FORMAT = 'foundyledger-backup';

const envelopeSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.number().int().min(1).max(SCHEMA_VERSION),
  appVersion: z.string(),
  exportedAt: z.string(),
  data: z.record(z.string(), z.array(z.unknown())),
});

export function buildBackup(data: FullExport): string {
  return JSON.stringify(
    { format: BACKUP_FORMAT, schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, exportedAt: new Date().toISOString(), data },
    null,
    2,
  );
}

export async function buildEncryptedBackup(data: FullExport, passphrase: string): Promise<string> {
  return JSON.stringify(await encryptText(buildBackup(data), passphrase), null, 2);
}

export interface ParsedBackup {
  data: FullExport;
  exportedAt: string;
  appVersion: string;
  counts: Record<CollectionName, number>;
}

export class BackupError extends Error {}

/**
 * Parse and fully validate a backup. Every record must pass schema validation
 * and every transaction must reference an account in the backup; nothing is
 * written unless the whole file is valid.
 */
export async function parseBackup(text: string, passphrase?: string): Promise<ParsedBackup> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not valid JSON.');
  }
  if (isEncryptedEnvelope(raw)) {
    if (!passphrase) throw new BackupError('This backup is encrypted. Enter its passphrase.');
    try {
      raw = JSON.parse(await decryptText(raw, passphrase));
    } catch (e) {
      throw new BackupError(e instanceof Error ? e.message : 'Could not decrypt the backup.');
    }
  }
  const env = envelopeSchema.safeParse(raw);
  if (!env.success) throw new BackupError('This is not a FoundyLedger backup file (or it was made by a newer version).');
  const out = {} as Record<CollectionName, unknown[]>;
  const counts = {} as Record<CollectionName, number>;
  for (const name of COLLECTION_NAMES) {
    const rows = env.data.data[name] ?? [];
    out[name] = [];
    rows.forEach((row, i) => {
      const r = safeParseEntity(name, row);
      if (!r.ok) throw new BackupError(`Record ${i + 1} in “${name}” is invalid: ${r.error}`);
      out[name].push(r.value);
    });
    counts[name] = out[name].length;
  }
  const data = out as FullExport;
  const accountIds = new Set(data.accounts.map((a) => a.id));
  for (const tx of data.transactions) {
    if (!accountIds.has(tx.accountId) || (tx.toAccountId && !accountIds.has(tx.toAccountId)))
      throw new BackupError(`Transaction ${tx.id} refers to an account missing from the backup.`);
  }
  const ids = new Set<string>();
  for (const tx of data.transactions) {
    if (ids.has(tx.id)) throw new BackupError(`Duplicate transaction id ${tx.id} in backup.`);
    ids.add(tx.id);
  }
  return { data, exportedAt: env.data.exportedAt, appVersion: env.data.appVersion, counts };
}
