import { useState, useEffect, useCallback, useRef } from 'react';

import { type DiffComment, type DiffSide } from '../../types/diff';
import { formatCommentPrompt, formatAllCommentsPrompt } from '../../utils/commentFormatting';
import { storageService } from '../services/StorageService';
import { getLanguageFromPath } from '../utils/diffUtils';

export interface AddCommentParams {
  filePath: string;
  body: string;
  side: DiffSide;
  line: number | { start: number; end: number };
  codeSnapshot?: DiffComment['codeSnapshot'];
}

export interface UseDiffCommentsReturn {
  comments: DiffComment[];
  addComment: (params: AddCommentParams) => DiffComment;
  removeComment: (commentId: string) => void;
  updateComment: (commentId: string, newBody: string) => void;
  clearAllComments: () => void;
  generatePrompt: (commentId: string) => string;
  generateAllCommentsPrompt: () => string;
  addReply: (parentId: string, body: string) => DiffComment | null;
  getReplies: (parentId: string) => DiffComment[];
}

interface CliCommentResponse {
  filePath: string;
  line: number | { start: number; end: number };
  body: string;
}

export function useDiffComments(
  baseCommitish?: string,
  targetCommitish?: string,
  currentCommitHash?: string,
  branchToHash?: Map<string, string>,
  repositoryId?: string,
): UseDiffCommentsReturn {
  const [comments, setComments] = useState<DiffComment[]>([]);
  const cliFetchedRef = useRef(false);

  // Load comments from storage when commitish changes
  useEffect(() => {
    if (!baseCommitish || !targetCommitish) return;

    const loadedComments = storageService.getComments(
      baseCommitish,
      targetCommitish,
      currentCommitHash,
      branchToHash,
      repositoryId,
    );
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: sync state from external storage on prop change
    setComments((prev) => {
      // Preserve CLI comments that were fetched separately
      const cliComments = prev.filter((c) => c.author?.type === 'cli');
      return [...loadedComments, ...cliComments];
    });
  }, [baseCommitish, targetCommitish, currentCommitHash, branchToHash, repositoryId]);

  // Fetch CLI comments once on mount
  useEffect(() => {
    if (cliFetchedRef.current) return;
    cliFetchedRef.current = true;

    if (typeof fetch === 'undefined') return;

    fetch('/api/cli-comments')
      .then((res) =>
        res.ok ? (res.json() as Promise<CliCommentResponse[]>) : ([] as CliCommentResponse[]),
      )
      .then((cliComments) => {
        if (!Array.isArray(cliComments) || cliComments.length === 0) return;

        const newCliComments: DiffComment[] = cliComments.map((c) => ({
          id: crypto.randomUUID(),
          filePath: c.filePath,
          body: c.body,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          position: {
            side: 'new' as DiffSide,
            line: c.line,
          },
          author: { type: 'cli' as const },
        }));

        setComments((prev) => [...prev, ...newCliComments]);
      })
      .catch(() => {
        // Silently ignore fetch errors
      });
  }, []);

  // Save comments to storage (only non-CLI comments)
  const saveComments = useCallback(
    (newComments: DiffComment[]) => {
      if (!baseCommitish || !targetCommitish) return;

      // Only persist non-CLI comments to localStorage
      const persistableComments = newComments.filter((c) => c.author?.type !== 'cli');
      storageService.saveComments(
        baseCommitish,
        targetCommitish,
        persistableComments,
        currentCommitHash,
        branchToHash,
        repositoryId,
      );
      setComments(newComments);
    },
    [baseCommitish, targetCommitish, currentCommitHash, branchToHash, repositoryId],
  );

  const addComment = useCallback(
    (params: AddCommentParams): DiffComment => {
      const newComment: DiffComment = {
        id: crypto.randomUUID(),
        filePath: params.filePath,
        body: params.body,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        position: {
          side: params.side,
          line: params.line,
        },
        codeSnapshot: params.codeSnapshot || {
          content: '',
          language: getLanguageFromPath(params.filePath),
        },
        author: { type: 'human' },
      };

      const newComments = [...comments, newComment];
      saveComments(newComments);
      return newComment;
    },
    [comments, saveComments],
  );

  const addReply = useCallback(
    (parentId: string, body: string): DiffComment | null => {
      const parent = comments.find((c) => c.id === parentId);
      if (!parent) return null;

      const reply: DiffComment = {
        id: crypto.randomUUID(),
        filePath: parent.filePath,
        body,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        position: { ...parent.position },
        parentId,
        author: { type: 'human' },
      };

      const newComments = [...comments, reply];
      saveComments(newComments);
      return reply;
    },
    [comments, saveComments],
  );

  const getReplies = useCallback(
    (parentId: string): DiffComment[] => {
      return comments.filter((c) => c.parentId === parentId);
    },
    [comments],
  );

  const removeComment = useCallback(
    (commentId: string) => {
      // Remove the comment and all its replies (cascade delete)
      const newComments = comments.filter((c) => c.id !== commentId && c.parentId !== commentId);
      saveComments(newComments);
    },
    [comments, saveComments],
  );

  const updateComment = useCallback(
    (commentId: string, newBody: string) => {
      const newComments = comments.map((c) =>
        c.id === commentId ? { ...c, body: newBody, updatedAt: new Date().toISOString() } : c,
      );
      saveComments(newComments);
    },
    [comments, saveComments],
  );

  const clearAllComments = useCallback(() => {
    saveComments([]);
  }, [saveComments]);

  const generatePrompt = useCallback(
    (commentId: string): string => {
      const comment = comments.find((c) => c.id === commentId);
      if (!comment) return '';

      const line =
        typeof comment.position.line === 'number' ?
          comment.position.line
        : [comment.position.line.start, comment.position.line.end];

      const replies = comments.filter((c) => c.parentId === commentId).map((r) => r.body);

      return formatCommentPrompt(comment.filePath, line, comment.body, replies);
    },
    [comments],
  );

  const generateAllCommentsPrompt = useCallback((): string => {
    // Only top-level comments
    const topLevelComments = comments.filter((c) => !c.parentId);

    const transformedComments = topLevelComments.map((comment) => ({
      id: comment.id,
      file: comment.filePath,
      line:
        typeof comment.position.line === 'number' ?
          comment.position.line
        : ([comment.position.line.start, comment.position.line.end] as [number, number]),
      body: comment.body,
      timestamp: comment.createdAt,
    }));

    const repliesMap = new Map<string, string[]>();
    comments
      .filter((c) => c.parentId)
      .forEach((reply) => {
        const pid = reply.parentId ?? '';
        const existing = repliesMap.get(pid) || [];
        existing.push(reply.body);
        repliesMap.set(pid, existing);
      });

    return formatAllCommentsPrompt(transformedComments, repliesMap);
  }, [comments]);

  return {
    comments,
    addComment,
    removeComment,
    updateComment,
    clearAllComments,
    generatePrompt,
    generateAllCommentsPrompt,
    addReply,
    getReplies,
  };
}
