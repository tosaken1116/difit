import type { Comment } from '../types/diff';

export function formatCommentPrompt(
  file: string,
  line: number | number[],
  body: string,
  replies?: string[],
): string {
  const lineInfo =
    typeof line === 'number' ? `L${line}`
    : Array.isArray(line) ? `L${line[0]}-L${line[1]}`
    : '';

  // Handle undefined or null file paths
  const filePath = file || '<unknown file>';

  let result = `${filePath}:${lineInfo}\n${body}`;

  if (replies && replies.length > 0) {
    for (const reply of replies) {
      result += `\n  [Reply] ${reply}`;
    }
  }

  return result;
}

export function formatAllCommentsPrompt(
  comments: Comment[],
  repliesMap?: Map<string, string[]>,
): string {
  if (comments.length === 0) return '';

  const prompts = comments.map((comment) => {
    const replies = repliesMap?.get(comment.id);
    return formatCommentPrompt(comment.file, comment.line, comment.body, replies);
  });

  return prompts.join('\n=====\n');
}

export function formatCommentsOutput(comments: Comment[]): string {
  // Separate top-level comments and replies
  const topLevel = comments.filter((c) => !c.parentId);
  const repliesMap = new Map<string, string[]>();
  comments
    .filter((c) => c.parentId)
    .forEach((reply) => {
      const pid = reply.parentId ?? '';
      const existing = repliesMap.get(pid) || [];
      existing.push(reply.body);
      repliesMap.set(pid, existing);
    });

  const allPrompts = formatAllCommentsPrompt(topLevel, repliesMap);

  return [
    '\n📝 Comments from review session:',
    '='.repeat(50),
    allPrompts,
    '='.repeat(50),
    `Total comments: ${topLevel.length}\n`,
  ].join('\n');
}
