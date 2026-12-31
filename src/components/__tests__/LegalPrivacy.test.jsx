import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LegalPrivacy from '../LegalPrivacy';

describe('LegalPrivacy', () => {
  it('names every service that receives user data', () => {
    render(<LegalPrivacy />);
    const processors = screen.getByRole('heading', { name: 'Third-party processors' });
    const list = processors.parentElement.textContent.slice(
      processors.parentElement.textContent.indexOf('Third-party processors')
    );
    for (const name of ['Supabase', 'Beehiiv', 'PostHog', 'Sentry', 'Stripe']) expect(list).toContain(name);
  });

  it('does not call usage analytics anonymous', () => {
    const { container } = render(<LegalPrivacy />);
    expect(container.textContent).not.toMatch(/anonymous usage/i);
    expect(container.textContent).toContain('this data is not anonymous');
  });
});
