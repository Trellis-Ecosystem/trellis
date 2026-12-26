import { useEffect, useMemo, useRef, useState } from 'react'
import { nativeToScVal, scValToNative, type xdr } from '@stellar/stellar-sdk'
import { useContractRead } from './useContractRead'
import { hexToBytes } from '../lib/format'
import { getRpcServer } from '../lib/rpc'

/** How often (ms) we re-read the latest ledger close time from RPC. */
const LEDGER_REFRESH_INTERVAL_MS = 10_000

/**
 * One shared 1-second clock for every milestone countdown. Subscribers are
 * notified only while at least one of them is active, so a page with many
 * milestone rows still runs a single interval.
 */
type ClockListener = (now: number) => void

const clockListeners = new Set<ClockListener>()
let clockTimer: ReturnType<typeof setInterval> | null = null

function currentSecond() {
  return Math.floor(Date.now() / 1000)
}

function startClock() {
  if (clockTimer !== null) return
  clockTimer = setInterval(() => {
    const now = currentSecond()
    clockListeners.forEach((listener) => listener(now))
  }, 1000)
}

function stopClock() {
  if (clockTimer === null) return
  clearInterval(clockTimer)
  clockTimer = null
}

function subscribeToClock(listener: ClockListener) {
  clockListeners.add(listener)
  startClock()
  return () => {
    clockListeners.delete(listener)
    if (clockListeners.size === 0) stopClock()
  }
}

/**
 * Reads a milestone's deadline via `get_milestone_deadline` and keeps a
 * once-per-second clock running while one is set, so countdowns and the
 * Expire action update without a refetch.
 *
 * `deadline` is a Unix timestamp in seconds (the contract compares it against
 * the ledger timestamp), or `null` when no deadline has been set.
 *
 * The authoritative "now" is the latest ledger close time from RPC, not the
 * browser clock: `expire_milestone` compares the deadline against the ledger
 * timestamp, so using `Date.now()` would let the Expire button appear early
 * (and the transaction fail) or late when the local clock is skewed. We record
 * the offset between ledger time and the local clock at each ledger read and
 * use the local clock only to tick between reads.
 */
export function useMilestoneDeadline(agreementId: string, milestoneId: number | undefined, enabled = true) {
  const args = useMemo(() => {
    if (milestoneId === undefined) return []
    return [
      nativeToScVal(hexToBytes(agreementId), { type: 'bytes' }),
      nativeToScVal(milestoneId, { type: 'u32' }),
    ]
  }, [agreementId, milestoneId])

  const { data, refetch } = useContractRead<xdr.ScVal>(
    'get_milestone_deadline',
    args,
    enabled && milestoneId !== undefined,
  )

  const deadline = useMemo<number | null>(() => {
    if (!data) return null
    try {
      const native: unknown = scValToNative(data)
      if (typeof native === 'bigint' || typeof native === 'number') return Number(native)
    } catch {
      // Malformed result — treat as "no deadline".
    }
    return null
  }, [data])

  // Offset (seconds) to add to the local clock to approximate ledger time.
  // `null` until the first ledger read succeeds.
  const [ledgerOffset, setLedgerOffset] = useState<number | null>(null)
  const offsetRef = useRef<number | null>(null)
  offsetRef.current = ledgerOffset

  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  // Periodically read the latest ledger close time and recompute the offset.
  useEffect(() => {
    if (!enabled) return
    let cancelled = false

    const readLedgerTime = async () => {
      try {
        const server = getRpcServer()
        const latest = await server.getLatestLedger()
        if (cancelled) return
        const ledgerTime = Number(latest.closeTime)
        if (!Number.isFinite(ledgerTime) || ledgerTime <= 0) return
        const localTime = Math.floor(Date.now() / 1000)
        setLedgerOffset(ledgerTime - localTime)
        setNow(ledgerTime)
      } catch {
        // Keep the previous offset (or fall back to the local clock) on failure.
      }
    }

    void readLedgerTime()
    const refreshTimer = setInterval(() => void readLedgerTime(), LEDGER_REFRESH_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(refreshTimer)
    }
  }, [enabled])

  // Tick once per second using the local clock plus the ledger offset.
  useEffect(() => {
    if (deadline === null) return
    const timer = setInterval(() => {
      const localTime = Math.floor(Date.now() / 1000)
      const offset = offsetRef.current
      setNow(offset === null ? localTime : localTime + offset)
    }, 1000)
    return () => clearInterval(timer)
  }, [deadline])

  return {
    deadline: enabled ? deadline : null,
    now,
    /** True once the ledger time is strictly past the deadline, matching `expire_milestone`. */
    isPastDeadline: enabled && deadline !== null && now > deadline,
    refetch,
  }
}