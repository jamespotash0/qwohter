import { describe, it, expect, vi } from 'vitest';
import { normalizeTaskStatus } from '@/utils/statusHelpers';
import { isTaskDone, toggledTaskStatus, taskStatusLabel } from '@/lib/types/projectTasks';

const insert = vi.fn();
vi.mock('@/integrations/supabase/client', () => {
  const chain: object = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'single' || k === 'maybeSingle') return async () => ({ data: { id: 't1' }, error: null });
      if (k === 'then') return (r: (v: unknown) => void) => r({ data: [], error: null });
      if (k === 'insert') return (row: unknown) => { insert(row); return chain; };
      return () => chain;
    },
  });
  return { supabase: { from: () => chain, auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } } };
});

describe('task status codes', () => {
  it('maps legacy words to slugs', () => {
    expect(normalizeTaskStatus('To Do')).toBe('todo');
    expect(normalizeTaskStatus('In Progress')).toBe('in_progress');
    expect(normalizeTaskStatus('Done')).toBe('done');
    expect(normalizeTaskStatus(undefined)).toBe('todo');
  });
  it('toggle and done logic use slugs', () => {
    expect(isTaskDone('done')).toBe(true);
    expect(isTaskDone('pending')).toBe(false);
    expect(toggledTaskStatus('done')).toBe('todo');
    expect(toggledTaskStatus('in_progress')).toBe('done');
  });
  it('labels prefer org column names', () => {
    expect(taskStatusLabel('done')).toBe('Completed');
    expect(taskStatusLabel('done', [{ slug: 'done', name: 'Shipped' }])).toBe('Shipped');
  });
  it('createProjectTask defaults status to todo', async () => {
    const { createProjectTask } = await import('@/services/projectTasksService');
    await createProjectTask('org1', { title: 'x' }).catch(() => {});
    expect(insert.mock.calls[0]?.[0]?.status).toBe('todo');
  });
});
