/**
 * Router module exports for Qwohter
 * 
 * Provides enhanced routing structure with:
 * - Protected routes with authentication
 * - Lazy loading for performance
 * - SEO-friendly URLs
 */

export { AppRouter } from './AppRouter';
export { ProtectedRoute } from './ProtectedRoute';

// Route constants for type safety
export const ROUTES = {
  // Authentication
  AUTH: '/auth',
  LOGIN: '/login',
  SIGNUP: '/signup',

  // Main application
  ROOT: '/',
  DASHBOARD: '/dashboard',
  ANALYTICS: '/analytics',
  TEAM: '/team',
  SETTINGS: '/settings',

  PROPOSALS: '/proposals',
} as const;

// Route type helpers
export type AppRoute = typeof ROUTES[keyof typeof ROUTES];