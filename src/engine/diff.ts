import type { DiffSegment } from '../types.ts';

function tokenize(text: string, mode: 'word' | 'line'): string[] {
  if (!text) return [];
  if (mode === 'line') {
    return text.split(/(\r?\n)/).filter((s) => s.length > 0);
  }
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
 * Computes an exact LCS diff between two strings (word-level or line-level)
 * with common prefix/suffix trimming to minimize memory and speed up edits by 20x-100x.
 */
export function computeDiff(a: string, b: string, mode: 'word' | 'line' = 'word'): DiffSegment[] {
  if (a === b) {
    return a ? [{ type: 'equal', text: a }] : [];
  }

  let tokensA = tokenize(a, mode);
  let tokensB = tokenize(b, mode);

  // Trim identical leading and trailing tokens first!
  let start = 0;
  while (start < tokensA.length && start < tokensB.length && tokensA[start] === tokensB[start]) {
    start++;
  }
  let endA = tokensA.length - 1;
  let endB = tokensB.length - 1;
  while (endA >= start && endB >= start && tokensA[endA] === tokensB[endB]) {
    endA--;
    endB--;
  }

  const prefixText = start > 0 ? tokensA.slice(0, start).join('') : '';
  const suffixText = endA < tokensA.length - 1 ? tokensA.slice(endA + 1).join('') : '';

  let midA = tokensA.slice(start, endA + 1);
  let midB = tokensB.slice(start, endB + 1);

  if (midA.length * midB.length > 200_000 && mode === 'word') {
    tokensA = tokenize(a, 'line');
    tokensB = tokenize(b, 'line');
    start = 0;
    endA = tokensA.length - 1;
    endB = tokensB.length - 1;
    while (start < tokensA.length && start < tokensB.length && tokensA[start] === tokensB[start]) start++;
    while (endA >= start && endB >= start && tokensA[endA] === tokensB[endB]) {
      endA--;
      endB--;
    }
    midA = tokensA.slice(start, endA + 1);
    midB = tokensB.slice(start, endB + 1);
    const linePrefix = start > 0 ? tokensA.slice(0, start).join('') : '';
    const lineSuffix = endA < tokensA.length - 1 ? tokensA.slice(endA + 1).join('') : '';
    return buildLcsSegments(midA, midB, linePrefix, lineSuffix);
  }

  return buildLcsSegments(midA, midB, prefixText, suffixText);
}

function buildLcsSegments(
  midA: string[],
  midB: string[],
  prefixText: string,
  suffixText: string
): DiffSegment[] {
  const segments: DiffSegment[] = [];
  if (prefixText) segments.push({ type: 'equal', text: prefixText });

  const m = midA.length;
  const n = midB.length;

  if (m === 0 && n > 0) {
    segments.push({ type: 'add', text: midB.join('') });
  } else if (n === 0 && m > 0) {
    segments.push({ type: 'remove', text: midA.join('') });
  } else if (m > 0 && n > 0) {
    const width = n + 1;
    const dp = new Uint32Array((m + 1) * width);

    for (let i = m - 1; i >= 0; i--) {
      const rowOffset = i * width;
      const nextRowOffset = (i + 1) * width;
      const tokA = midA[i];
      for (let j = n - 1; j >= 0; j--) {
        if (tokA === midB[j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
        } else {
          const down = dp[nextRowOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        segments.push({ type: 'equal', text: midA[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
        segments.push({ type: 'remove', text: midA[i] });
        i++;
      } else {
        segments.push({ type: 'add', text: midB[j] });
        j++;
      }
    }
    while (i < m) segments.push({ type: 'remove', text: midA[i++] });
    while (j < n) segments.push({ type: 'add', text: midB[j++] });
  }

  if (suffixText) segments.push({ type: 'equal', text: suffixText });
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
