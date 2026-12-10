import { describe, expect, it, vi } from 'vitest';
import { markReview, startEditing } from '@/components/features/bids/frameEditing';

const page = (html: string) => {
  const doc = document.implementation.createHTMLDocument('p');
  doc.body.innerHTML = html;
  return doc;
};
const AT = { x: 0, y: 0 };

describe('startEditing', () => {
  it('reports only the text nodes that changed, never the figures', () => {
    const doc = page('<p data-block="a">Price is <span class="f">$5</span> each. <b>Note</b></p>');
    const el = doc.querySelector<HTMLElement>('p')!;
    const done = vi.fn();
    const edit = startEditing(doc, el, AT, done);
    expect(el.getAttribute('contenteditable')).toBe('true');
    expect(el.querySelector('.f')!.getAttribute('contenteditable')).toBe('false');
    (el.childNodes[2] as Text).data = ' per door. ';
    edit.commit();
    expect(done).toHaveBeenCalledWith([{ before: ' each. ', after: ' per door. ' }]);
    expect(el.hasAttribute('contenteditable')).toBe(false);
  });

  it('a deleted node saves as empty; text in a new node cannot be saved', () => {
    const doc = page('<p data-block="a">Keep <b>bold</b></p>');
    const el = doc.querySelector<HTMLElement>('p')!;
    const done = vi.fn();
    startEditing(doc, el, AT, done).commit();
    expect(done).toHaveBeenLastCalledWith([]);
    const edit = startEditing(doc, el, AT, done);
    el.querySelector('b')!.remove();
    edit.commit();
    expect(done).toHaveBeenLastCalledWith([{ before: 'bold', after: '' }]);
    const again = startEditing(doc, el, AT, done);
    el.append(doc.createElement('i'));
    el.querySelector('i')!.textContent = 'new';
    again.commit();
    expect(done).toHaveBeenLastCalledWith(null);
  });

  it('cancel puts the text back', () => {
    const doc = page('<p data-block="a">Original</p>');
    const el = doc.querySelector<HTMLElement>('p')!;
    const done = vi.fn();
    const edit = startEditing(doc, el, AT, done);
    (el.firstChild as Text).data = 'Changed';
    edit.cancel();
    expect(el.textContent).toBe('Original');
    expect(done).toHaveBeenCalledWith([]);
  });
});

describe('markReview', () => {
  it('puts a Keep/Undo box by each change and clears old ones', () => {
    const doc = page('<p data-block="a">A</p><p data-block="b">B</p>');
    markReview(doc, [
      { id: 'a', kind: 'changed', words: [{ text: 'A', op: '=' }, { text: ' more', op: '+' }] },
      { id: 'x', kind: 'removed', text: 'Gone', after: 'a' },
    ]);
    const boxes = [...doc.querySelectorAll('.q-review')];
    expect(boxes.map(b => b.querySelector('span')!.textContent)).toEqual(['AI changed this', 'AI removed this']);
    expect(boxes[0]!.nextElementSibling!.getAttribute('data-block')).toBe('a');
    expect(boxes[1]!.previousElementSibling!.getAttribute('data-block')).toBe('a');
    expect(boxes[0]!.querySelector('ins')!.textContent).toBe(' more');
    expect([...boxes[0]!.querySelectorAll('button')].map(b => `${b.dataset.review}:${b.dataset.id}`)).toEqual(['keep:a', 'undo:a']);
    markReview(doc, []);
    expect(doc.querySelectorAll('.q-review, [data-changed]').length).toBe(0);
  });
});
