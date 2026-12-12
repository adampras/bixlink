import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PinCells } from '@/components/PinCells';

describe('PinCells', () => {
  it('keeps only digits and at most six of them', () => {
    const onChange = vi.fn();
    render(<PinCells label="New PIN" value="" onChange={onChange}/>);
    fireEvent.change(screen.getByLabelText('New PIN'), { target: { value: '12a 34-5678' } });
    expect(onChange).toHaveBeenCalledWith('123456');
  });
});
