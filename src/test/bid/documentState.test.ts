import { describe, expect, it } from 'vitest';
import { BLANK, printDocument } from '@shared/proposal-engine/print.ts';
import {
  blockHint, buildRequest, isEditable, signedView, classifyBlock, docState, explainError, isBehind, localDate, needsRefresh, shouldAutoGenerate,
  type AutoInput, type SavedDocument,
} from '@/components/features/bids/documentState';

const saved = (v: string | null = 'v1'): SavedDocument => ({ renderId: 'r', variationId: 'a', proposalVersionId: v, html: '<p>x</p>' });
const base: AutoInput = { priced: true, status: 'Draft', styleSaved: true, saved: null, running: false, failed: false, versionId: 'v1' };

describe('docState', () => {
  it('unpriced wins over everything', () => expect(docState({ ...base, priced: false, saved: saved() })).toBe('unpriced'));
  it('waits for both reads before deciding', () => {
    expect(docState({ ...base, saved: undefined })).toBe('loading');
    expect(docState({ ...base, styleSaved: undefined })).toBe('loading');
  });
  it('shows a saved document in any status', () => {
    for (const status of ['Draft', 'Submitted', 'Won', 'Rejected']) expect(docState({ ...base, status, saved: saved() })).toBe('ready');
  });
  it('a style-less Draft asks for the style; a locked one just has no document', () => {
    expect(docState({ ...base, styleSaved: false })).toBe('no-style');
    expect(docState({ ...base, status: 'Won' })).toBe('none');
    expect(docState({ ...base, status: 'Submitted', styleSaved: false })).toBe('no-style');
  });
  it('generating, then error once it failed', () => {
    expect(docState(base)).toBe('generating');
    expect(docState({ ...base, running: true })).toBe('generating');
    expect(docState({ ...base, failed: true })).toBe('error');
  });
});

describe('shouldAutoGenerate', () => {
  const none = new Set<string>();
  it('writes the first draft once', () => {
    expect(shouldAutoGenerate(base, 'a', none)).toBe(true);
    expect(shouldAutoGenerate(base, 'a', new Set(['a:v1']))).toBe(false);
  });
  it('refreshes a document behind the version, but not a current one', () => {
    expect(shouldAutoGenerate({ ...base, saved: saved('v0') }, 'a', none)).toBe(true);
    expect(shouldAutoGenerate({ ...base, saved: saved('v1') }, 'a', none)).toBe(false);
  });
  it('makes no call when unpriced, style-less, locked, running or still loading', () => {
    for (const patch of [{ priced: false }, { styleSaved: false }, { styleSaved: undefined }, { status: 'Won' }, { status: 'Rejected' }, { running: true }, { saved: undefined }, { versionId: null }]) {
      expect(shouldAutoGenerate({ ...base, ...patch }, 'a', none)).toBe(false);
    }
  });
  it('a retry on another variation or version is its own key', () => {
    expect(shouldAutoGenerate(base, 'b', new Set(['a:v1']))).toBe(true);
    expect(shouldAutoGenerate({ ...base, versionId: 'v2' }, 'a', new Set(['a:v1']))).toBe(true);
  });
});

describe('stale replies', () => {
  it('refreshes once when the reply is not current, never twice', () => {
    expect(needsRefresh({ current: false }, false)).toBe(true);
    expect(needsRefresh({ current: false }, true)).toBe(false);
    expect(needsRefresh({ current: true }, false)).toBe(false);
  });
  it('knows a document is behind the version', () => {
    expect(isBehind(saved('v0'), 'v1')).toBe(true);
    expect(isBehind(saved('v1'), 'v1')).toBe(false);
    expect(isBehind(null, 'v1')).toBe(false);
  });
});

describe('buildRequest', () => {
  const a = { proposalId: 'p', variationId: 'v', today: '2026-12-06' };
  it('a first draft sends no instruction or selection', () => expect(buildRequest({ ...a, selectionBlockId: 'items' })).toEqual(a));
  it('an edit sends the trimmed instruction with the block', () =>
    expect(buildRequest({ ...a, instruction: '  shorter  ', selectionBlockId: 'thanks' })).toEqual({ ...a, instruction: 'shorter', selectionBlockId: 'thanks' }));
  it('a blank instruction is a refresh; the engine limit is kept', () => {
    expect(buildRequest({ ...a, instruction: '   ' }).instruction).toBeUndefined();
    expect(buildRequest({ ...a, instruction: 'x'.repeat(5000) }).instruction).toHaveLength(4000);
  });
  it('redraft is sent only when asked', () => {
    expect(buildRequest({ ...a, redraft: true }).redraft).toBe(true);
    expect('redraft' in buildRequest(a)).toBe(false);
  });
  it('uses the dealer’s local date', () => expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'));
});

describe('blocks', () => {
  it('items and pricing are code-written', () => {
    expect(classifyBlock('items', 'whatever').kind).toBe('items');
    expect(blockHint(classifyBlock('pricing', ''))).toBeNull();
  });
  it('finds a closing with its own signature line in the printed page, where blanks are drawn', () => {
    const kind = (html: string) => {
      const block = new DOMParser().parseFromString(printDocument(`<section data-block="acceptance">${html}</section>`, 't'), 'text/html').querySelector('[data-block]')!;
      return classifyBlock('acceptance', block.textContent ?? '', !!block.querySelector(BLANK)).kind;
    };
    expect(kind('<p>Customer signature: ______ Date: ______</p>')).toBe('signature');
    expect(kind('<p>Your signature accepts these terms.</p>')).toBe('text');
    expect(kind('<p>PO number: ______</p>')).toBe('text');
  });
  it('flags prose holding amounts, labels plain text', () => {
    const b = classifyBlock('payment', 'The deposit is 40% ($40,711.46)');
    expect(b.amounts).toBe(true);
    expect(blockHint(b)).toMatch(/set this to Anything/);
    expect(blockHint(classifyBlock('thanks', 'Thank you for the opportunity'))).toBeNull();
  });
});

describe('explainError', () => {
  it('points claims and numbers at closing text', () => expect(explainError(422, 'The AI declined to write this document. x').style).toBe(true));
  it('offers a fresh write when the checks failed', () => {
    expect(explainError(422, "The document didn't pass our checks. Try again.").fresh).toBe(true);
    expect(explainError(502, 'boom')).toEqual({ text: 'boom', style: false, fresh: false });
  });
  it('closing text problems point there', () => expect(explainError(409, 'Your closing text mentions a deposit, but none is set.').style).toBe(true));
});

describe('sent and locked proposals', () => {
  it('Draft and Submitted are editable; Won and Rejected are not', () => {
    expect(['Draft', 'Submitted', 'On-Hold'].map(isEditable)).toEqual([true, true, true]);
    expect(['Won', 'Rejected'].map(isEditable)).toEqual([false, false]);
  });
  it('a Submitted proposal may write a newer version', () => {
    expect(shouldAutoGenerate({ ...base, status: 'Submitted', saved: saved('v0') }, 'a', new Set())).toBe(true);
    expect(shouldAutoGenerate({ ...base, status: 'Submitted', saved: saved('v1') }, 'a', new Set())).toBe(false);
    expect(docState({ ...base, status: 'Submitted', styleSaved: false })).toBe('no-style');
  });
  it('a locked proposal never writes', () => {
    for (const status of ['Won', 'Rejected']) expect(shouldAutoGenerate({ ...base, status, saved: saved('v0') }, 'a', new Set())).toBe(false);
    expect(docState({ ...base, status: 'Won' })).toBe('none');
  });
  const signed = { renderId: 'r9', variationId: 'a', clientName: 'Jane' };
  it('Won shows the signed render, not the newest', () => expect(signedView('Won', signed, 'a')).toEqual({ kind: 'signed', renderId: 'r9' }));
  it('with no signed link it shows the newest', () => {
    expect(signedView('Won', null, 'a')).toEqual({ kind: 'newest' });
    expect(signedView('Rejected', null, 'a')).toEqual({ kind: 'newest' });
  });
  it('another quote picked: says which was signed instead of showing this one', () => expect(signedView('Won', signed, 'b')).toEqual({ kind: 'elsewhere', variationId: 'a' }));
  it('an approved change order replaces what was signed', () => {
    expect(signedView('Won', { ...signed, versionId: 'v1' }, 'a', 'v1')).toEqual({ kind: 'signed', renderId: 'r9' });
    expect(signedView('Won', { ...signed, versionId: 'v1' }, 'a', 'v3')).toEqual({ kind: 'newest' });
  });
  it('an editable proposal ignores a signature', () => expect(signedView('Submitted', signed, 'a')).toEqual({ kind: 'newest' }));
});

describe('liveSelection', () => {
  it('sends a block that is still there, and none that was removed', async () => {
    const { liveSelection } = await import('@/components/features/bids/documentState');
    const blocks = [{ id: 'intro' }, { id: 'closing' }];
    expect(liveSelection('intro', blocks)).toBe('intro');
    expect(liveSelection('thanks', blocks)).toBeNull();
    expect(liveSelection(null, blocks)).toBeNull();
    expect(liveSelection('intro', [])).toBeNull();
  });
});

describe('generating means running or about to start', () => {
  it('an automatic write already tried, nothing running, no document: the error state', () => {
    expect(docState({ ...base, tried: true })).toBe('error');
    expect(docState({ ...base, tried: true, running: true })).toBe('generating');
    expect(docState({ ...base, tried: false })).toBe('generating');
    expect(docState({ ...base, tried: true, saved: saved() })).toBe('ready');
  });
});
