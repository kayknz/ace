'use client';

import React, { memo, useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Minimal structural view of the hast nodes react-markdown hands to component
 * overrides. Only the fields used here are modelled, so `@types/hast` does not
 * have to become a direct dependency.
 */
interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

function collectText(nodes: HastNode[] | undefined): string {
  if (!nodes) return '';
  return nodes
    .map((node) => (node.type === 'text' ? (node.value ?? '') : collectText(node.children)))
    .join('');
}

function readFencedCode(node: HastNode | undefined): { language: string; code: string } {
  const codeNode = node?.children?.find((child) => child.type === 'element' && child.tagName === 'code');
  const classNames = codeNode?.properties?.className;
  const languageClass = Array.isArray(classNames)
    ? classNames.find((name): name is string => typeof name === 'string' && name.startsWith('language-'))
    : undefined;

  return {
    language: languageClass?.slice('language-'.length) || 'text',
    code: collectText(codeNode?.children).replace(/\n$/, ''),
  };
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const handleCopy = async () => {
    try {
      // Unavailable outside secure contexts (plain-HTTP origins).
      if (!navigator.clipboard) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    } finally {
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => {
        setCopied(false);
        setCopyFailed(false);
      }, 2000);
    }
  };

  return (
    <div className="relative my-6 rounded-lg border border-slate-300 dark:border-slate-800 bg-slate-100 dark:bg-[#0b0f19] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-300 dark:border-slate-800 bg-slate-200/60 dark:bg-[#0d1321]">
        <span className="text-xs font-mono text-slate-600 dark:text-slate-400 lowercase">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy ${language} code block`}
          className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors duration-150 active:scale-95"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'Copied' : copyFailed ? 'Copy failed' : 'Copy'}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto font-mono text-sm leading-relaxed text-slate-800 dark:text-indigo-200 selection:bg-indigo-500/30">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const MarkdownRendererComponent = ({ content }: { content: string }) => {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ children }) => <p className="mb-4 last:mb-0 leading-relaxed">{children}</p>,

        ul: ({ children }) => <ul className="list-disc pl-6 mb-4 space-y-1">{children}</ul>,
        ol: ({ children }) => <ol className="list-decimal pl-6 mb-4 space-y-1">{children}</ol>,
        li: ({ children }) => <li className="marker:text-indigo-500 dark:marker:text-indigo-400">{children}</li>,

        h1: ({ children }) => (
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mb-4 mt-6 first:mt-0">{children}</h1>
        ),
        h2: ({ children }) => (
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white mb-3 mt-5 first:mt-0">{children}</h2>
        ),
        h3: ({ children }) => (
          <h3 className="text-lg font-medium tracking-tight text-slate-900 dark:text-white mb-2 mt-4 first:mt-0">{children}</h3>
        ),

        strong: ({ children }) => <strong className="font-semibold text-slate-900 dark:text-white">{children}</strong>,

        blockquote: ({ children }) => (
          <blockquote className="border-l-2 border-indigo-400/60 pl-4 my-4 italic text-slate-600 dark:text-slate-400">
            {children}
          </blockquote>
        ),

        hr: () => <hr className="my-6 border-slate-300 dark:border-slate-800" />,

        a: ({ href, children }) => (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-600 dark:text-cyan-400 hover:underline font-medium"
          >
            {children}
          </a>
        ),

        // remark-gfm tables
        table: ({ children }) => (
          <div className="my-4 overflow-x-auto rounded-lg border border-slate-300 dark:border-slate-800">
            <table className="w-full text-sm border-collapse">{children}</table>
          </div>
        ),
        thead: ({ children }) => <thead className="bg-slate-100 dark:bg-slate-900/80">{children}</thead>,
        tr: ({ children }) => <tr className="border-b border-slate-200 dark:border-slate-800 last:border-0">{children}</tr>,
        th: ({ children }) => <th className="px-3 py-2 text-left font-semibold">{children}</th>,
        td: ({ children }) => <td className="px-3 py-2 align-top">{children}</td>,

        // Fenced code blocks are always `pre > code`, so the block chrome lives
        // on `pre`. react-markdown v9 removed the `inline` prop that used to be
        // passed to `code`, which made language-less fences render inline.
        pre: ({ node }) => {
          const { language, code } = readFencedCode(node as HastNode | undefined);
          return <CodeBlock language={language} code={code} />;
        },

        code: ({ children }) => (
          <code className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 font-mono text-[0.85em]">
            {children}
          </code>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
};

// Memoizing prevents unnecessary recalculations during real-time token streams
export const MarkdownRenderer = memo(MarkdownRendererComponent);
