// The heavier main pages, split from the startup bundle (Analytics' charts alone are ~470 kB) and
// fetched in the background once the app has drawn, so opening them still doesn't flash a spinner.
export const loadDashboard = () => import('@/pages/Dashboard');
export const loadAnalytics = () => import('@/pages/Analytics');
export const loadSettings = () => import('@/pages/Settings');

let preloaded = false;
export function preloadMainPages() {
  if (preloaded) return;
  preloaded = true;
  const run = () => { void loadDashboard(); void loadAnalytics(); void loadSettings(); };
  // Safari has no requestIdleCallback.
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}
