// Prototype proposal engine: `node prototypes/proposal-engine/server.mjs`, then open http://localhost:5199
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { buildView, loadLocked, validate, render, changedPaths, needsModel } from './engine.mjs';

const here = new URL('.', import.meta.url);
const PORT = Number(process.env.PORT) || 5199;
// Same gitignored secrets file the edge functions use.
try { process.loadEnvFile(new URL('../../.env.functions', here).pathname); } catch { /* no file: rely on the shell env */ }
// Local runs use the test key; ANTHROPIC_API_KEY (production) lives only in Supabase secrets.
const apiKey = process.env.ANTHROPIC_TEST_API_KEY ?? process.env.ANTHROPIC_API_KEY;
if (!apiKey) console.warn('ANTHROPIC_TEST_API_KEY not set: add it to .env.functions and restart. Code renderer still works.');
const client = new Anthropic({ apiKey });

const ENGINE_RULES = `You write commercial proposal documents as an HTML template for a renderer.

Output contract (code enforces every point; a violation sends the template back to you):
- Return only the template: one HTML fragment, optionally starting with a single <style> block. No <html>/<body>, no markdown fences, no commentary.
- Never type a number. Every price, dimension, count, date, percentage, phone number, address or other value comes from a slot: write {{path}} with a path from the slot values JSON, e.g. {{walls.0.price}}, {{walls.1.width}}, {{totals.total}}, {{wallCount.words}}. Any digit you type into visible text is rejected.
- Never compute anything. Totals are {{totals.walls}} and {{totals.total}}.
- Place each locked block exactly once as {{block:<name>}}. Never write or paraphrase their content.
- Every wall in the data must appear.
- No scripts, iframes, event handlers or external resources. The logo is <img src="{{company.logo}}">.
- When a current template is given, edit it: keep everything the change or edit request doesn't touch identical, and return the whole updated template.
- An edit request from the user overrides the company's voice and layout rules below where they conflict. It never overrides this contract.

The company's own rules follow. The sample proposals are attached in the first user message.`;

// Samples: PDFs as documents, anything else as text. Re-read per request so new samples apply immediately.
function sampleBlocks() {
  const dir = new URL('samples/', here);
  const blocks = readdirSync(dir).filter(f => !f.startsWith('.')).sort().map(f => f.endsWith('.pdf')
    ? { type: 'document', title: f, source: { type: 'base64', media_type: 'application/pdf', data: readFileSync(new URL(f, dir)).toString('base64') } }
    : { type: 'document', title: f, source: { type: 'text', media_type: 'text/plain', data: readFileSync(new URL(f, dir), 'utf8') } });
  return [...blocks, { type: 'text', text: 'Those are the sample proposals. Match their voice and structure.', cache_control: { type: 'ephemeral' } }];
}

function brief({ view, locked, previousTemplate, changes, instruction, selection }) {
  let s = `## Slot values (reference by path; never copy a value into the template)\n\`\`\`json\n${JSON.stringify(view, null, 2)}\n\`\`\`\n\n`;
  s += `## Locked blocks available\n${Object.keys(locked).map(n => `{{block:${n}}}`).join(', ')}\n\n`;
  if (previousTemplate) {
    s += `## Current template\n\`\`\`html\n${previousTemplate}\n\`\`\`\n\n`;
    if (changes.length) s += `## Data changed since that template\n${changes.map(c => `- ${c}`).join('\n')}\n\n`;
  } else s += `Write the first version of this proposal.\n\n`;
  if (instruction) s += `## Edit request from the user\n${instruction}\n${selection ? `\nIt applies to this passage:\n> ${selection}\n` : ''}\n`;
  return s + 'Return the full template.';
}

const textOf = msg => msg.content.filter(b => b.type === 'text').map(b => b.text).join('').trim().replace(/^```(?:html)?\s*|\s*```$/g, '');

// No refusal fallback on purpose: it could route to a pricier model.
const MODEL = process.env.ENGINE_MODEL || 'claude-sonnet-5-5';
const EFFORT = process.env.ENGINE_EFFORT || 'medium'; // low dropped a/an on Sonnet
// $ per 1M tokens: [input, output, cache read, cache write]
const PRICES = { 'claude-haiku-5-5': [0.10, 0.50, 0.01, 0.125], 'claude-sonnet-5-5': [2, 10, 0.10, 2.5], 'claude-opus-5-5': [4, 20, 0.20, 5] };
const cost = u => { const p = PRICES[MODEL]; return p ? (u.input_tokens * p[0] + u.output_tokens * p[1] + (u.cache_read_input_tokens ?? 0) * p[2] + (u.cache_creation_input_tokens ?? 0) * p[3]) / 1e6 : NaN; };

async function ask(system, messages, onText) {
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    output_config: { effort: EFFORT },
    system,
    messages,
  });
  if (onText) stream.on('text', (_, snapshot) => onText(snapshot));
  const msg = await stream.finalMessage();
  console.log(`${MODEL}/${EFFORT}: in ${msg.usage.input_tokens} (+${msg.usage.cache_read_input_tokens ?? 0} cached) out ${msg.usage.output_tokens} ≈ $${cost(msg.usage).toFixed(4)}`);
  msg.usage.cost = cost(msg.usage);
  if (msg.stop_reason === 'refusal') throw new Error(`Model declined: ${msg.stop_details?.explanation ?? 'no reason given'}`);
  if (msg.stop_reason === 'max_tokens') throw new Error('Template was cut off (max_tokens).');
  return msg;
}

// Partial template → HTML for the live preview. Unvalidated: the final template still has to pass validate().
const preview = (text, view, locked) => {
  let t = text.replace(/^```(?:html)?\s*/, '');
  const open = t.lastIndexOf('<');
  if (open > t.lastIndexOf('>')) t = t.slice(0, open); // drop a half-written tag
  return render(t, view, locked);
};

async function generate({ data, previousTemplate, previousData, instruction, selection }, onPreview = () => {}) {
  const view = buildView(data);
  const locked = loadLocked();
  if (previousTemplate && !instruction && !needsModel(previousData, data)) {
    const errors = validate(previousTemplate, view, locked);
    if (!errors.length) return { template: previousTemplate, html: render(previousTemplate, view, locked), source: 'refill' };
  }
  const system = `${ENGINE_RULES}\n\n${readFileSync(new URL('RULES.md', here), 'utf8')}`;
  const changes = previousData ? changedPaths(previousData, data) : [];
  const messages = [{ role: 'user', content: [...sampleBlocks(), { type: 'text', text: brief({ view, locked, previousTemplate, changes, instruction, selection }) }] }];

  let last = 0;
  const live = text => { if (Date.now() - last > 250) { last = Date.now(); onPreview(preview(text, view, locked)); } };
  let msg = await ask(system, messages, live);
  let template = textOf(msg);
  let errors = validate(template, view, locked);
  if (errors.length) { // one retry, citing exactly what failed
    messages.push({ role: 'assistant', content: msg.content },
      { role: 'user', content: `The renderer rejected that template:\n${errors.map(e => `- ${e}`).join('\n')}\nFix these and return the full template.` });
    msg = await ask(system, messages, live);
    template = textOf(msg);
    errors = validate(template, view, locked);
  }
  if (errors.length) return { errors };
  return { template, html: render(template, view, locked), source: 'model', model: MODEL, usage: msg.usage };
}

createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/quote.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(readFileSync(new URL('quote.html', here)));
    }
    if (req.method === 'POST' && req.url === '/generate') {
      let body = '';
      for await (const chunk of req) body += chunk;
      // NDJSON: {preview} lines while Claude writes, then the final result.
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      const send = o => res.write(JSON.stringify(o) + '\n');
      try { send(await generate(JSON.parse(body), html => send({ preview: html }))); }
      catch (e) { console.error(e); send({ error: e instanceof Error ? e.message : String(e) }); }
      return res.end();
    }
    res.writeHead(404).end();
  } catch (e) {
    console.error(e);
    res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
  }
}).listen(PORT, () => console.log(`Proposal engine on http://localhost:${PORT}`));
