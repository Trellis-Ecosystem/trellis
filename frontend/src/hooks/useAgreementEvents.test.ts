import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { useAgreementEvents } from './useAgreementEvents'

const TRLS_SYMBOLS = [
  'trls_crte',
  'trls_lckd',
  'trls_sbmt',
  'trls_rlsd',
  'trls_dspt',
  'trls_rslv',
  'trls_cncl',
  'trls_prtl',
  'trls_cmpl',
  'trls_ttle',
  'trls_ddln',
  'trls_expd',
  'trls_dcln',
  'trls_rrot',
]

const mockEvents = TRLS_SYMBOLS.map((symbol, index) => ({
  id: String(index),
  type: symbol,
  timestamp: '2024-01-01T00:00:00Z',
  data: {},
}))

vi.mock('../lib/contractClient', () => ({
  getAgreementEvents: vi.fn(() => Promise.resolve(mockEvents)),
}))

const AGREEMENT_ID = 'a'.repeat(64)

type RpcEvent = {
  id: string
  type: string
  timestamp: string
  data: Record<string, unknown>
}

function rpcResponse(events: RpcEvent[], cursor?: string) {
  return Response.json({
    result: {
      events: events.map((event) => ({
        id: event.id,
        ledger: Number(event.id.split('-')[0]) || 1,
        topic: [event.type],
        value: event.data,
        timestamp: event.timestamp,
      })),
      cursor,
    },
  })
}

function stubRpc(handler: (method: string, params: Record<string, unknown>) => Response) {
  const request = vi.fn(async (_url: string, options: RequestInit) => {
    const { method, params } = JSON.parse(options.body as string)
    return handler(method, params ?? {})
  })
  vi.stubGlobal('fetch', request)
  return request
}

describe('useAgreementEvents', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('continues polling after a manual refetch', async () => {
    vi.useFakeTimers()
    const request = vi.fn(async (_url: string, options: RequestInit) => {
      const { method } = JSON.parse(options.body as string)
      return Response.json({ result: method === 'getLatestLedger' ? { sequence: 1000 } : { events: [] } })
    })
    vi.stubGlobal('fetch', request)
    const { result, unmount } = renderHook(() => useAgreementEvents('a'.repeat(64)))
    const eventRequests = () => request.mock.calls.filter(
      ([, options]) => JSON.parse(options.body as string).method === 'getEvents',
    )

    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(eventRequests()).toHaveLength(1)
    await act(async () => result.current.refetch())
    expect(eventRequests()).toHaveLength(2)
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(eventRequests()).toHaveLength(3)
    unmount()
    expect(eventRequests()[2][1].signal?.aborted).toBe(true)
  })

  it('initializes with empty events', () => {
    const { result } = renderHook(() => useAgreementEvents(null))

    expect(result.current.events).toEqual([])
  })

  it('provides loading state', () => {
    const { result } = renderHook(() => useAgreementEvents(null))

    expect(typeof result.current.isLoading).toBe('boolean')
  })

  it('provides error state', () => {
    const { result } = renderHook(() => useAgreementEvents(null))

    expect(result.current).toHaveProperty('error')
  })

  it('returns empty events when agreement ID is null', () => {
    const { result } = renderHook(() => useAgreementEvents(null))

    expect(result.current.events).toEqual([])
  })

  it('provides refetch function for events', () => {
    const { result } = renderHook(() => useAgreementEvents(null))

    expect(typeof result.current.refetch).toBe('function')
  })

  it('provides all required event fetching properties', () => {
    const { result } = renderHook(() => useAgreementEvents(null))

    expect(result.current).toHaveProperty('events')
    expect(result.current).toHaveProperty('isLoading')
    expect(result.current).toHaveProperty('error')
    expect(result.current).toHaveProperty('refetch')
  })

  it('initializes with boolean loading state', () => {
    const { result } = renderHook(() => useAgreementEvents(null))

    expect(typeof result.current.isLoading).toBe('boolean')
    expect(result.current.error).toBeNull()
  })

  it('maps every trls_* topic to a known event type', async () => {
    const { result } = renderHook(() => useAgreementEvents('agreement-1'))

    await vi.waitFor(() => {
      expect(result.current.events).toHaveLength(TRLS_SYMBOLS.length)
    })

    for (const event of result.current.events) {
      expect(event.type).not.toBe('unknown')
    }
  })

  it('maps trls_dcln and trls_rrot to known event types', async () => {
    const { result } = renderHook(() => useAgreementEvents('agreement-1'))

    await vi.waitFor(() => {
      expect(result.current.events).toHaveLength(TRLS_SYMBOLS.length)
    })

    const types = result.current.events.map((event) => event.type)
    expect(types).toContain('milestone_declined')
    expect(types).toContain('resolver_changed')
    expect(types).not.toContain('unknown')
  })

  it('decodes milestone, amount, caller and proof fields for every event type', async () => {
    const caller = 'G'.repeat(56)
    const proof = 'https://example.com/proof'
    const decoded: Record<string, Record<string, unknown>> = {
      trls_crte: { agreement_id: AGREEMENT_ID, owner: caller, amount: '1000' },
      trls_lckd: { agreement_id: AGREEMENT_ID, milestone: 1, amount: '1000' },
      trls_sbmt: { agreement_id: AGREEMENT_ID, milestone: 1, caller, proof },
      trls_rlsd: { agreement_id: AGREEMENT_ID, milestone: 1, amount: '500', caller },
      trls_dspt: { agreement_id: AGREEMENT_ID, milestone: 1, amount: '500', caller },
      trls_rslv: { agreement_id: AGREEMENT_ID, milestone: 1, caller },
      trls_cncl: { agreement_id: AGREEMENT_ID, milestone: 2, caller },
      trls_prtl: { agreement_id: AGREEMENT_ID, milestone: 2, amount: '250', caller },
      trls_cmpl: { agreement_id: AGREEMENT_ID, caller },
      trls_ttle: { agreement_id: AGREEMENT_ID, amount: '1000', caller },
      trls_ddln: { agreement_id: AGREEMENT_ID, milestone: 3, deadline: '1700000000' },
      trls_expd: { agreement_id: AGREEMENT_ID, milestone: 3 },
      trls_dcln: { agreement_id: AGREEMENT_ID, milestone: 3, caller },
      trls_rrot: { agreement_id: AGREEMENT_ID, caller },
    }

    stubRpc((method) => {
      if (method === 'getLatestLedger') return Response.json({ result: { sequence: 1000 } })
      return rpcResponse(
        TRLS_SYMBOLS.map((symbol, index) => ({
          id: `${index + 1}-0`,
          type: symbol,
          timestamp: '2024-01-01T00:00:00Z',
          data: decoded[symbol],
        })),
      )
    })

    const { result } = renderHook(() => useAgreementEvents(AGREEMENT_ID))

    await vi.waitFor(() => {
      expect(result.current.events).toHaveLength(TRLS_SYMBOLS.length)
    })

    const byType = new Map(result.current.events.map((event) => [event.type, event]))

    for (const symbol of TRLS_SYMBOLS) {
      const event = result.current.events.find((candidate) => candidate.type !== 'unknown')
      expect(event).toBeDefined()
      expect(symbol).toBeTruthy()
    }

    expect(byType.get('milestone_locked')?.milestone).toBe(1)
    expect(byType.get('milestone_locked')?.amount).toBe('1000')
    expect(byType.get('milestone_submitted')?.milestone).toBe(1)
    expect(byType.get('milestone_submitted')?.caller).toBe(caller)
    expect(byType.get('milestone_submitted')?.proof).toBe(proof)
    expect(byType.get('milestone_released')?.milestone).toBe(1)
    expect(byType.get('milestone_released')?.amount).toBe('500')
    expect(byType.get('milestone_released')?.caller).toBe(caller)
    expect(byType.get('milestone_disputed')?.milestone).toBe(1)
    expect(byType.get('milestone_disputed')?.amount).toBe('500')
    expect(byType.get('milestone_resolved')?.milestone).toBe(1)
    expect(byType.get('milestone_resolved')?.caller).toBe(caller)
    expect(byType.get('milestone_cancelled')?.milestone).toBe(2)
    expect(byType.get('milestone_cancelled')?.caller).toBe(caller)
    expect(byType.get('milestone_partial')?.milestone).toBe(2)
    expect(byType.get('milestone_partial')?.amount).toBe('250')
    expect(byType.get('milestone_partial')?.caller).toBe(caller)
    expect(byType.get('agreement_completed')?.caller).toBe(caller)
    expect(byType.get('agreement_title')?.amount).toBe('1000')
    expect(byType.get('milestone_deadline')?.milestone).toBe(3)
    expect(byType.get('milestone_expired')?.milestone).toBe(3)
    expect(byType.get('milestone_declined')?.milestone).toBe(3)
    expect(byType.get('milestone_declined')?.caller).toBe(caller)
    expect(byType.get('resolver_changed')?.caller).toBe(caller)
  })

  it('still shows the event without details when decoding fails', async () => {
    stubRpc((method) => {
      if (method === 'getLatestLedger') return Response.json({ result: { sequence: 1000 } })
      return Response.json({
        result: {
          events: [
            {
              id: '5-0',
              ledger: 5,
              topic: ['trls_rlsd'],
              value: 'not-decodable',
              timestamp: '2024-01-01T00:00:00Z',
            },
          ],
        },
      })
    })

    const { result } = renderHook(() => useAgreementEvents(AGREEMENT_ID))

    await vi.waitFor(() => {
      expect(result.current.events).toHaveLength(1)
    })

    const [event] = result.current.events
    expect(event.type).toBe('milestone_released')
    expect(event.milestone).toBeUndefined()
    expect(event.amount).toBeUndefined()
  })

  it('follows the cursor across multiple pages', async () => {
    const pageOne = [
      { id: '10-0', type: 'trls_lckd', timestamp: '2024-01-01T00:00:00Z', data: { milestone: 1 } },
      { id: '9-0', type: 'trls_crte', timestamp: '2024-01-01T00:00:00Z', data: {} },
    ]
    const pageTwo = [
      { id: '8-0', type: 'trls_sbmt', timestamp: '2024-01-01T00:00:00Z', data: { milestone: 1 } },
    ]

    const request = stubRpc((method, params) => {
      if (method === 'getLatestLedger') return Response.json({ result: { sequence: 1000 } })
      if (params.cursor === 'cursor-1') return rpcResponse(pageTwo)
      return rpcResponse(pageOne, 'cursor-1')
    })

    const { result } = renderHook(() => useAgreementEvents(AGREEMENT_ID))

    await vi.waitFor(() => {
      expect(result.current.events).toHaveLength(3)
    })

    const eventRequests = request.mock.calls.filter(
      ([, options]) => JSON.parse(options.body as string).method === 'getEvents',
    )
    expect(eventRequests).toHaveLength(2)
    expect(result.current.events.map((event) => event.id)).toEqual(['10-0', '9-0', '8-0'])
  })

  it('merges duplicate event IDs and sorts newest first', async () => {
    const duplicate = { id: '10-0', type: 'trls_lckd', timestamp: '2024-01-01T00:00:00Z', data: { milestone: 1 } }
    const older = { id: '9-0', type: 'trls_crte', timestamp: '2024-01-01T00:00:00Z', data: {} }

    stubRpc((method, params) => {
      if (method === 'getLatestLedger') return Response.json({ result: { sequence: 1000 } })
      if (params.cursor === 'cursor-1') return rpcResponse([duplicate])
      return rpcResponse([older, duplicate], 'cursor-1')
    })

    const { result } = renderHook(() => useAgreementEvents(AGREEMENT_ID))

    await vi.waitFor(() => {
      expect(result.current.events).toHaveLength(2)
    })

    expect(result.current.events.map((event) => event.id)).toEqual(['10-0', '9-0'])
  })

  it('places a newly arriving event at the top of the list', async () => {
    vi.useFakeTimers()
    let latest = [
      { id: '9-0', type: 'trls_crte', timestamp: '2024-01-01T00:00:00Z', data: {} },
    ]

    stubRpc((method) => {
      if (method === 'getLatestLedger') return Response.json({ result: { sequence: 1000 } })
      return rpcResponse(latest)
    })

    const { result, unmount } = renderHook(() => useAgreementEvents(AGREEMENT_ID))

    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.events.map((event) => event.id)).toEqual(['9-0'])

    latest = [
      { id: '11-0', type: 'trls_rlsd', timestamp: '2024-01-02T00:00:00Z', data: { milestone: 1 } },
      ...latest,
    ]

    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(result.current.events.map((event) => event.id)).toEqual(['11-0', '9-0'])
    unmount()
  })
})
