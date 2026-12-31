import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import PublicFersCalculator from '../PublicFersCalculator';

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('PublicFersCalculator', () => {
  it('prices a deferred retirement on the service actually worked', () => {
    render(<MemoryRouter><PublicFersCalculator /></MemoryRouter>);
    type('Current age', '45');
    type('Years of service (so far)', '15');
    type('High-3 average salary', '100000');
    type('Planned retirement age', '62');
    // Working to 62: 32 years at 1.1%.
    expect(screen.getByText('$35,200')).toBeInTheDocument();

    type(/Age you leave federal service/, '45');
    expect(screen.getByText('$15,000')).toBeInTheDocument();
    expect(screen.getByText(/you leave at 45 and the pension starts at 62/)).toBeInTheDocument();
  });

  it('shows no supplement at 60 with 20 years when service ended at 45', () => {
    render(<MemoryRouter><PublicFersCalculator /></MemoryRouter>);
    type(/Estimated Social Security at 62/, '2000');
    expect(screen.getByText(/\/mo$/)).toBeInTheDocument();
    type(/Age you leave federal service/, '45');
    expect(screen.getByText('Not payable on a deferred or postponed retirement.')).toBeInTheDocument();
  });
});
