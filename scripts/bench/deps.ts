import type Anthropic from '@anthropic-ai/sdk';
import { unzipSync } from 'fflate';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type { IngestDeps } from '@shared/bid/ingest.ts';

export function nodeDeps(anthropic: Anthropic): IngestDeps {
  return {
    // Mirrors the proposal-engine edge function's callModel.
    async callModel(call) {
      const msg = await anthropic.messages.create({
        model: call.model,
        max_tokens: 20000,
        system: call.system,
        messages: call.messages,
        output_config: { effort: 'medium', ...(call.jsonSchema ? { format: { type: 'json_schema', schema: call.jsonSchema } } : {}) },
      } as never) as Anthropic.Message;
      const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      return { text, usage: msg.usage, stopReason: msg.stop_reason ?? undefined };
    },
    readSheet(bytes) {
      const wb = XLSX.read(bytes, { type: 'array' });
      for (const n of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[n], { header: 1, raw: false });
        if (rows.length) return rows;
      }
      return [];
    },
    docxText: async (bytes) => (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value,
    unzip: (bytes) => Object.entries(unzipSync(bytes)).map(([name, b]) => ({ name, bytes: b })),
    base64: (bytes) => Buffer.from(bytes).toString('base64'),
  };
}
