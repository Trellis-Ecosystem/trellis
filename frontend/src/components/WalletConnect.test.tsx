import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import WalletConnect from './WalletConnect'
import * as WalletContext from '../context/WalletContext'

// Mock the WalletContext
vi.mock('../context/WalletContext', async () => {
  const actual = await vi.importActual<typeof WalletContext>('../context/WalletContext')
  return {
    ...actual,
    useWallet: vi.fn(),
  }
})

const mockUseWallet = vi.mocked(WalletContext.useWallet)

describe('<WalletConnect />', () => {
  const defaultWalletState = {
    status: 'disconnected' as const,
    publicKey: null,
    wrongNetwork: false,
    connecting: false,
    error: null,
    connected: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
    recheckInstall: vi.fn(),
    clearError: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows detecting state while checking for wallet', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'detecting',
    })

    render(<WalletConnect />)

    expect(screen.getByText(/checking wallet/i)).toBeInTheDocument()
  })

  it('shows install button when wallet is unavailable', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'unavailable',
    })

    render(<WalletConnect />)

    const installLink = screen.getByRole('link', { name: /install freighter/i })
    expect(installLink).toBeInTheDocument()
    expect(installLink).toHaveAttribute('href', 'https://www.freighter.app/')
    expect(installLink).toHaveAttribute('target', '_blank')
  })

  it('shows recheck button when wallet is unavailable', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'unavailable',
    })

    render(<WalletConnect />)

    expect(screen.getByRole('button', { name: /already installed/i })).toBeInTheDocument()
  })

  it('calls recheckInstall when recheck button is clicked', async () => {
    const user = userEvent.setup()
    const recheckInstall = vi.fn()

    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'unavailable',
      recheckInstall,
    })

    render(<WalletConnect />)

    await user.click(screen.getByRole('button', { name: /already installed/i }))

    expect(recheckInstall).toHaveBeenCalledTimes(1)
  })

  it('displays error message when wallet is unavailable', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'unavailable',
      error: 'Wallet detection failed',
    })

    render(<WalletConnect />)

    expect(screen.getByText('Wallet detection failed')).toBeInTheDocument()
  })

  it('shows connect button when disconnected', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'disconnected',
    })

    render(<WalletConnect />)

    expect(screen.getByRole('button', { name: /connect wallet/i })).toBeInTheDocument()
  })

  it('calls connect when connect button is clicked', async () => {
    const user = userEvent.setup()
    const connect = vi.fn()

    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'disconnected',
      connect,
    })

    render(<WalletConnect />)

    await user.click(screen.getByRole('button', { name: /connect wallet/i }))

    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('shows connecting state while connecting', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connecting',
      connecting: true,
    })

    render(<WalletConnect />)

    const button = screen.getByRole('button', { name: /connecting/i })
    expect(button).toBeInTheDocument()
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
  })

  it('displays error when connection fails', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'disconnected',
      error: 'User rejected the request',
    })

    render(<WalletConnect />)

    expect(screen.getByText('User rejected the request')).toBeInTheDocument()
  })

  it('allows clearing error message by clicking on it', async () => {
    const user = userEvent.setup()
    const clearError = vi.fn()

    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'disconnected',
      error: 'Connection failed',
      clearError,
    })

    render(<WalletConnect />)

    await user.click(screen.getByText('Connection failed'))

    expect(clearError).toHaveBeenCalledTimes(1)
  })

  it('displays truncated address when connected', () => {
    const publicKey = 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE'
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connected',
      publicKey,
      connected: true,
    })

    render(<WalletConnect />)

    // Address should be truncated: first 4 and last 4 characters
    expect(screen.getByText('GAQA...WRYE')).toBeInTheDocument()
  })

  it('shows disconnect button when connected', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connected',
      publicKey: 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE',
      connected: true,
    })

    render(<WalletConnect />)

    expect(screen.getByRole('button', { name: /disconnect/i })).toBeInTheDocument()
  })

  it('calls disconnect when disconnect button is clicked', async () => {
    const user = userEvent.setup()
    const disconnect = vi.fn()

    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connected',
      publicKey: 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE',
      connected: true,
      disconnect,
    })

    render(<WalletConnect />)

    await user.click(screen.getByRole('button', { name: /disconnect/i }))

    expect(disconnect).toHaveBeenCalledTimes(1)
  })

  it('shows wrong network warning when connected to wrong network', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connected',
      publicKey: 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE',
      wrongNetwork: true,
      connected: true,
    })

    render(<WalletConnect />)

    expect(screen.getByText(/switch to testnet/i)).toBeInTheDocument()
  })

  it('handles connected state without publicKey gracefully', () => {
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connected',
      publicKey: null,
      connected: true,
    })

    render(<WalletConnect />)

    expect(screen.getByText(/wallet key unavailable/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /disconnect wallet/i })).toBeInTheDocument()

    consoleWarnSpy.mockRestore()
  })

  it('sets correct aria attributes on connect button', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'disconnected',
    })

    render(<WalletConnect />)

    const button = screen.getByRole('button', { name: /connect wallet/i })
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  it('sets correct aria attributes on disconnect button', () => {
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connected',
      publicKey: 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE',
      connected: true,
    })

    render(<WalletConnect />)

    const button = screen.getByRole('button', { name: /disconnect wallet GAQA\.\.\.WRYE/i })
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  it('handles multiple status transitions', () => {
    const { rerender } = render(<WalletConnect />)

    // Start with detecting
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'detecting',
    })
    rerender(<WalletConnect />)
    expect(screen.getByText(/checking wallet/i)).toBeInTheDocument()

    // Move to disconnected
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'disconnected',
    })
    rerender(<WalletConnect />)
    expect(screen.getByRole('button', { name: /connect wallet/i })).toBeInTheDocument()

    // Move to connecting
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connecting',
      connecting: true,
    })
    rerender(<WalletConnect />)
    expect(screen.getByRole('button', { name: /connecting/i })).toBeDisabled()

    // Move to connected
    mockUseWallet.mockReturnValue({
      ...defaultWalletState,
      status: 'connected',
      publicKey: 'GAQAA5Z4K7FF5H66GEQXCWUBSBDZXY52B3Z5U42EB46BEOV6PC6YWRYE',
      connected: true,
    })
    rerender(<WalletConnect />)
    expect(screen.getByText('GAQA...WRYE')).toBeInTheDocument()
  })
})
