import { describe, expect, it } from 'vitest';
import { responseParts } from '../data/responseDetails';

const validation = { kind: 'validation', title: 'Checks', content: 'Focused tests passed.' };
const artifact = { kind: 'artifact', title: 'Files', content: 'Report saved in the project.' };
const block = ['```agentbus-details', JSON.stringify([validation, artifact]), '```'].join('\n');

const citations = [
  '<oai-mem-citation>',
  '<citation_entries>',
  'MEMORY.md:138-144|note=[local branch convention]',
  'rollout_summaries/run.md:27-31|note=[local branch boundary]',
  '</citation_entries>',
  '<rollout_ids>',
  '01a25eea-b5af-7b81-acf3-0be4642e5f85',
  '</rollout_ids>',
  '</oai-mem-citation>',
].join('\n');

describe('response details', () => {
  it('reads any explicitly typed detail from the end of the reply', () => {
    expect(responseParts(`The fix is ready.\r\n\r\n${block}\n`)).toEqual({ answer: 'The fix is ready.', details: [validation, artifact] });
  });

  it('presents the known memory citation envelope as a detail', () => {
    expect(responseParts(`The fix is ready.\n\n${citations}`)).toEqual({
      answer: 'The fix is ready.',
      details: [{
        kind: 'memory-sources',
        title: 'Memory sources',
        content: 'MEMORY.md:138-144 — local branch convention\nrollout_summaries/run.md:27-31 — local branch boundary\n\nRollout IDs:\n01a25eea-b5af-7b81-acf3-0be4642e5f85',
      }],
    });
  });

  it('moves both the structured details and the memory citation out of the conversation', () => {
    const result = responseParts(`Done.\n\n${block}\n\n${citations}`);
    expect(result.answer).toBe('Done.');
    expect(result.details.map((detail) => detail.kind)).toEqual(['validation', 'artifact', 'memory-sources']);
  });

  it.each([
    'An ordinary reply.',
    `${block}\n\nPlease confirm the change.`,
    '```agentbus-details\nnot JSON\n```',
    '```agentbus-details\n[{"kind":"validation","content":"no title"}]\n```',
    '```agentbus-details\n[]\n```',
    block.slice(0, -3),
    `Example:\n\n\`\`\`\`markdown\n${block}\n\`\`\`\``,
    `Example:\n\n\`\`\`xml\n${citations}\n\`\`\``,
    '<oai-mem-citation>missing cited sources</oai-mem-citation>',
  ])('keeps ordinary, invalid or example text visible (%#)', (text) => {
    expect(responseParts(text)).toEqual({ answer: text, details: [] });
  });
});
