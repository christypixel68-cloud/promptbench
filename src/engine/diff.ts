import type { DiffSegment } from '../types';

function tokenize(text: string, mode: 'word' | 'line'): string[] {
  if (!text) return [];
  if (mode === 'line') {
    return text.split(/(\r?\n)/).filter((s) => s.length > 0);
  }
  // Split preserving whitespace, punctuation, words, and CJK characters cleanly
  return text.match(/[\u4e00-\u9fff]|[a-zA-Z0-9_]+|\s+|[^\s\w\u4e00-\u9fff]/g) ?? [text];
}

function coalesceSegments(raw: DiffSegment[]): DiffSegment[] {
  const out: DiffSegment[] = [];
  for (const seg of raw) {
    if (!seg.text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.type === seg.type) {
      prev.text += seg.text;
    } else {
      out.push({ ...seg });
    }
  }
  return out;
}

/**
 * Computes an exact LCS diff between two strings (word-level or line-level).
 * Falls back to line mode automatically for very long texts to stay instant.
 */
export function computeDiff(a: string, b: string, mode: 'word' | 'line' = 'word'): DiffSegment[] {
  if (a === b) {
    return a ? [{ type: 'equal', text: a }] : [];
  }

  let tokensA = tokenize(a, mode);
  let tokensB = tokenize(b, mode);

  if (tokensA.length * tokensB.length > 180_000 && mode === 'word') {
    tokensA = tokenize(a, 'line');
    tokensB = tokenize(b, 'line');
  }

  const m = tokensA.length;
  const n = tokensB.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    const tokA = tokensA[i];
    for (let j = n - 1; j >= 0; j--) {
      if (tokA === tokensB[j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }

  const segments: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (tokensA[i] === tokensB[j]) {
      segments.push({ type: 'equal', text: tokensA[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      segments.push({ type: 'remove', text: tokensA[i] });
      i++;
    } else {
      segments.push({ type: 'add', text: tokensB[j] });
      j++;
    }
  }
  while (i < m) {
    segments.push({ type: 'remove', text: tokensA[i++] });
  }
  while (j < n) {
    segments.push({ type: 'add', text: tokensB[j++] });
  }

  return coalesceSegments(segments);
}

export function diffStats(segments: DiffSegment[]): { added: number; removed: number; unchanged: number } {
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const s of segments) {
    const len = s.text.trim().length;
    if (s.type === 'add') added += len;
    else if (s.type === 'remove') removed += len;
    else unchanged += len;
  }
  return { added, removed, unchanged };
}
