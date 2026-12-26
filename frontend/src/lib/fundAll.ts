import { nativeToScVal, xdr } from '@stellar/stellar-sdk'
import { hexToBytes } from './format'
import type { Agreement } from './soroban'

export function getPendingMilestoneIds(agreement: Agreement): number[] {
  return agreement.milestones
    .filter((milestone) => milestone.status === 'Pending' && milestone.id != null)
    .map((milestone) => milestone.id as number)
}

export function buildBatchLockFundsArgs(agreementId: string, milestoneIds: number[]): xdr.ScVal[] {
  return [
    nativeToScVal(hexToBytes(agreementId), { type: 'bytes' }),
    xdr.ScVal.scvVec(milestoneIds.map((id) => nativeToScVal(id, { type: 'u32' }))),
  ]
}
