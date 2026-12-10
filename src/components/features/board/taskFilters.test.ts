import { describe, expect, it } from 'vitest';
import { matchesFilters, NO_FILTERS, type TaskFilters } from './taskFilters';
import type { ProjectTask } from '@/lib/types/projectTasks';

const today = new Date(2026, 11, 10, 15, 0);
const task = (over: Partial<ProjectTask>) => ({
  title: 'Order panels', reference: 'TAL-1', description: null, priority: 'High', due_date: null,
  assignee_ids: ['jp'], project_id: null, ...over,
}) as ProjectTask;
const f = (over: Partial<TaskFilters>): TaskFilters => ({ ...NO_FILTERS, ...over });

describe('matchesFilters', () => {
  it('filters by person, priority and job together', () => {
    expect(matchesFilters(task({}), f({ people: ['jp'], priorities: ['High'] }), today)).toBe(true);
    expect(matchesFilters(task({}), f({ people: ['someone-else'] }), today)).toBe(false);
    expect(matchesFilters(task({}), f({ people: ['someone-else', 'jp'] }), today)).toBe(true);
    expect(matchesFilters(task({ priority: null }), f({ priorities: ['none'] }), today)).toBe(true);
    expect(matchesFilters(task({ project_id: 'p1' }), f({ jobs: ['none'] }), today)).toBe(false);
    expect(matchesFilters(task({ project_id: 'p1' }), f({ jobs: ['p1'] }), today)).toBe(true);
  });
  it('buckets due dates by calendar day', () => {
    expect(matchesFilters(task({ due_date: '2026-12-09' }), f({ due: ['overdue'] }), today)).toBe(true);
    expect(matchesFilters(task({ due_date: '2026-12-10' }), f({ due: ['today'] }), today)).toBe(true);
    expect(matchesFilters(task({ due_date: '2026-12-17' }), f({ due: ['week'] }), today)).toBe(true);
    expect(matchesFilters(task({ due_date: '2026-12-18' }), f({ due: ['week'] }), today)).toBe(false);
    expect(matchesFilters(task({}), f({ due: ['none'] }), today)).toBe(true);
    expect(matchesFilters(task({ due_date: '2026-12-09' }), f({ due: ['today', 'overdue'] }), today)).toBe(true);
  });
  it('searches the job name too', () => {
    const t = task({ project: { id: 'p1', proposal: { project_name: 'Buehler Hall' } } });
    expect(matchesFilters(t, f({ search: 'buehler' }), today)).toBe(true);
  });
});
