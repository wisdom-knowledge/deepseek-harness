/** Encrypted storage for the question ticket issued to this expert desktop. */
import { readFile, rm } from 'node:fs/promises'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { safeStorage } from 'electron'
import { z } from 'zod'
import { expertAccessSchema, type ExpertAccess } from './expert-gate.ts'

const envelope = z.object({ origin: z.string(), access: expertAccessSchema })
const format = /^dsh1\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[1-9][0-9]*\.([0-9]{1,12})\.[0-9a-f]{32}\.[0-9a-f]{64}$/u

/** @param ticket - Cloud-issued conversation ticket. @returns its embedded deadline in epoch milliseconds. */
export function expertTicketDeadline(ticket: string): number {
  const match = format.exec(ticket)
  if (!match) throw new Error('Invalid expert ticket')
  return Number(match[1]) * 1000
}

/** @param path - Expert profile credential file. @param origin - Issuing gateway. @param access - Scoped cloud and model credentials. */
export async function saveExpertTicket(path: string, origin: string, access: ExpertAccess): Promise<void> {
  if (Math.min(expertTicketDeadline(access.ticket), access.modelExpiresAt) <= Date.now()) throw new Error('Expired expert ticket')
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Desktop credential encryption unavailable')
  const encrypted = safeStorage.encryptString(JSON.stringify({ origin, access }))
  await writeFileAtomic(path, encrypted, { mode: 0o600, dirMode: 0o700 })
}

/**
 * @param path - Expert profile credential file.
 * @param origin - Current gateway.
 * @returns a reusable ticket or the reason to show the claim form.
 */
export async function loadExpertTicket(path: string, origin: string): Promise<ExpertAccess | 'expired' | 'missing'> {
  let ciphertext: Buffer
  try { ciphertext = await readFile(path) }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return 'missing'
    throw error
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Desktop credential decryption unavailable')
  let record
  try {
    record = envelope.parse(JSON.parse(safeStorage.decryptString(ciphertext)))
    if (record.origin === origin && Math.min(expertTicketDeadline(record.access.ticket), record.access.modelExpiresAt) > Date.now()) {
      return record.access
    }
  } catch (_error) {
    // A corrupt or unreadable credential requires a fresh claim.
    record = undefined
  }
  await rm(path, { force: true })
  return record?.origin === origin ? 'expired' : 'missing'
}
