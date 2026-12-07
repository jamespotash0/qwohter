import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CrewsTab } from '@/components/features/settings/CrewsTab';

const { update, create, state } = vi.hoisted(() => ({
  update: vi.fn().mockResolvedValue({}), create: vi.fn().mockResolvedValue({}), state: { crews: [] as unknown[] },
}));
vi.mock('@/hooks/queries/useWorkOrders', () => ({
  useCrews: () => ({ data: state.crews, isLoading: false }),
  useCreateCrew: () => ({ mutateAsync: create, isPending: false }),
  useUpdateCrew: () => ({ mutateAsync: update, isPending: false }),
}));

const crew = { id: 'c1', name: 'Crew A', crew_type: 'Install', size: 3, hourly_cost: 48, person_cost: null, cost_unit: 'day', is_active: true, lead_name: null, lead_phone: null };
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

describe('CrewsTab cost', () => {
  beforeEach(() => { update.mockClear(); create.mockClear(); state.crews = [crew]; });

  it('keeps an old cost unconfirmed when something else is edited', async () => {
    render(<CrewsTab organizationId="o1" />);
    fireEvent.click(screen.getByRole('button', { name: /Confirm \$48/ }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Crew B' } });
    save();
    await waitFor(() => expect(update).toHaveBeenCalled());
    const { patch } = update.mock.calls[0]![0];
    expect(patch.person_cost).toBeNull();
    expect(patch).not.toHaveProperty('hourly_cost');
    // An old group keeps its size.
    expect(patch).not.toHaveProperty('size');
  });

  it('replaces the old cost once a cost per person is entered', async () => {
    render(<CrewsTab organizationId="o1" />);
    fireEvent.click(screen.getByRole('button', { name: /Confirm \$48/ }));
    fireEvent.change(screen.getByLabelText('Cost'), { target: { value: '50' } });
    save();
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![0].patch).toMatchObject({ person_cost: 50, cost_unit: 'hour', hourly_cost: null });
  });

  it('starts a new crew on a day cost', async () => {
    state.crews = [];
    render(<CrewsTab organizationId="o1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add crew member' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Crew C' } });
    fireEvent.change(screen.getByLabelText('Cost'), { target: { value: '400' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add crew member' }).at(-1)!);
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({ person_cost: 400, cost_unit: 'day', size: 1 });
  });

  it('shows a confirmed cost with its unit', () => {
    state.crews = [{ ...crew, hourly_cost: null, person_cost: 400 }];
    render(<CrewsTab organizationId="o1" />);
    expect(screen.getByText(/\$400(\.00)? \/ day/)).toBeTruthy();
  });
});
