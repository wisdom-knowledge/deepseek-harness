import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { expertTicketDeadline, loadExpertTicket, saveExpertTicket } from '../src/expert-ticket.ts'

vi.mock('electron', () => ({ safeStorage: {
  isEncryptionAvailable: () => true,
  encryptString: (text: string) => Buffer.from(Buffer.from(text).toString('base64')),
  decryptString: (bytes: Buffer) => Buffer.from(bytes.toString(), 'base64').toString(),
} }))

it('restores the issued ticket for its gateway and erases it at its signed deadline', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'expert-ticket-'))
  const path = join(directory, 'ticket.enc')
  const origin = 'https://expert.example'
  const ticket = 'dsh1.00000000-0000-0000-0000-000000000001.17.2000.' + 'a'.repeat(32) + '.' + 'b'.repeat(64)
  using clock = vi.spyOn(Date, 'now').mockReturnValue(1_999_999)
  const access = { ticket, modelKey: 'client-key', modelExpiresAt: 2_000_000 }
  try {
    expect(await loadExpertTicket(path, origin)).toBe('missing')
    await saveExpertTicket(path, origin, access)
    expect(await readFile(path, 'utf8')).not.toContain(ticket)
    expect(await loadExpertTicket(path, origin)).toEqual(access)
    expect(await loadExpertTicket(path, 'https://other.example')).toBe('missing')
    await saveExpertTicket(path, origin, access)
    clock.mockReturnValue(expertTicketDeadline(ticket))
    expect(await loadExpertTicket(path, origin)).toBe('expired')
    expect(await loadExpertTicket(path, origin)).toBe('missing')
    await expect(saveExpertTicket(path, origin, access)).rejects.toThrow('Expired')
    await writeFile(path, 'damaged')
    expect(await loadExpertTicket(path, origin)).toBe('missing')
  } finally { await rm(directory, { recursive: true, force: true }) }
})
