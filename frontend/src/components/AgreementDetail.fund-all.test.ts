import { scValToNative } from '@stellar/stellar-sdk'
import { describe, expect, it } from 'vitest'
import { buildBatchLockFundsArgs, getPendingMilestoneIds } from '../lib/fundAll'
import type { Agreement } from '../lib/soroban'

const agreement: Agreement = {
  agreement_id: 'a'.repeat(64),
  payer: 'G'.padEnd(56, 'A'),
  payee: 'G'.padEnd(56, 'B'),
  token: 'C'.padEnd(56, 'C'),
  dispute_resolver: 'G'.padEnd(56, 'D'),
  milestones: [
    { id: 0, amount: '100', status: 'Pending', proof_uri: null },
    { id: 1, amount: '200', status: 'Funded', proof_uri: null },
    { id: 2, amount: '300', status: 'Pending', proof_uri: null },
  ],
}

describe('Fund all pending milestones', () => {
  it('selects only pending milestones with their on-chain IDs', () => {
    expect(getPendingMilestoneIds(agreement)).toEqual([0, 2])
  })

  it('encodes one batch_lock_funds call with the agreement and ID vector', () => {
    const args = buildBatchLockFundsArgs(agreement.agreement_id, [0, 2])

    expect(args).toHaveLength(2)
    expect(ArrayBuffer.isView(scValToNative(args[0]))).toBe(true)
    expect(scValToNative(args[1])).toEqual([0, 2])
  })
})
