import { useCallback, useEffect, useMemo, useState } from 'react'
import { Account, Contract, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk'
import { CONTRACT_ID, NETWORK_PASSPHRASE, RPC_URL } from '../lib/config'

// Soroban RPC requires a signed-looking source account even for a read-only
// simulation; this well-known all-zero-signature address never needs a real
// key since the transaction is simulated, never submitted.
const READ_ONLY_SOURCE = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'

export type ReadStatus = 'idle' | 'loading' | 'success' | 'error'

type ReadErrorKind = 'contract' | 'rpc' | 'configuration'

interface UseContractReadResult<T> {
  data: T | null
  /** Granular status for consumers that need it. */
  status: ReadStatus
  /** Convenience boolean derived from status — true while the RPC call is in-flight. */
  loading: boolean
  error: string | null
  errorKind: ReadErrorKind | null
  refetch: () => void
}

/**
 * Hook to read data from a Soroban contract using RPC simulation.
 * Does not require wallet connection — read-only queries.
 *
 * An AbortController is created for every request and aborted on cleanup so
 * that navigating away mid-flight cancels the in-flight request and prevents
 * stale state updates on an unmounted component.  AbortErrors are swallowed
 * silently — they are not user-facing errors.
 */
export function useContractRead<T = unknown>(
  method: string,
  args: xdr.ScVal[],
  enabled = true,
): UseContractReadResult<T> {
  const serializedArgs = JSON.stringify(args.map((arg) => arg.toXDR('base64')))
  const [refetchTrigger, setRefetchTrigger] = useState(0)
  const request = useMemo(() => ({ method, args, enabled, refetchTrigger }), [method, args, enabled, refetchTrigger])
  const [response, setResponse] = useState<{
    request: typeof request
    data: T | null
    error: string | null
    errorKind: ReadErrorKind | null
  } | null>(null)

  const refetch = useCallback(() => {
    setRefetchTrigger((prev) => prev + 1)
  }, [])

  useEffect(() => {
    if (!request.enabled) return
    const { method, args } = request

    // AbortController for this specific request — aborted on cleanup/unmount.
    const controller = new AbortController()
    const { signal } = controller

    void (async () => {
      let errorKind: ReadErrorKind = 'configuration'
      try {
        const server = new rpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith('http://') })
        const contract = new Contract(CONTRACT_ID)

        const requestArgs = (JSON.parse(serializedArgs) as string[]).map(
          (arg) => xdr.ScVal.fromXDR(arg, 'base64'),
        )
        const tx = new TransactionBuilder(new Account(READ_ONLY_SOURCE, '0'), {
          fee: '100',
          networkPassphrase: NETWORK_PASSPHRASE,
        })
          .addOperation(contract.call(method, ...requestArgs))
          .setTimeout(30)
          .build()

        // simulateTransaction does not natively accept an AbortSignal, but we
        // guard every state update with signal.aborted checks below so that if
        // the component unmounts while the call is in-flight, no stale state
        // updates reach a dead component.
        errorKind = 'rpc'
        const simulated = await server.simulateTransaction(tx)

        if (signal.aborted) return

        if (rpc.Api.isSimulationError(simulated)) {
          errorKind = 'contract'
          throw new Error(simulated.error)
        }

        if (!simulated.result) {
          throw new Error('No result from simulation')
        }

        setResponse({ request, data: simulated.result.retval as T, error: null, errorKind: null })
      } catch (err) {
        // Silently ignore abort errors — these are expected on unmount/navigate-away.
        if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return
        }

        const message = err instanceof Error ? err.message : 'Failed to read contract'
        console.error(`[useContractRead] ${method} failed:`, err)
        setResponse({ request, data: null, error: message, errorKind })
      }
    })()

    // Abort the in-flight request when the component unmounts or deps change.
    return () => controller.abort()
  }, [method, serializedArgs, enabled, refetchTrigger])

  // Derive everything from the single stored response. A response that belongs
  // to an older/superseded request is ignored.
  const currentResponse = response && response.request === request ? response : null

  const status: ReadStatus = currentResponse
    ? currentResponse.error !== null
      ? 'error'
      : 'success'
    : enabled
      ? 'loading'
      : 'idle'

  return {
    data: currentResponse?.data ?? null,
    status,
    loading: status === 'loading',
    error: currentResponse?.error ?? null,
    errorKind: currentResponse?.errorKind ?? null,
    refetch,
  }
}
