import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Page from '@/app/page';

vi.mock('@/components/chat-interface', () => ({
  default: () => <div data-testid="chat-interface" />,
}));

describe('app/page', () => {
  it('renders the chat interface inside a full-viewport main element', () => {
    render(<Page />);

    const main = screen.getByRole('main');
    expect(main).toContainElement(screen.getByTestId('chat-interface'));
    expect(main).toHaveClass('h-screen', 'w-screen', 'overflow-hidden');
  });
});
