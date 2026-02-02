export interface ParsedCliComment {
  filePath: string;
  line: number | { start: number; end: number };
  body: string;
}

/**
 * Parse a CLI comment string in the format 'filepath:line body' or 'filepath:start-end body'.
 * Examples:
 *   'src/foo.ts:42 Fix this bug'
 *   'src/foo.ts:10-20 Refactor this section'
 */
export function parseCliComment(raw: string): ParsedCliComment {
  // Match: filepath:line or filepath:start-end, followed by space and body
  const match = raw.match(/^(.+?):(\d+)(?:-(\d+))?\s+(.+)$/s);
  if (!match) {
    throw new Error(
      `Invalid comment format: "${raw}". Expected format: 'filepath:line body' or 'filepath:start-end body'`,
    );
  }

  const filePath = match[1] ?? '';
  const lineStart = parseInt(match[2] ?? '0', 10);
  const lineEnd = match[3] ? parseInt(match[3], 10) : undefined;
  const body = match[4] ?? '';

  return {
    filePath,
    line: lineEnd !== undefined ? { start: lineStart, end: lineEnd } : lineStart,
    body,
  };
}
