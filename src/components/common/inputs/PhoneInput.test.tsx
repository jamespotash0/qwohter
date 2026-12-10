import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PhoneInput } from './PhoneInput';

describe('PhoneInput', () => {
  it('formats for the US by default and reports the country code', () => {
    const onChange = vi.fn();
    render(<PhoneInput id="p" value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '8135550142' } });
    expect(screen.getByRole('textbox')).toHaveValue('(813) 555-0142');
    expect(onChange).toHaveBeenLastCalledWith('+18135550142');
  });

  it('reformats when the country changes', () => {
    const onChange = vi.fn();
    render(<PhoneInput id="p" value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '02012345678' } });
    fireEvent.change(screen.getByLabelText('Country code'), { target: { value: 'GB' } });
    expect(screen.getByRole('textbox')).toHaveValue('020 1234 5678');
    expect(onChange).toHaveBeenLastCalledWith('+442012345678');
  });

  it('opens a saved number in its own country', () => {
    render(<PhoneInput id="p" value="+44 20 1234 5678" onChange={vi.fn()} />);
    expect(screen.getByLabelText('Country code')).toHaveValue('GB');
    expect(screen.getByRole('textbox')).toHaveValue('020 1234 5678');
  });
});
