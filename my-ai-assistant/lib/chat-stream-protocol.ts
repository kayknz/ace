export function encodeTextChunk(text: string) {
  return `0:${JSON.stringify(text)}\n`;
}

export function* decodeTextChunks(lines: Iterable<string>) {
  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine.startsWith('0:')) continue;

    try {
      yield JSON.parse(trimmedLine.slice(2)) as string;
    } catch (error) {
      console.error(error);
    }
  }
}
