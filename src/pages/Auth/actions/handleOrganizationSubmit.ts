/**
 * handleOrganizationSubmit Action
 * Simplified - only handles organization creation (default flow)
 */

import { authFlowHelpers } from '@/utils/authFlowHelpers';
import { onboardingStateHelpers } from '@/services/onboardingStateService';
import { NavigateFunction } from 'react-router-dom';
import { trackEvent } from '@/lib/analytics';
import { supabase } from '@/integrations/supabase/client';
import { startTrial } from './startTrial';

interface HandleOrganizationSubmitParams {
  userId: string | null;
  orgName: string;
  industry: string;
  foundVia: string;
  submissionInProgress: boolean;
  setSubmissionInProgress: (inProgress: boolean) => void;
  setOrganizationId: (id: string | null) => void;
  setStep: (step: 'auth' | 'verify-otp' | 'organization' | 'company-info') => void;
  setLoading: (loading: boolean) => void;
  navigate: NavigateFunction;
  toast: (props: { title: string; description: string; variant?: 'destructive' }) => void;
  saveAuthState: (state: any) => void;
}

export const handleOrganizationSubmit = async (params: HandleOrganizationSubmitParams) => {
  const {
    userId,
    orgName,
    industry,
    foundVia,
    submissionInProgress,
    setSubmissionInProgress,
    setOrganizationId,
    setStep,
    setLoading,
    toast,
    saveAuthState,
  } = params;

  if (!userId || submissionInProgress || !orgName.trim()) return;

  // Prevent double submission
  setSubmissionInProgress(true);
  setLoading(true);

  try {
    // Save current form state before submission
    await onboardingStateHelpers.saveOnboardingProgress(userId, 'organization', {
      orgName,
      industry,
      foundVia,
    });

    // Create organization
    const choice = {
      type: 'create' as const,
      orgName,
      industry,
      foundVia,
    };

    const result = await authFlowHelpers.handleOrganizationSetup({ userId, choice });

    if (result.success && result.data) {
      trackEvent('organization_created', { industry, found_via: foundVia });

      // Store the organization ID for the company-info step (needed for trial enrollment)
      setOrganizationId(result.data.organizationId);

      // Start the trial now, so leaving before Company details can't strand the org behind the paywall.
      const { data: { user } } = await supabase.auth.getUser();
      void startTrial(result.data.organizationId, user?.email);

      // create_org_with_owner already spent the signup invite.
      sessionStorage.removeItem('pendingSignupInviteToken');
      sessionStorage.removeItem('pendingSignupInviteEmail');

      setStep('company-info');
      saveAuthState({
        step: 'company-info',
        userId,
        organizationId: result.data.organizationId,
        orgName: result.data.organizationName
      });
    } else {
      toast({
        title: 'Organization Error',
        description: result.error as any,
        variant: 'destructive',
      });
    }
  } catch (error: any) {
    console.error('Organization creation error:', error);
    toast({
      title: 'Organization Error',
      description: error.message,
      variant: 'destructive',
    });
  } finally {
    setLoading(false);
    setSubmissionInProgress(false);
  }
};
