/**
 * handleAuth Action
 * Handles sign-in and sign-up authentication. Supabase Auth rate-limits attempts per IP.
 */

import { authFlowHelpers } from '@/utils/authFlowHelpers';
import { NavigateFunction } from 'react-router-dom';
import { trackEvent } from '@/lib/analytics';

interface HandleAuthParams {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  isSignUp: boolean;
  setFullName: (name: string) => void;
  setUserId: (id: string) => void;
  setStep: (step: 'auth' | 'verify-otp' | 'organization' | 'company-info') => void;
  setLoading: (loading: boolean) => void;
  redirectingRef: React.MutableRefObject<boolean>;
  navigate: NavigateFunction;
  toast: (props: { title: string; description: string; variant?: 'destructive' }) => void;
  saveAuthState: (state: any) => void;
  clearAuthState: () => void;
}

export const handleAuth = async (params: HandleAuthParams) => {
  const {
    email,
    password,
    firstName,
    lastName,
    isSignUp,
    setFullName,
    setUserId,
    setStep,
    setLoading,
    redirectingRef,
    navigate,
    toast,
    saveAuthState,
    clearAuthState,
  } = params;

  // Validation
  if (!email || !password) return;

  console.log('=== AUTH FORM SUBMISSION ===');
  console.log('Email:', email);
  console.log('IsSignUp:', isSignUp);

  setLoading(true);
  try {
    let result;

    if (isSignUp) {
      // Handle sign-up
      console.log('Calling handleSignUp...');
      const combinedFullName = `${firstName.trim()} ${lastName.trim()}`.trim();
      setFullName(combinedFullName);

      result = await authFlowHelpers.handleSignUp(email, password, combinedFullName);
      console.log('SignUp result:', result);

      if (result.success) {
        trackEvent('user_signed_up', { method: 'email' });
        console.log('SignUp successful, setting step to verify-otp');
        setStep('verify-otp');
        saveAuthState({ step: 'verify-otp', email, fullName: combinedFullName });
      }
    } else {
      console.log('Calling handleSignIn...');
      result = await authFlowHelpers.handleSignIn(email, password);
      console.log('SignIn result:', result);

      if (result.success) {
        trackEvent('user_signed_in', { method: 'email' });

        // Clear stale invite sessionStorage from any previous abandoned invite flow
        // (auto-join is now handled by MainLayout's membership check)
        sessionStorage.removeItem('pendingInviteToken');
        sessionStorage.removeItem('pendingOrganizationId');
        sessionStorage.removeItem('pendingInviteEmail');

        console.log('Auth form: signin success with nextStep:', result.nextStep);

        // Handle different nextStep outcomes
        if (result.nextStep === 'verify-otp') {
          // Unconfirmed user trying to sign in - redirect to OTP verification
          console.log('Auth form: unconfirmed user, redirecting to OTP verification');
          setStep('verify-otp');
          saveAuthState({ step: 'verify-otp', email });
        } else if (result.nextStep === 'complete') {
          console.log('Auth form: User onboarding complete, redirecting to dashboard');
          clearAuthState();
          redirectingRef.current = true;
          navigate(result.data?.isSuperAdmin ? '/admin' : '/dashboard');
        } else if (result.nextStep === 'profile' || result.nextStep === 'organization') {
          console.log('Signin successful - resuming onboarding at organization step');
          setUserId(result.data?.userId || '');
          setStep('organization');
          saveAuthState({ step: 'organization', email, userId: result.data?.userId });
        } else if (result.nextStep === 'company-info') {
          console.log('Signin successful - resuming onboarding at company info step');
          setUserId(result.data?.userId || '');
          setStep('company-info');
          saveAuthState({ step: 'company-info', email, userId: result.data?.userId });
        }
      }
    }

    if (!result.success) {
      toast({
        title: 'Authentication Error',
        description: result.error ?? 'Something went wrong. Please try again.',
        variant: 'destructive',
      });
    }
  } catch (error: any) {
    toast({
      title: 'Authentication Error',
      description: error.message,
      variant: 'destructive',
    });
  } finally {
    setLoading(false);
  }
};
