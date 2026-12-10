/**
 * Central export for all React Query hooks
 *
 * Import all hooks from here for consistency:
 * import { useOrganization, useSubscriptionStatus } from '@/hooks/queries';
 */


// Organization
export {
  // Query Hooks
  useUserOrganization,
  useOrganizationById,
  useOrganizationMembers,
  useInviteTokens,
  useSubscriptionStatus,

  // Mutation Hooks
  useInviteMember,
  useRemoveMember,
  useUpdateMemberRole,
  useUpdateMemberStatus,
  useApproveMember,
  useSuspendMember,

  // Convenience Hooks
  useCurrentOrganization,
  useOrganizationContext,
} from './useOrganization';

// Dashboard
export { useDashboardStats } from './useDashboard';

// Auth
export {
  useUserProfile,
  useSession,
} from './useAuth';

// Board
export {
  useProjects,
  useWorkflowColumns,
  useUpdateProject,
  useDeleteProject,
  useCreateWorkflowColumn,
  useUpdateWorkflowColumn,
  useDeleteWorkflowColumn,
  useMoveBoardItem,
} from './useBoard';


// Notification Preferences
export {
  useNotificationPreferences,
  useNotificationPreferencesWithDefaults,
  useUpdateNotificationPreferences,
} from './useNotificationPreferences';

// Types
export type { UserProfile, Session } from './useAuth';
export type { DashboardStats } from './useDashboard';

