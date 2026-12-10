import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './styles/newLookPages.css'
import { initializeSentry } from './lib/sentry'
import { initializeAnalytics } from './lib/analytics'
import { initializeVersionCheck } from './services/versionCheckService'
import { handleErrorWithRecovery } from './utils/staleClientRecovery'

// Initialize error tracking and performance monitoring
initializeSentry();

// Initialize product analytics (PostHog)
initializeAnalytics();

// Initialize version tracking to prevent stale client issues
// This stores the current deployed version when the app loads
initializeVersionCheck().catch((error) => {
  console.warn('⚠️ Version check initialization failed:', error);
});

// Global error handler for module loading errors (stale client detection)
window.addEventListener('error', (event) => {
  // Check if this is a module loading error
  if (
    event.message?.includes('Failed to fetch dynamically imported module') ||
    event.message?.includes('Failed to load module script') ||
    event.message?.includes('MIME type')
  ) {
    console.error('🔴 Module loading error detected:', event.message);
    // Trigger stale client recovery (will show toast and reload)
    handleErrorWithRecovery(new Error(event.message));
    event.preventDefault(); // Prevent default error handling
  }
});

// A tab from before a deploy asks for chunks that no longer exist; lazy routes fail without reaching the 'error' listener.
// Reload once to pick up the new build; the timestamp stops a loop if the chunk is really missing.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'chunk-reload-at';
  let last = 0;
  try { last = Number(sessionStorage.getItem(key)) || 0; } catch { /* storage blocked */ }
  if (Date.now() - last < 60_000) return;
  try { sessionStorage.setItem(key, String(Date.now())); } catch { /* storage blocked */ }
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(<App />);
