export function logApiError(context: string, error: unknown) {
  console.error(context, error);
}

export function createJsonErrorResponse(error: string, status = 500) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
