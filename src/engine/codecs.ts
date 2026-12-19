import type { EvalSuite, TestCase } from '../types.ts';

/**
 * Clean, zero-dependency YAML serializer tailored for Git-friendly PromptBench suites.
 */
function formatYamlScalar(val: unknown, indent: number): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  const str = String(val);
  if (str.includes('\n')) {
    const pad = ' '.repeat(indent + 2);
    return `|\n${str
      .split('\n')
      .map((line) => `${pad}${line}`)
      .join('\n')}`;
  }
  if (
    str === '' ||
    /^[\s]|[\s]$/.test(str) ||
    /[:#[\]{}&*!|>'"%@`?]/.test(str) ||
    /^(true|false|null|yes|no|-?\d+(\.\d+)?)$/i.test(str)
  ) {
    return JSON.stringify(str);
  }
  return str;
}

export function toYaml(value: unknown, indent = 0): string {
  const pad = ' '.repeat(indent);

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
          const entries = Object.entries(item as Record<string, unknown>).filter(
            ([, v]) => v !== undefined
          );
          if (entries.length === 0) return `${pad}- {}`;
          const [firstK, firstV] = entries[0];
          const firstRendered = renderYamlEntry(firstK, firstV, indent + 2);
          const rest = entries
            .slice(1)
            .map(([k, v]) => `${' '.repeat(indent + 2)}${renderYamlEntry(k, v, indent + 2)}`)
            .join('\n');
          return rest ? `${pad}- ${firstRendered}\n${rest}` : `${pad}- ${firstRendered}`;
        }
        return `${pad}- ${formatYamlScalar(item, indent + 2)}`;
      })
      .join('\n');
  }

  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return '{}';
    return entries.map(([k, v]) => `${pad}${renderYamlEntry(k, v, indent)}`).join('\n');
  }

  return `${pad}${formatYamlScalar(value, indent)}`;
}

function renderYamlEntry(key: string, val: unknown, indent: number): string {
  const safeKey = /^[a-zA-Z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
  if (val !== null && typeof val === 'object') {
    if (Array.isArray(val) && val.length === 0) return `${safeKey}: []`;
    if (!Array.isArray(val) && Object.keys(val as object).length === 0) return `${safeKey}: {}`;
    return `${safeKey}:\n${toYaml(val, indent + 2)}`;
  }
  return `${safeKey}: ${formatYamlScalar(val, indent)}`;
}

/**
 * Parses JSON or clean PromptBench YAML subset into an EvalSuite object.
 */
export function parseSuiteText(raw: string): EvalSuite {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed) as EvalSuite;
  }
  return parseSimpleYaml(trimmed) as EvalSuite;
}

function parseYamlValue(raw: string): unknown {
  const v = raw.trim();
  if (v === '' || v === 'null' || v === '~') return null;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === '[]') return [];
  if (v === '{}') return {};
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith('[') && v.endsWith(']'))) {
    try {
      return JSON.parse(v);
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

export function parseSimpleYaml(text: string): unknown {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  function skipEmpty() {
    while (i < lines.length && (lines[i].trim() === '' || lines[i].trim().startsWith('#'))) {
      i++;
    }
  }

  function getIndent(line: string): number {
    let n = 0;
    while (n < line.length && line[n] === ' ') n++;
    return n;
  }

  function parseBlock(minIndent: number): unknown {
    skipEmpty();
    if (i >= lines.length) return null;
    const baseIndent = getIndent(lines[i]);
    if (baseIndent < minIndent) return null;

    if (lines[i].slice(baseIndent).startsWith('- ')) {
      const arr: unknown[] = [];
      while (i < lines.length) {
        skipEmpty();
        if (i >= lines.length) break;
        const ind = getIndent(lines[i]);
        if (ind < baseIndent) break;
        if (ind > baseIndent || !lines[i].slice(ind).startsWith('- ')) break;

        const afterDash = lines[i].slice(ind + 2);
        const colonIdx = findKeyColon(afterDash);
        if (colonIdx !== -1) {
          const obj: Record<string, unknown> = {};
          const key = unquoteKey(afterDash.slice(0, colonIdx).trim());
          const rest = afterDash.slice(colonIdx + 1).trim();
          i++;
          obj[key] = resolveFieldValue(rest, ind + 2);
          parseObjectEntries(obj, ind + 2);
          arr.push(obj);
        } else if (afterDash.trim() === '') {
          i++;
          arr.push(parseBlock(ind + 2));
        } else {
          i++;
          arr.push(parseYamlValue(afterDash));
        }
      }
      return arr;
    }

    const obj: Record<string, unknown> = {};
    parseObjectEntries(obj, baseIndent);
    return obj;
  }

  function findKeyColon(s: string): number {
    let inQuotes = false;
    let quoteChar = '';
    for (let k = 0; k < s.length; k++) {
      const ch = s[k];
      if (inQuotes) {
        if (ch === quoteChar && s[k - 1] !== '\\') inQuotes = false;
      } else if (ch === '"' || ch === "'") {
        inQuotes = true;
        quoteChar = ch;
      } else if (ch === ':' && (k + 1 === s.length || s[k + 1] === ' ')) {
        return k;
      }
    }
    return -1;
  }

  function unquoteKey(k: string): string {
    if ((k.startsWith('"') && k.endsWith('"')) || (k.startsWith("'") && k.endsWith("'"))) {
      return k.slice(1, -1);
    }
    return k;
  }

  function resolveFieldValue(rest: string, parentIndent: number): unknown {
    if (rest === '|' || rest === '|-') {
      const blockLines: string[] = [];
      let blockIndent = -1;
      while (i < lines.length) {
        const line = lines[i];
        if (line.trim() === '') {
          blockLines.push('');
          i++;
          continue;
        }
        const ind = getIndent(line);
        if (ind <= parentIndent) break;
        if (blockIndent === -1) blockIndent = ind;
        blockLines.push(line.slice(Math.min(blockIndent, ind)));
        i++;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
        blockLines.pop();
      }
      return blockLines.join('\n');
    }
    if (rest === '') {
      return parseBlock(parentIndent + 1);
    }
    return parseYamlValue(rest);
  }

  function parseObjectEntries(obj: Record<string, unknown>, expectedIndent: number) {
    while (i < lines.length) {
      skipEmpty();
      if (i >= lines.length) break;
      const ind = getIndent(lines[i]);
      if (ind < expectedIndent) break;
      if (ind > expectedIndent) break;
      const content = lines[i].slice(ind);
      if (content.startsWith('- ')) break;
      const colonIdx = findKeyColon(content);
      if (colonIdx === -1) {
        i++;
        continue;
      }
      const key = unquoteKey(content.slice(0, colonIdx).trim());
      const rest = content.slice(colonIdx + 1).trim();
      i++;
      obj[key] = resolveFieldValue(rest, ind);
    }
  }

  return parseBlock(0);
}

/**
 * RFC-4180 compliant CSV parser to import spreadsheet test cases directly into PromptBench.
 * Special columns: `name`, `tags` (semicolon/pipe separated), `reference` / `expected` -> mapped cleanly;
 * all other columns become `{{variable}}` keys!
 */
export function parseCsvToTestCases(csvText: string): TestCase[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const normalized = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"' && normalized[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());

  return rows.slice(1).map((cols, idx) => {
    const variables: Record<string, string> = {};
    let name = `CSV Case #${idx + 1}`;
    let tags: string[] = ['csv'];
    let referenceOutput: string | undefined;
    const assertions: TestCase['assertions'] = [];

    headers.forEach((h, ci) => {
      const val = (cols[ci] ?? '').trim();
      const lower = h.toLowerCase();
      if (lower === 'name' || lower === 'case') {
        if (val) name = val;
      } else if (lower === 'tags') {
        if (val) tags = val.split(/[;|]/).map((s) => s.trim()).filter(Boolean);
      } else if (lower === 'reference' || lower === 'referenceoutput' || lower === 'expected') {
        if (val) referenceOutput = val;
      } else if (lower === 'must_contain' || lower === 'contains') {
        if (val) {
          assertions.push({
            id: `csv-a-${Date.now()}-${idx}-${ci}`,
            type: 'contains',
            label: `Contains "${val}"`,
            value: val,
          });
        }
      } else if (h) {
        variables[h] = val;
      }
    });

    return {
      id: `tc-csv-${Date.now()}-${idx}`,
      name,
      tags,
      variables,
      referenceOutput,
      assertions,
    };
  });
}
