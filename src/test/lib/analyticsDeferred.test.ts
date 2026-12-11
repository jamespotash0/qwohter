import { describe, it, expect, vi } from 'vitest';

const capture = vi.fn();
const identify = vi.fn();
vi.mock('posthog-js', () => ({ default: { init: vi.fn(), capture, identify } }));

describe('deferred PostHog', () => {
  it('holds calls made before it loads, then sends them in order', async () => {
    vi.stubEnv('VITE_POSTHOG_KEY', 'test-key');
    vi.resetModules();
    const a = await import('@/lib/analytics');

    a.identifyUser({ id: 'u1' });
    a.trackEvent('task_created', { n: 1 });
    expect(capture).not.toHaveBeenCalled();

    await a.loadPostHog();
    expect(identify).toHaveBeenCalledWith('u1', expect.any(Object));
    expect(capture).toHaveBeenCalledWith('task_created', { n: 1 });

    a.trackEvent('task_completed');
    expect(capture).toHaveBeenLastCalledWith('task_completed', undefined);
    vi.unstubAllEnvs();
  });
});
