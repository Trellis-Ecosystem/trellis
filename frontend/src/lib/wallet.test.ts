import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  isFreighterInstalled,
  isAppAllowed,
  getPublicKey,
  getNetworkPassphrase,
  connectWallet,
  signTransaction,
  DETECTION_BUDGET_MS,
} from './wallet'

// Mock the freighter-api module
const mockFreighterApi = {
  isConnected: vi.fn(),
  isAllowed: vi.fn(),
  getAddress: vi.fn(),
  getNetworkDetails: vi.fn(),
  requestAccess: vi.fn(),
  signTransaction: vi.fn(),
}

vi.mock('@stellar/freighter-api', () => mockFreighterApi)

describe('isFreighterInstalled', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // @ts-expect-error - Mocking window property
    delete window.freighter
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('returns true immediately if freighter flag is already set', async () => {
    // @ts-expect-error - Setting mock property
    window.freighter = true

    const result = await isFreighterInstalled()

    expect(result).toBe(true)
  })

  it('returns true when isConnected resolves successfully', async () => {
    mockFreighterApi.isConnected.mockResolvedValue({ isConnected: true })

    const promise = isFreighterInstalled()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBe(true)
  })

  it('returns false when neither flag nor handshake succeeds within budget', async () => {
    mockFreighterApi.isConnected.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ isConnected: false }), 10_000)),
    )

    const promise = isFreighterInstalled()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBe(false)
  })

  it('polls for the freighter flag during detection', async () => {
    // Set flag after 200ms
    setTimeout(() => {
      // @ts-expect-error - Setting mock property
      window.freighter = true
    }, 200)

    mockFreighterApi.isConnected.mockResolvedValue({ isConnected: false })

    const promise = isFreighterInstalled()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBe(true)
  })

  it('respects the abort signal', async () => {
    mockFreighterApi.isConnected.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ isConnected: false }), 10_000)),
    )

    const controller = new AbortController()
    const promise = isFreighterInstalled(controller.signal)

    // Abort immediately
    controller.abort()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBe(false)
  })

  it('retries isConnected probe after initial failure', async () => {
    let callCount = 0
    mockFreighterApi.isConnected.mockImplementation(() => {
      callCount++
      if (callCount === 2) {
        return Promise.resolve({ isConnected: true })
      }
      return Promise.resolve({ isConnected: false })
    })

    const promise = isFreighterInstalled()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBe(true)
    expect(mockFreighterApi.isConnected).toHaveBeenCalledTimes(2)
  })

  it('returns false when detection budget expires', async () => {
    mockFreighterApi.isConnected.mockResolvedValue({ isConnected: false })

    const promise = isFreighterInstalled()

    // Advance exactly to the budget
    await vi.advanceTimersByTimeAsync(DETECTION_BUDGET_MS)

    const result = await promise

    expect(result).toBe(false)
  })
})

describe('isAppAllowed', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('returns true when user has granted access', async () => {
    mockFreighterApi.isAllowed.mockResolvedValue({ isAllowed: true })

    const result = await isAppAllowed()

    expect(result).toBe(true)
  })

  it('returns false when user has not granted access', async () => {
    mockFreighterApi.isAllowed.mockResolvedValue({ isAllowed: false })

    const result = await isAppAllowed()

    expect(result).toBe(false)
  })

  it('returns false when API returns an error', async () => {
    mockFreighterApi.isAllowed.mockResolvedValue({ error: 'Some error' })

    const result = await isAppAllowed()

    expect(result).toBe(false)
  })

  it('returns false on timeout', async () => {
    vi.useFakeTimers()
    mockFreighterApi.isAllowed.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ isAllowed: true }), 10_000)),
    )

    const promise = isAppAllowed()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBe(false)
    vi.useRealTimers()
  })
})

describe('getPublicKey', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('returns public key when available', async () => {
    const mockAddress = 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE'
    mockFreighterApi.getAddress.mockResolvedValue({ address: mockAddress })

    const result = await getPublicKey()

    expect(result).toBe(mockAddress)
  })

  it('returns null when API returns error', async () => {
    mockFreighterApi.getAddress.mockResolvedValue({ error: 'User rejected' })

    const result = await getPublicKey()

    expect(result).toBeNull()
  })

  it('returns null on timeout', async () => {
    vi.useFakeTimers()
    mockFreighterApi.getAddress.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ address: 'GABC' }), 10_000)),
    )

    const promise = getPublicKey()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBeNull()
    vi.useRealTimers()
  })

  it('returns null when address is missing', async () => {
    mockFreighterApi.getAddress.mockResolvedValue({})

    const result = await getPublicKey()

    expect(result).toBeNull()
  })
})

describe('getNetworkPassphrase', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('returns network passphrase when available', async () => {
    const mockPassphrase = 'Test SDF Network ; September 2015'
    mockFreighterApi.getNetworkDetails.mockResolvedValue({
      networkPassphrase: mockPassphrase,
    })

    const result = await getNetworkPassphrase()

    expect(result).toBe(mockPassphrase)
  })

  it('returns null when API returns error', async () => {
    mockFreighterApi.getNetworkDetails.mockResolvedValue({ error: 'Failed' })

    const result = await getNetworkPassphrase()

    expect(result).toBeNull()
  })

  it('returns null on timeout', async () => {
    vi.useFakeTimers()
    mockFreighterApi.getNetworkDetails.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ networkPassphrase: 'Test' }), 10_000),
        ),
    )

    const promise = getNetworkPassphrase()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result).toBeNull()
    vi.useRealTimers()
  })

  it('returns null when networkPassphrase is missing', async () => {
    mockFreighterApi.getNetworkDetails.mockResolvedValue({})

    const result = await getNetworkPassphrase()

    expect(result).toBeNull()
  })
})

describe('connectWallet', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('returns public key on successful connection', async () => {
    const mockAddress = 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE'
    mockFreighterApi.requestAccess.mockResolvedValue({ address: mockAddress })

    const result = await connectWallet()

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toBe(mockAddress)
    }
  })

  it('returns declined error when user rejects', async () => {
    mockFreighterApi.requestAccess.mockResolvedValue({
      error: { code: -4, message: 'User declined' },
    })

    const result = await connectWallet()

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('declined')
      expect(result.error.message).toContain('rejected')
    }
  })

  it('returns timeout error on timeout', async () => {
    vi.useFakeTimers()
    mockFreighterApi.requestAccess.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ address: 'GABC' }), 100_000)),
    )

    const promise = connectWallet()
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('timeout')
    }
    vi.useRealTimers()
  })

  it('returns unavailable error when address is missing', async () => {
    mockFreighterApi.requestAccess.mockResolvedValue({})

    const result = await connectWallet()

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
    }
  })

  it('returns unknown error for unexpected errors', async () => {
    mockFreighterApi.requestAccess.mockResolvedValue({
      error: { code: 999, message: 'Unknown error' },
    })

    const result = await connectWallet()

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unknown')
      expect(result.error.message).toContain('Unknown error')
    }
  })
})

describe('signTransaction', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('returns signed transaction XDR on success', async () => {
    const mockXdr = 'AAAAAgAAAAA...'
    const mockSignedXdr = 'AAAABgAAAAB...'
    mockFreighterApi.signTransaction.mockResolvedValue({ signedTxXdr: mockSignedXdr })

    const result = await signTransaction(mockXdr)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toBe(mockSignedXdr)
    }
  })

  it('passes options to Freighter API', async () => {
    const mockXdr = 'AAAAAgAAAAA...'
    const mockSignedXdr = 'AAAABgAAAAB...'
    const opts = {
      networkPassphrase: 'Test SDF Network ; September 2015',
      address: 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE',
    }
    mockFreighterApi.signTransaction.mockResolvedValue({ signedTxXdr: mockSignedXdr })

    await signTransaction(mockXdr, opts)

    expect(mockFreighterApi.signTransaction).toHaveBeenCalledWith(mockXdr, opts)
  })

  it('returns declined error when user rejects signing', async () => {
    const mockXdr = 'AAAAAgAAAAA...'
    mockFreighterApi.signTransaction.mockResolvedValue({
      error: { code: -4, message: 'User declined' },
    })

    const result = await signTransaction(mockXdr)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('declined')
    }
  })

  it('returns timeout error on timeout', async () => {
    vi.useFakeTimers()
    const mockXdr = 'AAAAAgAAAAA...'
    mockFreighterApi.signTransaction.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ signedTxXdr: 'ABC' }), 200_000),
        ),
    )

    const promise = signTransaction(mockXdr)
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('timeout')
    }
    vi.useRealTimers()
  })

  it('returns unknown error for API errors', async () => {
    const mockXdr = 'AAAAAgAAAAA...'
    mockFreighterApi.signTransaction.mockResolvedValue({
      error: { code: 999, message: 'Failed to sign' },
    })

    const result = await signTransaction(mockXdr)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unknown')
      expect(result.error.message).toContain('Failed to sign')
    }
  })
})
