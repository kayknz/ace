// TEST-ONLY (not part of the PR): redirects Google Generative Language API calls
// to a local mock so the real route handlers can be exercised without a real key.
export async function register() {
  const target = process.env.MOCK_GEMINI_ORIGIN;
  if (!target) return;
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://generativelanguage.googleapis.com')) {
      const rewritten = url.replace('https://generativelanguage.googleapis.com', target);
      console.log('[mock-redirect]', rewritten);
      if (typeof input === 'string' || input instanceof URL) return realFetch(rewritten, init);
      return realFetch(new Request(rewritten, input), init);
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
}
