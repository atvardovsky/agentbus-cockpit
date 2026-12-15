export interface ResponseDetail {
  kind: string;
  title: string;
  content: string;
}

const DETAILS_FENCE = '```agentbus-details';
const CITATIONS_START = '<oai-mem-citation>';
const FENCE = /^ {0,3}(`{3,}|~{3,})([^`]*)$/;

export const RESPONSE_DETAILS_INSTRUCTIONS = [
  'Write the answer for the person reading the conversation, including outcomes, important caveats, and questions they need to answer.',
  'Put optional supporting information such as memory citations, detailed test receipts, and artifact references in one final block:',
  DETAILS_FENCE,
  '[{"kind":"validation","title":"Test evidence","content":"Focused tests passed."}]',
  '```',
  'Use a JSON array with non-empty string kind, title, and content fields. Omit the block when there is no supporting information.',
].join('\n');

// Only a complete, explicitly marked suffix is presentation metadata. Keep
// examples inside code fences and unrecognized replies as the agent wrote them.
export function responseParts(text: string): { answer: string; details: ResponseDetail[] } {
  const lines = text.split(/\r?\n/);
  let fence = '';
  const starts: number[] = [];
  for (const [i, line] of lines.entries()) {
    const trimmed = line.trimEnd();
    const match = trimmed.match(FENCE);
    if (fence) {
      if (match && !match[2] && match[1][0] === fence[0] && match[1].length >= fence.length) fence = '';
      continue;
    }
    if (trimmed === DETAILS_FENCE || trimmed === CITATIONS_START) starts.push(i);
    if (match) fence = match[1];
  }
  if (fence) return { answer: text, details: [] };
  const blocks: ResponseDetail[][] = [];
  let end = lines.length;
  for (const start of starts.reverse()) {
    const suffix = lines.slice(start, end).join('\n').trimEnd();
    const details = suffix.startsWith(CITATIONS_START) ? memorySources(suffix) : typedDetails(suffix);
    if (!details.length) break;
    blocks.push(details);
    end = start;
  }
  if (!blocks.length) return { answer: text, details: [] };
  return { answer: lines.slice(0, end).join('\n').trimEnd(), details: blocks.reverse().flat() };
}

function typedDetails(suffix: string): ResponseDetail[] {
  const match = suffix.match(/^```agentbus-details\n([\s\S]+)\n```$/);
  if (!match) return [];
  let value: unknown;
  try {
    value = JSON.parse(match[1]);
  } catch {
    return [];
  }
  return Array.isArray(value) && value.every(isDetail) ? value : [];
}

function isDetail(value: unknown): value is ResponseDetail {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const detail = value as Record<string, unknown>;
  return [detail.kind, detail.title, detail.content].every((field) => typeof field === 'string' && field.trim() !== '');
}

function memorySources(suffix: string): ResponseDetail[] {
  const match = suffix.match(/^<oai-mem-citation>\n<citation_entries>\n([^<>]+)\n<\/citation_entries>\n<rollout_ids>\n([^<>]*)<\/rollout_ids>\n<\/oai-mem-citation>$/);
  if (!match) return [];
  const sources: string[] = [];
  for (const line of match[1].split('\n')) {
    const source = line.match(/^([^|]+:\d+-\d+)\|note=\[(.+)\]$/);
    if (!source) return [];
    sources.push(`${source[1]} — ${source[2]}`);
  }
  const ids = match[2].trim();
  const content = sources.join('\n') + (ids ? `\n\nRollout IDs:\n${ids}` : '');
  return [{ kind: 'memory-sources', title: 'Memory sources', content }];
}
