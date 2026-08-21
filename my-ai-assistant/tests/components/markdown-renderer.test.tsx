import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MarkdownRenderer } from '@/components/markdown-renderer';

describe('MarkdownRenderer', () => {
  it('renders paragraphs as styled text', () => {
    render(<MarkdownRenderer content="just a paragraph" />);

    const paragraph = screen.getByText('just a paragraph');
    expect(paragraph.tagName).toBe('P');
    expect(paragraph).toHaveClass('text-slate-200');
  });

  it('renders the three supported heading levels', () => {
    render(<MarkdownRenderer content={'# One\n\n## Two\n\n### Three'} />);

    expect(screen.getByRole('heading', { level: 1, name: 'One' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Two' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Three' })).toBeInTheDocument();
  });

  it('renders bullet and ordered lists', () => {
    const { container } = render(<MarkdownRenderer content={'- a\n- b\n\n1. first\n2. second'} />);

    expect(container.querySelector('ul')).toHaveClass('list-disc');
    expect(container.querySelector('ol')).toHaveClass('list-decimal');
    expect(container.querySelectorAll('li')).toHaveLength(4);
  });

  it('opens links safely in a new tab', () => {
    render(<MarkdownRenderer content="[docs](https://example.com)" />);

    const link = screen.getByRole('link', { name: 'docs' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('renders inline code without a copy button', () => {
    render(<MarkdownRenderer content="use `const x = 1` here" />);

    expect(screen.getByText('const x = 1').tagName).toBe('CODE');
    expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
  });

  it('renders a fenced code block with its language label and copy button', () => {
    render(<MarkdownRenderer content={'```ts\nconst x = 1;\n```'} />);

    expect(screen.getByText('ts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByText('const x = 1;')).toBeInTheDocument();
  });

  it('copies the code block contents without the trailing newline', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(<MarkdownRenderer content={'```js\nconsole.log(1);\n```'} />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith('console.log(1);');
  });

  it('renders GitHub-flavored markdown tables via remark-gfm', () => {
    render(<MarkdownRenderer content={'| a | b |\n| - | - |\n| 1 | 2 |'} />);

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'a' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '2' })).toBeInTheDocument();
  });

  it('renders nothing for empty content', () => {
    const { container } = render(<MarkdownRenderer content="" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('is memoized so identical content does not re-render', () => {
    const { container, rerender } = render(<MarkdownRenderer content="stable" />);
    const before = container.querySelector('p');

    rerender(<MarkdownRenderer content="stable" />);

    expect(container.querySelector('p')).toBe(before);
  });
});
