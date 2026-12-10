// Typing into the document and marking an AI edit, done from outside the sandboxed frame (it runs no scripts).
// Only text nodes are read back, and only as text; figures (span.f) stay out of reach.
import type { BlockChange } from './docReview';

export const EDIT_CSS = `
[data-editing]{outline:2px solid #e8604c !important;outline-offset:2px;cursor:text !important}
[data-changed]{background:#ecfdf3;box-shadow:-6px 0 0 #16a34a}
.q-review{font:13px/1.45 system-ui,sans-serif;color:#111;background:#f9fafb;border:1px solid #d1d5db;border-left:4px solid #16a34a;border-radius:4px;margin:8px 0;padding:8px 12px}
.q-review.removed{border-left-color:#dc2626}
.q-review header{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;font-weight:600}
.q-review button{font:inherit;font-size:12px;padding:2px 12px;margin-left:4px;border:1px solid #d1d5db;border-radius:4px;background:#fff;color:#111;cursor:pointer}
.q-review button:hover{background:#f3f4f6}
.q-review del{color:#b91c1c;background:#fee2e2}
.q-review ins{color:#166534;background:#dcfce7;text-decoration:none}`;

export type TextChanges = { before: string; after: string }[];

const outsideFigures = (n: Node) => !n.parentElement?.closest('.f, style');

function textNodes(doc: Document, el: HTMLElement): Text[] {
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (outsideFigures(n)) out.push(n as Text);
  return out;
}

/** Makes one part typeable. done(changes): null when the text moved somewhere it can't be saved from. */
export function startEditing(doc: Document, el: HTMLElement, at: { x: number; y: number }, done: (changes: TextChanges | null) => void) {
  const nodes = textNodes(doc, el).map(node => ({ node, before: node.data }));
  el.querySelectorAll('.f').forEach(f => f.setAttribute('contenteditable', 'false'));
  el.setAttribute('contenteditable', 'true');
  el.setAttribute('data-editing', '');
  el.focus();
  const caret = doc.caretRangeFromPoint?.(at.x, at.y);
  if (caret) { const sel = doc.getSelection(); sel?.removeAllRanges(); sel?.addRange(caret); }

  let finished = false;
  const finish = (keep: boolean) => {
    if (finished) return;
    finished = true;
    el.removeEventListener('blur', onBlur);
    el.removeEventListener('beforeinput', onInput);
    el.removeEventListener('paste', onPaste);
    el.removeEventListener('drop', onDrop);
    el.removeAttribute('contenteditable');
    el.removeAttribute('data-editing');
    const now = (n: Text) => (n.isConnected ? n.data : '');
    // Text typed into a node that wasn't there before (after deleting a bold word, say) has no place in the template.
    const strayText = textNodes(doc, el).map(n => n.data).join('') !== nodes.map(n => now(n.node)).join('');
    if (!keep) { for (const n of nodes) if (n.node.isConnected) n.node.data = n.before; return done(strayText ? null : []); }
    if (strayText) return done(null);
    done(nodes.filter(n => now(n.node) !== n.before).map(n => ({ before: n.before, after: now(n.node) })));
  };
  const onBlur = () => finish(true);
  // One line of plain text: no new paragraphs, no formatting.
  const onInput = (e: Event) => {
    const t = (e as InputEvent).inputType;
    if (t === 'insertParagraph' || t === 'insertLineBreak' || t.startsWith('format')) e.preventDefault();
  };
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    doc.execCommand('insertText', false, (e.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' '));
  };
  const onDrop = (e: DragEvent) => e.preventDefault();
  el.addEventListener('blur', onBlur);
  el.addEventListener('beforeinput', onInput);
  el.addEventListener('paste', onPaste);
  el.addEventListener('drop', onDrop);
  return { commit: () => finish(true), cancel: () => finish(false) };
}

/** Marks each change of an AI edit in the page, with Keep and Undo beside it. Clears the previous marks first. */
export function markReview(doc: Document, changes: BlockChange[]) {
  doc.querySelectorAll('.q-review').forEach(e => e.remove());
  doc.querySelectorAll('[data-changed]').forEach(e => e.removeAttribute('data-changed'));
  const block = (id: string | null) => (id ? doc.querySelector<HTMLElement>(`[data-block="${CSS.escape(id)}"]:not(style)`) : null);
  for (const c of changes) {
    const box = doc.createElement('aside');
    box.className = `q-review${c.kind === 'removed' ? ' removed' : ''}`;
    const head = doc.createElement('header');
    const title = doc.createElement('span');
    title.textContent = c.kind === 'changed' ? 'AI changed this' : c.kind === 'added' ? 'AI added this' : 'AI removed this';
    const buttons = doc.createElement('span');
    for (const [action, label] of [['keep', 'Keep'], ['undo', 'Undo']] as const) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.dataset.review = action;
      b.dataset.id = c.id;
      buttons.appendChild(b);
    }
    head.append(title, buttons);
    box.appendChild(head);
    if (c.kind !== 'added') {
      const p = doc.createElement('p');
      if (c.kind === 'removed') { const d = doc.createElement('del'); d.textContent = c.text; p.appendChild(d); }
      else for (const w of c.words) {
        const node = w.op === '=' ? doc.createTextNode(w.text) : doc.createElement(w.op === '+' ? 'ins' : 'del');
        if (w.op !== '=') node.textContent = w.text;
        p.appendChild(node);
      }
      box.appendChild(p);
    }
    const target = c.kind === 'removed' ? null : block(c.id);
    if (target) { target.setAttribute('data-changed', ''); target.before(box); continue; }
    const after = c.kind === 'removed' ? block(c.after) : null;
    const first = doc.querySelector('[data-block]:not(style)');
    if (after) after.after(box);
    else if (first) first.before(box);
    else doc.body.prepend(box);
  }
}
