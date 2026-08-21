import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import RootLayout, { metadata } from '@/app/layout';

vi.mock('next/font/google', () => ({
  Geist: () => ({ variable: '--font-geist-sans' }),
  Geist_Mono: () => ({ variable: '--font-geist-mono' }),
}));

vi.mock('@/app/globals.css', () => ({}));

describe('app/layout', () => {
  it('exposes the workspace metadata and favicon', () => {
    expect(metadata).toEqual({
      title: 'ACE Workspace',
      description: 'Apex Coding Environment - Your personal coding assistant.',
      icons: { icon: '/favicon.svg' },
    });
  });

  it('renders children inside an html/body shell wired to both font variables', () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <p>child content</p>
      </RootLayout>,
    );

    expect(markup).toContain('<html lang="en"');
    expect(markup).toContain('--font-geist-sans');
    expect(markup).toContain('--font-geist-mono');
    expect(markup).toContain('<body class="min-h-full flex flex-col"><p>child content</p></body>');
  });
});
