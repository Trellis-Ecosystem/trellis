import { renderHook, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useMilestoneDeadline } from './useMilestoneDeadline'
import * as useContractReadModule from './useContractRead'
import { nativeToScVal, scValToNative } from '@stellar/stellar-sdk'

vi.mock('./useContractRead')

const mockUseContractRead = vi.mocked(useContractReadModule.useContractRead)

describe('useMilestoneDeadline', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('returns null deadline when no data is available', () => {
    mockUseContractRead.mockReturnValue({
      data: null,
      status: 'idle',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.deadline).toBeNull()
    expect(result.current.isPastDeadline).toBe(false)
  })

  it('returns null deadline when enabled is false', () => {
    const mockDeadline = nativeToScVal(1700000000, { type: 'u64' })
    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, false),
    )

    expect(result.current.deadline).toBeNull()
    expect(result.current.isPastDeadline).toBe(false)
  })

  it('parses deadline from ScVal as number', () => {
    const deadlineTimestamp = 1700000000
    const mockDeadline = nativeToScVal(deadlineTimestamp, { type: 'u64' })

    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.deadline).toBe(deadlineTimestamp)
  })

  it('parses deadline from ScVal as bigint', () => {
    const deadlineTimestamp = BigInt(1700000000)
    const mockDeadline = nativeToScVal(deadlineTimestamp, { type: 'u64' })

    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.deadline).toBe(Number(deadlineTimestamp))
  })

  it('returns null for malformed ScVal data', () => {
    const malformedData = nativeToScVal('not-a-number', { type: 'string' })

    mockUseContractRead.mockReturnValue({
      data: malformedData,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.deadline).toBeNull()
  })

  it('detects future deadline correctly', () => {
    const futureTimestamp = Math.floor(Date.now() / 1000) + 3600 // 1 hour in future
    const mockDeadline = nativeToScVal(futureTimestamp, { type: 'u64' })

    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.deadline).toBe(futureTimestamp)
    expect(result.current.isPastDeadline).toBe(false)
  })

  it('detects past deadline correctly', () => {
    const pastTimestamp = Math.floor(Date.now() / 1000) - 3600 // 1 hour in past
    const mockDeadline = nativeToScVal(pastTimestamp, { type: 'u64' })

    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.deadline).toBe(pastTimestamp)
    expect(result.current.isPastDeadline).toBe(true)
  })

  it('updates now every second when deadline is set', async () => {
    const futureTimestamp = Math.floor(Date.now() / 1000) + 10
    const mockDeadline = nativeToScVal(futureTimestamp, { type: 'u64' })

    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    const initialNow = result.current.now

    vi.advanceTimersByTime(1000)
    await waitFor(() => {
      expect(result.current.now).toBe(initialNow + 1)
    })

    vi.advanceTimersByTime(1000)
    await waitFor(() => {
      expect(result.current.now).toBe(initialNow + 2)
    })
  })

  it('does not start timer when deadline is null', () => {
    mockUseContractRead.mockReturnValue({
      data: null,
      status: 'idle',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    const initialNow = result.current.now

    vi.advanceTimersByTime(2000)

    expect(result.current.now).toBe(initialNow)
  })

  it('transitions from future to past as time progresses', async () => {
    // Set deadline to 2 seconds in the future
    const futureTimestamp = Math.floor(Date.now() / 1000) + 2
    const mockDeadline = nativeToScVal(futureTimestamp, { type: 'u64' })

    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.isPastDeadline).toBe(false)

    // Advance time past the deadline
    vi.advanceTimersByTime(3000)

    await waitFor(() => {
      expect(result.current.isPastDeadline).toBe(true)
    })
  })

  it('calls useContractRead with correct arguments', () => {
    const agreementId = 'a'.repeat(64)
    const milestoneId = 5

    mockUseContractRead.mockReturnValue({
      data: null,
      status: 'idle',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    renderHook(() => useMilestoneDeadline(agreementId, milestoneId, true))

    expect(mockUseContractRead).toHaveBeenCalledWith(
      'get_milestone_deadline',
      expect.any(Array),
      true,
    )

    // Verify the args contain the agreement ID and milestone ID
    const callArgs = mockUseContractRead.mock.calls[0][1]
    expect(callArgs).toHaveLength(2)
  })

  it('does not call useContractRead with enabled=true when milestoneId is undefined', () => {
    mockUseContractRead.mockReturnValue({
      data: null,
      status: 'idle',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    renderHook(() => useMilestoneDeadline('a'.repeat(64), undefined, true))

    expect(mockUseContractRead).toHaveBeenCalledWith(
      'get_milestone_deadline',
      [],
      false,
    )
  })

  it('exposes refetch function from useContractRead', () => {
    const mockRefetch = vi.fn()
    mockUseContractRead.mockReturnValue({
      data: null,
      status: 'idle',
      loading: false,
      error: null,
      errorKind: null,
      refetch: mockRefetch,
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.refetch).toBe(mockRefetch)
  })

  it('handles exception during scValToNative gracefully', () => {
    // Mock a ScVal that throws when parsed
    const badScVal = { toXDR: () => 'bad-data' }

    mockUseContractRead.mockReturnValue({
      // @ts-expect-error - Intentionally passing invalid data
      data: badScVal,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    expect(result.current.deadline).toBeNull()
  })

  it('handles boundary case where now equals deadline', () => {
    const deadlineTimestamp = Math.floor(Date.now() / 1000)
    const mockDeadline = nativeToScVal(deadlineTimestamp, { type: 'u64' })

    mockUseContractRead.mockReturnValue({
      data: mockDeadline,
      status: 'success',
      loading: false,
      error: null,
      errorKind: null,
      refetch: vi.fn(),
    })

    const { result } = renderHook(() =>
      useMilestoneDeadline('a'.repeat(64), 1, true),
    )

    // When now === deadline, it's not past yet (must be strictly greater)
    expect(result.current.isPastDeadline).toBe(false)
  })
})
