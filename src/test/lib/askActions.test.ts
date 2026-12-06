import { describe, expect, it } from 'vitest';
import { changeLines, parseAction, showDate, textChanges, withCardNotes } from '@/lib/askActions';

const ID = '013d3839-7e76-4dc4-ba68-cae1e33eea13';

describe('parseAction', () => {
  it('requires a task title', () => {
    expect(() => parseAction('create_task', { due: '2026-12-04' })).toThrow('left out title');
    expect(parseAction('create_task', { title: ' Call Pat ', due: '2026-12-04' })).toEqual({ type: 'create_task', title: 'Call Pat', due: '2026-12-04', project_id: undefined });
  });
  it('only marks a proposal won or lost', () => {
    expect(() => parseAction('set_bid_status', { bid_id: ID, status: 'sent' })).toThrow('not won or lost');
    expect(parseAction('set_bid_status', { bid_id: ID, status: 'won' })).toEqual({ type: 'set_bid_status', bid_id: ID, status: 'won' });
  });
  it('rejects ids that are not uuids', () => {
    expect(() => parseAction('set_bid_status', { bid_id: 'B-1009', status: 'won' })).toThrow('not a valid');
    expect(() => parseAction('open_bid_chat', { bid_id: '../x', instruction: 'hi' })).toThrow('not a valid');
    expect(() => parseAction('create_task', { title: 'x', project_id: 'nope' })).toThrow('not a valid');
  });
  it('passes an optional customer through create_bid', () => {
    expect(parseAction('create_bid', { name: 'Atrium', customer_email: ' pat@acme.test ', company: 'Acme' })).toEqual(
      { type: 'create_bid', name: 'Atrium', customer_name: undefined, customer_email: 'pat@acme.test', company: 'Acme' });
  });
  it('needs something to change on a task or draft, and only known values', () => {
    expect(() => parseAction('update_task', { task_id: ID })).toThrow('what to change');
    expect(() => parseAction('edit_bid', { bid_id: ID, name: ' ' })).toThrow('what to change');
    expect(() => parseAction('update_task', { task_id: ID, status: 'deleted' })).toThrow('not a status');
    expect(() => parseAction('update_task', { task_id: ID, due: 'Friday' })).toThrow('not a date');
    expect(() => parseAction('update_task', { task_id: ID, due: '2026-02-31' })).toThrow('not a date');
    expect(parseAction('update_task', { task_id: ID, status: 'done' })).toMatchObject({ task_id: ID, status: 'done' });
  });
  it('takes a future local time for a reminder', () => {
    expect(() => parseAction('set_reminder', { title: 'Call', remind_at: '2020-01-01T09:00' })).toThrow('already passed');
    expect(() => parseAction('set_reminder', { title: 'Call', remind_at: '2999-01-01' })).toThrow('not a date and time');
    expect(parseAction('set_reminder', { title: 'Call', remind_at: '2999-01-01T09:00' })).toMatchObject({ remind_at: '2999-01-01T09:00', task_id: undefined });
  });
  it('checks a contact email', () => {
    expect(() => parseAction('add_contact', { name: 'Pat', email: 'pat at acme' })).toThrow('not an email');
    expect(parseAction('add_contact', { name: 'Pat' })).toMatchObject({ name: 'Pat', email: undefined });
  });
  it('refuses unknown action types', () => {
    expect(() => parseAction('delete_everything', {})).toThrow("don't know");
  });
});

describe('change lines', () => {
  it('lists only what changed', () => {
    expect(changeLines([['Status', 'To-Do', 'Completed'], ['Title', 'Same', 'Same'], ['Due date', null, 'Dec 4, 2026'], ['Job site', 'Old', undefined]]))
      .toEqual(['Status: To-Do → Completed', 'Due date: none → Dec 4, 2026']);
  });
  it('shows dates on the day they name', () => {
    expect(showDate('2026-12-04')).toBe('Dec 4, 2026');
    expect(showDate('2026-12-04T09:00')).toBe('Dec 4, 2026, 9:00 AM');
  });
  it('diffs long text by line', () => {
    expect(textChanges('Keep\nOld', 'Keep\nNew')).toEqual(['Removed: Old', 'Added: New']);
  });
});

describe('withCardNotes', () => {
  it('tells the assistant what became of its cards', () => {
    expect(withCardNotes('Ready.', [{ summary: 'Create Atrium', outcome: 'confirmed and done. Created P1002.' }]))
      .toBe('Ready.\n\n<cards>\nCreate Atrium: confirmed and done. Created P1002.\n</cards>');
    expect(withCardNotes('Hi', undefined)).toBe('Hi');
  });
  it('stays inside the length the server keeps, notes first', () => {
    const out = withCardNotes('x'.repeat(5000), [{ summary: 'S', outcome: 'done' }]);
    expect(out).toHaveLength(4000);
    expect(out.endsWith('S: done\n</cards>')).toBe(true);
  });
});
