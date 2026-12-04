import { describe, expect, it } from 'vitest';
import { parseAction } from '@/lib/askActions';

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
  it('refuses unknown action types', () => {
    expect(() => parseAction('delete_everything', {})).toThrow("don't know");
  });
});
