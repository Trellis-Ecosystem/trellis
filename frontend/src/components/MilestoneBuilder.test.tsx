import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import MilestoneBuilder, { validateMilestones, type MilestoneInput } from './MilestoneBuilder'

describe('validateMilestones', () => {
  it('returns valid for valid milestones', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '200.5', description: 'Second' },
    ]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(true)
    expect(result.errors).toEqual([undefined, undefined])
    expect(result.duplicates.size).toBe(0)
  })

  it('marks empty amounts as invalid', () => {
    const milestones: MilestoneInput[] = [
      { amount: '', description: 'First' },
      { amount: '100', description: 'Second' },
    ]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(false)
    expect(result.errors[0]).toBeUndefined()
    expect(result.errors[1]).toBeUndefined()
  })

  it('rejects negative amounts', () => {
    const milestones: MilestoneInput[] = [{ amount: '-50', description: 'Invalid' }]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(false)
    expect(result.errors[0]).toContain('positive number')
  })

  it('rejects zero amounts', () => {
    const milestones: MilestoneInput[] = [{ amount: '0', description: 'Invalid' }]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(false)
    expect(result.errors[0]).toContain('positive number')
  })

  it('rejects amounts with more than 7 decimals', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100.12345678', description: 'Too many decimals' },
    ]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(false)
    expect(result.errors[0]).toContain('up to 7 decimals')
  })

  it('accepts amounts with up to 7 decimals', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100.1234567', description: 'Valid' },
    ]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(true)
  })

  it('detects duplicate amounts', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '100.00', description: 'Second (duplicate)' },
      { amount: '200', description: 'Third' },
    ]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(false)
    expect(result.duplicates.has(0)).toBe(true)
    expect(result.duplicates.has(1)).toBe(true)
    expect(result.duplicates.has(2)).toBe(false)
  })

  it('rejects invalid number formats', () => {
    const milestones: MilestoneInput[] = [
      { amount: 'abc', description: 'Invalid' },
      { amount: '10.5.2', description: 'Invalid' },
    ]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(false)
    expect(result.errors[0]).toContain('positive number')
    expect(result.errors[1]).toContain('positive number')
  })

  it('returns invalid when milestone list is empty', () => {
    const result = validateMilestones([])

    expect(result.isValid).toBe(false)
  })

  it('handles whitespace in amount input', () => {
    const milestones: MilestoneInput[] = [{ amount: '  100  ', description: 'Trimmed' }]

    const result = validateMilestones(milestones)

    expect(result.isValid).toBe(true)
  })
})

describe('<MilestoneBuilder />', () => {
  const defaultProps = {
    milestones: [],
    onChange: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders empty state when no milestones exist', () => {
    render(<MilestoneBuilder {...defaultProps} />)

    expect(screen.getByText(/no milestones yet/i)).toBeInTheDocument()
  })

  it('renders add milestone button', () => {
    render(<MilestoneBuilder {...defaultProps} />)

    expect(screen.getByRole('button', { name: /add milestone/i })).toBeInTheDocument()
  })

  it('calls onChange with new milestone when add button is clicked', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<MilestoneBuilder {...defaultProps} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: /add milestone/i }))

    expect(onChange).toHaveBeenCalledWith([{ amount: '', description: '' }])
  })

  it('renders existing milestones', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First milestone' },
      { amount: '200', description: 'Second milestone' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    expect(screen.getByDisplayValue('100')).toBeInTheDocument()
    expect(screen.getByDisplayValue('First milestone')).toBeInTheDocument()
    expect(screen.getByDisplayValue('200')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Second milestone')).toBeInTheDocument()
  })

  it('displays milestone numbers starting from 1', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '200', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    expect(screen.getByText('#1')).toBeInTheDocument()
    expect(screen.getByText('#2')).toBeInTheDocument()
  })

  it('calls onChange when amount is edited', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const milestones: MilestoneInput[] = [{ amount: '100', description: 'First' }]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} onChange={onChange} />)

    const amountInput = screen.getByDisplayValue('100')
    await user.clear(amountInput)
    await user.type(amountInput, '150')

    expect(onChange).toHaveBeenLastCalledWith([{ amount: '150', description: 'First' }])
  })

  it('calls onChange when description is edited', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const milestones: MilestoneInput[] = [{ amount: '100', description: 'First' }]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} onChange={onChange} />)

    const descInput = screen.getByDisplayValue('First')
    await user.clear(descInput)
    await user.type(descInput, 'Updated')

    expect(onChange).toHaveBeenLastCalledWith([{ amount: '100', description: 'Updated' }])
  })

  it('removes milestone when remove button is clicked', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '200', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} onChange={onChange} />)

    const removeButtons = screen.getAllByLabelText(/remove milestone/i)
    await user.click(removeButtons[0])

    expect(onChange).toHaveBeenCalledWith([{ amount: '200', description: 'Second' }])
  })

  it('moves milestone up when up button is clicked', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '200', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} onChange={onChange} />)

    const upButtons = screen.getAllByLabelText(/move up/i)
    await user.click(upButtons[1]) // Move second item up

    expect(onChange).toHaveBeenCalledWith([
      { amount: '200', description: 'Second' },
      { amount: '100', description: 'First' },
    ])
  })

  it('moves milestone down when down button is clicked', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '200', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} onChange={onChange} />)

    const downButtons = screen.getAllByLabelText(/move down/i)
    await user.click(downButtons[0]) // Move first item down

    expect(onChange).toHaveBeenCalledWith([
      { amount: '200', description: 'Second' },
      { amount: '100', description: 'First' },
    ])
  })

  it('disables move up button for first milestone', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '200', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    const upButtons = screen.getAllByLabelText(/move up/i)
    expect(upButtons[0]).toBeDisabled()
    expect(upButtons[1]).not.toBeDisabled()
  })

  it('disables move down button for last milestone', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '200', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    const downButtons = screen.getAllByLabelText(/move down/i)
    expect(downButtons[0]).not.toBeDisabled()
    expect(downButtons[1]).toBeDisabled()
  })

  it('displays validation error for invalid amount', () => {
    const milestones: MilestoneInput[] = [{ amount: 'invalid', description: 'Test' }]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    expect(screen.getByText(/positive number with up to 7 decimals/i)).toBeInTheDocument()
  })

  it('displays duplicate warning for duplicate amounts', () => {
    const milestones: MilestoneInput[] = [
      { amount: '100', description: 'First' },
      { amount: '100', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    const warnings = screen.getAllByText(/duplicated in another milestone/i)
    expect(warnings).toHaveLength(2)
  })

  it('marks invalid input with aria-invalid', () => {
    const milestones: MilestoneInput[] = [{ amount: 'invalid', description: 'Test' }]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    const amountInput = screen.getByDisplayValue('invalid')
    expect(amountInput).toHaveAttribute('aria-invalid', 'true')
  })

  it('links input to error message with aria-describedby', () => {
    const milestones: MilestoneInput[] = [{ amount: 'invalid', description: 'Test' }]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    const amountInput = screen.getByDisplayValue('invalid')
    const errorId = amountInput.getAttribute('aria-describedby')
    expect(errorId).toBeTruthy()

    const errorMessage = document.getElementById(errorId!)
    expect(errorMessage).toHaveTextContent(/positive number/)
  })

  it('calls onValidationChange with true when milestones are valid', () => {
    const onValidationChange = vi.fn()
    const milestones: MilestoneInput[] = [{ amount: '100', description: 'Valid' }]

    render(
      <MilestoneBuilder
        {...defaultProps}
        milestones={milestones}
        onValidationChange={onValidationChange}
      />,
    )

    expect(onValidationChange).toHaveBeenCalledWith(true)
  })

  it('calls onValidationChange with false when milestones are invalid', () => {
    const onValidationChange = vi.fn()
    const milestones: MilestoneInput[] = [{ amount: 'invalid', description: 'Test' }]

    render(
      <MilestoneBuilder
        {...defaultProps}
        milestones={milestones}
        onValidationChange={onValidationChange}
      />,
    )

    expect(onValidationChange).toHaveBeenCalledWith(false)
  })

  it('updates validation state when milestones change', () => {
    const onValidationChange = vi.fn()
    const { rerender } = render(
      <MilestoneBuilder
        {...defaultProps}
        milestones={[{ amount: '100', description: 'Valid' }]}
        onValidationChange={onValidationChange}
      />,
    )

    expect(onValidationChange).toHaveBeenLastCalledWith(true)

    rerender(
      <MilestoneBuilder
        {...defaultProps}
        milestones={[{ amount: 'invalid', description: 'Invalid' }]}
        onValidationChange={onValidationChange}
      />,
    )

    expect(onValidationChange).toHaveBeenLastCalledWith(false)
  })

  it('does not show duplicate warning when amount has validation error', () => {
    const milestones: MilestoneInput[] = [
      { amount: 'invalid', description: 'First' },
      { amount: 'invalid', description: 'Second' },
    ]

    render(<MilestoneBuilder {...defaultProps} milestones={milestones} />)

    // Should show validation errors, not duplicate warnings
    expect(screen.getAllByText(/positive number/i)).toHaveLength(2)
    expect(screen.queryByText(/duplicated/i)).not.toBeInTheDocument()
  })

  it('handles multiple milestone operations in sequence', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<MilestoneBuilder {...defaultProps} onChange={onChange} />)

    // Add first milestone
    await user.click(screen.getByRole('button', { name: /add milestone/i }))
    expect(onChange).toHaveBeenLastCalledWith([{ amount: '', description: '' }])

    // Re-render with the new milestone
    const { rerender } = render(
      <MilestoneBuilder
        {...defaultProps}
        milestones={[{ amount: '', description: '' }]}
        onChange={onChange}
      />,
    )

    // Edit it
    const amountInput = screen.getByPlaceholderText('100')
    await user.type(amountInput, '150')

    expect(onChange).toHaveBeenLastCalledWith([{ amount: '150', description: '' }])
  })
})
