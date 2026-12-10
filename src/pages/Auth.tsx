/** Sign-in and onboarding: the steps and their data. The frame is AuthShell. */

import { useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryClient";
import { AuthForm } from "@/components/auth/AuthForm";
import { OtpVerificationForm } from "@/components/auth/OtpVerificationForm";
import { OrganizationSetupForm } from "@/components/auth/OrganizationSetupForm";
import { CompanyInfoSetupForm } from "@/components/auth/CompanyInfoSetupForm";
import { OnboardingProgress } from "@/components/auth/OnboardingProgress";
import { SignupRecoveryPrompt } from "@/components/auth/SignupRecoveryPrompt";
import { AuthShell, authLink } from "@/components/auth/AuthShell";
import { QwohterMark } from "@/components/features/dashboard/QwohterMark";
import { InviteRequiredScreen } from "@/components/auth/InviteRequiredScreen";
import { InlineError } from "@/components/common/InlineError";
import { validateInviteTokenDetailed, validateSignupInviteToken } from "@/utils/inviteTokens";
import { checkInviteRateLimit, logInviteAttempt, getUserIpAddress } from "@/utils/rateLimiting";
import { tempSignupService } from "@/services/tempSignupService";
import { onboardingStateHelpers } from "@/services/onboardingStateService";
import { supabase } from "@/integrations/supabase/client";
import * as authService from "@/auth/services/authService";
import { stripeService } from "@/services/stripeService";

// Import extracted hooks
import { useAuthFlow, useAuthFormState, useCompanyInfoState } from "./Auth/hooks";

// Import extracted actions
import {
  handleAuth,
  handleOtpVerification,
  handleOrganizationSubmit,
  handleInviteJoin,
  handleCompanyInfoSubmit,
  resumeSignedIn,
} from "./Auth/actions";

// Import extracted utilities
import { saveAuthState, loadAuthState, clearAuthState } from "./Auth/utils/authStatePersistence";
import { redirectAfterAuth } from "./Auth/utils/redirectHelpers";

const getPendingInviteEmail = () => {
  if (sessionStorage.getItem('pendingInviteToken')) return sessionStorage.getItem('pendingInviteEmail');
  if (sessionStorage.getItem('pendingSignupInviteToken')) return sessionStorage.getItem('pendingSignupInviteEmail');
  return null;
};

const Auth = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  // Auth errors render inline next to the form; success is shown by the next screen, so no toasts.
  const [formError, setFormError] = useState<string | null>(null);
  const toast = ({ description, variant }: { title: string; description: string; variant?: 'destructive' }) => {
    if (variant === 'destructive') setFormError(description);
  };

  // Use extracted hooks for state management
  const authFlow = useAuthFlow();
  const formState = useAuthFormState();
  const companyInfo = useCompanyInfoState();

  // Track processed invite tokens to prevent loops
  const processedInviteTokenRef = useRef<string | null>(null);

  // Typing or changing step clears the stale error.
  useEffect(() => {
    setFormError(null);
  }, [formState.email, formState.password, formState.otpCode, formState.orgName, authFlow.step]);

  // Track OTP verification attempts
  const [otpAttempts, setOtpAttempts] = useState(0);
  const MAX_OTP_ATTEMPTS = 3;

  // Track invite token validation to prevent form flash
  const [validatingInviteToken, setValidatingInviteToken] = useState(() => {
    // Initialize to true if URL has invite token - prevents form flash
    const urlParams = new URLSearchParams(window.location.search);
    const hasTeamInvite = !!(urlParams.get('invite') && location.pathname === '/create-account');
    const hasAppInvite = !!(urlParams.get('appinvite') && location.pathname === '/create-account');
    return hasTeamInvite || hasAppInvite;
  });

  // Track processed app invite tokens to prevent loops
  const processedAppInviteTokenRef = useRef<string | null>(null);

  // Track when user tries to access create-account without an invite
  const [showInviteRequired, setShowInviteRequired] = useState(false);

  // Lock email field when user arrived via invite link
  const [isEmailLocked, setIsEmailLocked] = useState(false);

  // Determine if user is an invitee (has pending invite token or organizationId set)
  const isInvitee = !!(formState.organizationId || sessionStorage.getItem('pendingInviteToken'));

  // ============================================================================
  // BLOCK PUBLIC SIGN-UP (require invite token)
  // ============================================================================
  useEffect(() => {
    // Only check on /create-account route
    if (location.pathname !== '/create-account') return;

    const urlParams = new URLSearchParams(location.search);
    const inviteToken = urlParams.get('invite');
    const appInvite = urlParams.get('appinvite');
    const pendingInvite = sessionStorage.getItem('pendingInviteToken');
    const pendingSignupInvite = sessionStorage.getItem('pendingSignupInviteToken');

    // If no invite token of any kind, show the invite required screen
    if (!inviteToken && !appInvite && !pendingInvite && !pendingSignupInvite) {
      setShowInviteRequired(true);
    } else {
      setShowInviteRequired(false);
    }
  }, [location.pathname, location.search]);

  // ============================================================================
  // RESET FORM WHEN SWITCHING BETWEEN SIGN-IN AND CREATE-ACCOUNT
  // ============================================================================
  useEffect(() => {
    formState.resetFormFields();
    // A refresh loses the invite link, so refill its email. Lock only a team invite's; a signup invite takes any email.
    const inviteEmail = location.pathname === '/create-account' ? getPendingInviteEmail() : null;
    if (inviteEmail) formState.setEmail(inviteEmail);
    setIsEmailLocked(!!inviteEmail && !!sessionStorage.getItem('pendingInviteToken'));
  }, [location.pathname]);

  // ============================================================================
  // INVITE TOKEN HANDLING (Validate FIRST, only sign out if token is valid)
  // ============================================================================
  useEffect(() => {
    const urlParams = new URLSearchParams(location.search);
    const inviteToken = urlParams.get('invite');

    if (!inviteToken || !inviteToken.trim()) return;
    if (processedInviteTokenRef.current === inviteToken.trim()) {
      return;
    }

    if (formState.organizationId) return;

    const handleInviteToken = async () => {
      setValidatingInviteToken(true);
      try {
        processedInviteTokenRef.current = inviteToken.trim();

        // 1. Validate the token FIRST — don't sign out until we know it's valid
        const validationResult = await validateInviteTokenDetailed(inviteToken.trim());

        // Clean the invite param from URL regardless of result
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.delete('invite');
        window.history.replaceState({}, '', newUrl.toString());

        if (!validationResult.success || !validationResult.data) {
          // Token is invalid — show error page, never sign out
          const errorType = validationResult.error?.type || 'Invalid';
          processedInviteTokenRef.current = null;
          navigate(`/invalid-invitation?error=${errorType}`, {
            replace: true,
          });
          return;
        }

        // 2. Token is valid — check if signed-in user can handle it directly
        const session = await authService.getSession();
        if (session?.user) {
          const currentEmail = session.user.email?.toLowerCase();
          const inviteEmail = validationResult.data.email?.toLowerCase();

          if (currentEmail && inviteEmail && currentEmail !== inviteEmail) {
            // Email mismatch — show blocking page with sign-out option
            // Store token so the mismatch page can redirect back with it after sign-out
            sessionStorage.setItem('mismatchInviteToken', inviteToken.trim());
            // Use window.location.replace instead of navigate() to bypass AuthRoute's
            // redirect to /dashboard (AuthRoute detects completed onboarding and would
            // override React Router's navigate with <Navigate to="/dashboard" />)
            window.location.replace(
              `/invalid-invitation?error=EmailMismatch&inviteEmail=${encodeURIComponent(validationResult.data.email)}&currentEmail=${encodeURIComponent(session.user.email || '')}`,
            );
            return;
          }

          // Email matches — auto-join directly without sign-out/OTP
          if (currentEmail && currentEmail === inviteEmail) {
            try {
              const { data: inviteResult } = await (supabase.rpc as any)('auto_join_pending_invite', {
                p_user_id: session.user.id,
                p_user_email: session.user.email,
              });

              if (inviteResult?.joined) {
                // Sync Stripe seat count (non-blocking)
                stripeService.syncSeatCount(inviteResult.organization_id, 'add').catch((err: any) =>
                  console.error('Seat sync error after invite auto-join:', err)
                );

                queryClient.invalidateQueries({ queryKey: queryKeys.organization.all });
                queryClient.invalidateQueries({ queryKey: queryKeys.user.all });

                setValidatingInviteToken(false);
                navigate('/dashboard', { replace: true });
                return;
              } else if (inviteResult?.already_member) {
                setValidatingInviteToken(false);
                navigate('/dashboard', { replace: true });
                return;
              }
            } catch (err) {
              console.error('Auto-join from invite link failed:', err);
              // Fall through to normal sign-out + create-account flow
            }
          }

          // Fallback: sign out and proceed with create-account flow
          await authService.signOut();
          clearAuthState();
        }

        // 3. Set up the invite flow (user not signed in or signed out above)
        formState.setOrganizationId(validationResult.data.organization_id);
        sessionStorage.setItem('pendingInviteToken', inviteToken.trim());
        sessionStorage.setItem('pendingOrganizationId', validationResult.data.organization_id);
        sessionStorage.setItem('pendingInviteEmail', validationResult.data.email ?? '');

        // Pre-fill and lock the email from the invite
        if (validationResult.data.email) {
          formState.setEmail(validationResult.data.email);
          setIsEmailLocked(true);
        }

        // Token is valid - show the form
        setValidatingInviteToken(false);
      } catch (error) {
        console.error('Error validating invite token:', error);
        processedInviteTokenRef.current = null;

        // Remove the invite param from URL before navigating
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.delete('invite');
        window.history.replaceState({}, '', newUrl.toString());

        navigate('/invalid-invitation?error=Invalid', {
          replace: true,
        });
      }
    };

    handleInviteToken();
  }, [location.search]);

  // ============================================================================
  // APP INVITE TOKEN HANDLING (for new organization signups)
  // ============================================================================
  useEffect(() => {
    const urlParams = new URLSearchParams(location.search);
    const appInviteToken = urlParams.get('appinvite');

    // Only process on /create-account route
    if (location.pathname !== '/create-account') return;
    if (!appInviteToken || !appInviteToken.trim()) return;
    if (processedAppInviteTokenRef.current === appInviteToken.trim()) {
      return;
    }

    // Skip if we already have a pending signup invite
    if (sessionStorage.getItem('pendingSignupInviteToken')) {
      setValidatingInviteToken(false);
      return;
    }

    const handleAppInviteToken = async () => {
      setValidatingInviteToken(true);
      const tokenValue = appInviteToken.trim();
      try {
        processedAppInviteTokenRef.current = tokenValue;

        // SECURITY: Check rate limit before processing (stricter for platform-level signup invites)
        const userIp = await getUserIpAddress();
        const rateLimitCheck = await checkInviteRateLimit({
          ipAddress: userIp,
          inviteToken: tokenValue,
          windowMinutes: 10,
          maxAttempts: 3,
        });

        if (!rateLimitCheck.allowed) {
          console.warn('⚠️ Signup invite rate limit exceeded:', rateLimitCheck);
          processedAppInviteTokenRef.current = null;

          const newUrl = new URL(window.location.href);
          newUrl.searchParams.delete('appinvite');
          window.history.replaceState({}, '', newUrl.toString());

          toast({
            title: 'Too Many Attempts',
            description: rateLimitCheck.reason,
            variant: 'destructive',
          });
          setValidatingInviteToken(false);
          return;
        }

        // Sign out existing user if any
        const session = await authService.getSession();
        if (session) {
          await authService.signOut();
          clearAuthState();
        }

        // Validate the signup invite token
        const validationResult = await validateSignupInviteToken(tokenValue);

        if (validationResult.success && validationResult.data) {
          // Log successful validation attempt
          logInviteAttempt({
            ipAddress: userIp,
            userId: null,
            inviteToken: tokenValue,
            success: true,
          });

          // Store the validated signup invite for use after OTP verification
          sessionStorage.setItem('pendingSignupInviteToken', tokenValue);
          sessionStorage.setItem('pendingSignupInviteEmail', validationResult.data.email);

          // Suggest the invite's email; any address may sign up with the link.
          if (validationResult.data.email) formState.setEmail(validationResult.data.email);

          // Remove the appinvite param from URL
          const newUrl = new URL(window.location.href);
          newUrl.searchParams.delete('appinvite');
          window.history.replaceState({}, '', newUrl.toString());

          // Token is valid - show the form
          setValidatingInviteToken(false);
        } else {
          // Log failed validation attempt
          logInviteAttempt({
            ipAddress: userIp,
            userId: null,
            inviteToken: tokenValue,
            success: false,
            errorMessage: validationResult.error?.message,
          });

          // Navigate to the invalid invitation page with error type
          const errorType = validationResult.error?.type || 'Invalid';

          processedAppInviteTokenRef.current = null;

          // Remove the appinvite param from URL before navigating
          const newUrl = new URL(window.location.href);
          newUrl.searchParams.delete('appinvite');
          window.history.replaceState({}, '', newUrl.toString());

          navigate(`/invalid-invitation?error=${errorType}&type=signup`, {
            replace: true,
          });
        }
      } catch (error) {
        console.error('Error validating app invite token:', error);

        // Log the exception as a failed attempt
        getUserIpAddress().then(ip => {
          logInviteAttempt({
            ipAddress: ip,
            userId: null,
            inviteToken: tokenValue,
            success: false,
            errorMessage: error instanceof Error ? error.message : 'Unknown error',
          });
        }).catch(() => {});

        processedAppInviteTokenRef.current = null;

        // Remove the appinvite param from URL before navigating
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.delete('appinvite');
        window.history.replaceState({}, '', newUrl.toString());

        navigate('/invalid-invitation?error=Invalid&type=signup', {
          replace: true,
        });
      }
    };

    handleAppInviteToken();
  }, [location.search, location.pathname]);

  // ============================================================================
  // STATE RESTORATION
  // ============================================================================
  useEffect(() => {
    if (authFlow.redirectingRef.current) return;

    const restoreState = async () => {
      const savedState = loadAuthState();

      if (savedState) {
        const session = await authService.getSession();
        // getSession only reads the browser; getUser asks the server whether that user still exists.
        const { data: { user: liveUser } } = session ? await supabase.auth.getUser() : { data: { user: null } };
        if (session && !liveUser) await supabase.auth.signOut().catch(() => {});

        if (!session || !liveUser || (savedState.userId && session.user.id !== savedState.userId)) {
          clearAuthState();
          // Also clear temp signup data to prevent OTP state from being restored
          tempSignupService.clear();
        } else {
          if (savedState.email) formState.setEmail(savedState.email);
          if (savedState.userId) authFlow.setUserId(savedState.userId);
          if (savedState.fullName) formState.setFullName(savedState.fullName);
          if (savedState.orgName) formState.setOrgName(savedState.orgName);
          if (savedState.organizationId) authFlow.setOrganizationId(savedState.organizationId);

          if (savedState.step && savedState.step !== 'auth') {
            // The saved step can be stale (finished elsewhere, data changed); ask the server what's left.
            const next = await onboardingStateHelpers.determineOnboardingStep(session.user.id);
            if (!next) {
              clearAuthState();
              navigate('/dashboard', { replace: true });
              return;
            }
            authFlow.setStep(next as any);
          }
          return;
        }
      } else {
        // loadAuthState() returned null - check for interrupted signup flow
        const tempData = tempSignupService.get();
        if (tempData && tempData.otpSent) {
          // User was in OTP verification but got interrupted (reload/navigation)
          // Show recovery prompt instead of auto-navigating to OTP or clearing
          console.log('[Auth] Detected interrupted signup flow, showing recovery prompt');
          formState.setEmail(tempData.email);
          formState.setFullName(tempData.fullName);
          authFlow.setStep('signup-recovery');
          return;
        }
      }

      // Only restore from tempSignupService if user hasn't sent OTP yet
      // This allows pre-filled form data to persist, but prevents OTP loop
      const tempData = tempSignupService.get();
      if (tempData && !tempData.otpSent) {
        formState.setEmail(tempData.email);
        formState.setFullName(tempData.fullName);
      }
    };

    restoreState();
  }, []);

  // ============================================================================
  // ONBOARDING COMPLETION CHECK
  // ============================================================================
  useEffect(() => {
    const checkOnboardingCompletion = async () => {
      if (authFlow.step !== 'auth') return;
      if (authFlow.redirectingRef.current) return;

      const session = await authService.getSession();
      if (!session) return;

      try {
        const { data: membership } = await supabase
          .from('memberships')
          .select('id, status')
          .eq('user_id', session.user.id)
          .eq('status', 'Active')
          .maybeSingle();

        const { data: profile } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', session.user.id)
          .maybeSingle();

        const typedProfile = profile as { full_name?: string } | null;

        if (typedProfile?.full_name && membership) {
          authFlow.redirectingRef.current = true;
          clearAuthState();
          setTimeout(() => {
            redirectAfterAuth(navigate);
          }, 500);
        } else if (!membership && !loadAuthState() && !/[?&](app)?invite=/.test(window.location.search)) {
          // Signed in but no org and no saved step: usually just back from Google.
          const result = await resumeSignedIn(session.user, !!typedProfile?.full_name, queryClient);
          if (result === 'joined') {
            authFlow.redirectingRef.current = true;
            redirectAfterAuth(navigate);
          } else if (result === 'organization') {
            setShowInviteRequired(false);
            authFlow.setUserId(session.user.id);
            authFlow.setStep('organization');
            saveAuthState({ step: 'organization', userId: session.user.id });
          } else {
            await supabase.auth.signOut().catch(() => {});
            setFormError(`No invitation found for ${session.user.email}. Open your invitation link, then continue with Google.`);
          }
        }
      } catch (error) {
        console.error('Error checking onboarding completion:', error);
      }
    };

    checkOnboardingCompletion();
  }, [authFlow.step]);

  // ============================================================================
  // EVENT HANDLERS
  // ============================================================================

  const onAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleAuth({
      email: formState.email,
      password: formState.password,
      firstName: formState.firstName,
      lastName: formState.lastName,
      isSignUp: authFlow.isSignUp,
      setFullName: formState.setFullName,
      setUserId: authFlow.setUserId,
      setStep: authFlow.setStep,
      setLoading: authFlow.setLoading,
      redirectingRef: authFlow.redirectingRef,
      navigate,
      toast,
      saveAuthState,
      clearAuthState,
    });
  };

  const onOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const pendingInviteToken = sessionStorage.getItem('pendingInviteToken');
    const pendingOrgId = sessionStorage.getItem('pendingOrganizationId');

    if (pendingOrgId && !formState.organizationId) {
      formState.setOrganizationId(pendingOrgId);
    }

    const effectiveOrgId = formState.organizationId || pendingOrgId || undefined;
    const isInviteeCheck = !!(pendingInviteToken && effectiveOrgId);

    if (otpAttempts >= MAX_OTP_ATTEMPTS) {
      setFormError("Too many attempts. Resend a new code to continue.");
      return;
    }

    setFormError(null);
    const result = await handleOtpVerification({
      email: formState.email,
      otpCode: formState.otpCode,
      fullName: formState.fullName,
      setUserId: authFlow.setUserId,
      setStep: authFlow.setStep,
      setLoading: authFlow.setLoading,
      toast,
      saveAuthState,
      isInvitee: isInviteeCheck,
      organizationId: effectiveOrgId,
    });

    if (!result.success) {
      const newAttempts = otpAttempts + 1;
      setOtpAttempts(newAttempts);

      // Keep a specific error from the handler (rate limit, setup failure) over the generic one.
      const remainingAttempts = MAX_OTP_ATTEMPTS - newAttempts;
      setFormError(prev => prev ?? (remainingAttempts <= 0
        ? "That code didn't work. Resend a new code to try again."
        : `That code didn't work. Please try again. ${remainingAttempts} ${remainingAttempts === 1 ? 'attempt' : 'attempts'} left.`));
      return;
    }

    setOtpAttempts(0);

    if (result.success && isInviteeCheck && result.userId && effectiveOrgId && pendingInviteToken) {
      await handleInviteJoin({
        userId: result.userId,
        organizationId: effectiveOrgId,
        inviteToken: pendingInviteToken,
        setLoading: authFlow.setLoading,
        navigate,
        toast,
        queryClient,
      });

      sessionStorage.removeItem('pendingInviteToken');
      sessionStorage.removeItem('pendingOrganizationId');
      sessionStorage.removeItem('pendingInviteEmail');
    }
  };

  const onResendCode = async () => {
    const { error } = await authService.resendOtp(formState.email);

    if (error) {
      const waitTimeMatch = error.message?.match(/after (\d+) seconds/);

      if (waitTimeMatch && waitTimeMatch[1]) {
        setFormError(`You can request another code in ${parseInt(waitTimeMatch[1], 10)} seconds.`);
      } else if (error.message?.includes('rate limit')) {
        setFormError("Please wait 60 seconds before requesting another code.");
      } else {
        setFormError(error.message || "Couldn't resend the code. Please try again.");
      }
      // Throw so OtpVerificationForm knows resend failed and won't show success overlay
      throw new Error(error.message || "Failed to resend code");
    }

    const tempData = tempSignupService.get();
    if (tempData) {
      tempSignupService.markOtpSent();
    }

    setOtpAttempts(0);
    setFormError(null);
  };

  const onOrganizationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleOrganizationSubmit({
      userId: authFlow.userId,
      orgName: formState.orgName,
      industry: formState.industry,
      foundVia: formState.foundVia,
      submissionInProgress: authFlow.submissionInProgress,
      setSubmissionInProgress: authFlow.setSubmissionInProgress,
      setOrganizationId: authFlow.setOrganizationId,
      setStep: authFlow.setStep,
      setLoading: authFlow.setLoading,
      navigate,
      toast,
      saveAuthState,
    });

    if (authFlow.userId) {
      queryClient.invalidateQueries({
        queryKey: queryKeys.organization.byUser(authFlow.userId)
      });
    }
  };

  const onCompanyInfoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleCompanyInfoSubmit({
      userId: authFlow.userId,
      organizationId: authFlow.organizationId,
      companyPhone: companyInfo.companyPhone,
      companyFax: companyInfo.companyFax,
      companyAddress: companyInfo.companyAddress,
      companyWebsite: companyInfo.companyWebsite,
      industry: formState.industry,
      foundVia: formState.foundVia,
      setLoading: authFlow.setLoading,
      toast,
      clearAuthState,
      redirectAfterAuth: () => redirectAfterAuth(navigate),
      navigate,
    });
  };

  // Recovery flow handlers
  const onRecoveryContinue = async () => {
    // Resend OTP and navigate to verification
    const { error } = await authService.resendOtp(formState.email);

    if (error) {
      setFormError(error.message || "Couldn't send a code. Try again or start over.");
      throw error;
    }

    // Update temp signup to mark OTP as sent with fresh timestamp
    const tempData = tempSignupService.get();
    if (tempData) {
      tempSignupService.store({
        email: tempData.email,
        password: tempData.password,
        fullName: tempData.fullName,
      });
      tempSignupService.markOtpSent();
    }

    setOtpAttempts(0);
    authFlow.setStep('verify-otp');
    saveAuthState({ step: 'verify-otp', email: formState.email, fullName: formState.fullName });
  };

  const onRecoveryStartOver = () => {
    // Clear all temp data and go back to signup form
    tempSignupService.clear();
    clearAuthState();
    sessionStorage.removeItem('pendingSignupInviteToken');
    sessionStorage.removeItem('pendingSignupInviteEmail');
    formState.setEmail('');
    formState.setFullName('');
    formState.setPassword('');
    formState.setOtpCode('');
    setIsEmailLocked(false);
    authFlow.setStep('auth');
    navigate('/create-account');
  };

  // Sign out and switch to different account
  const handleSwitchAccount = async () => {
    try {
      // Sign out from Supabase if authenticated
      await supabase.auth.signOut();
    } catch (error) {
      console.error('Error signing out:', error);
    }

    // Clear all state
    tempSignupService.clear();
    clearAuthState();
    sessionStorage.removeItem('pendingSignupInviteToken');
    sessionStorage.removeItem('pendingSignupInviteEmail');
    sessionStorage.removeItem('pendingInviteToken');
    sessionStorage.removeItem('pendingOrganizationId');
    sessionStorage.removeItem('pendingInviteEmail');
    formState.setEmail('');
    formState.setFullName('');
    formState.setPassword('');
    formState.setOtpCode('');
    formState.setOrgName('');
    companyInfo.setCompanyPhone('');
    companyInfo.setCompanyFax('');
    companyInfo.setCompanyAddress('');
    companyInfo.setCompanyWebsite('');
    formState.setIndustry('');
    formState.setFoundVia('');
    setIsEmailLocked(false);

    // Navigate to sign-in
    authFlow.setStep('auth');
    navigate('/sign-in');
  };

  // ============================================================================
  // RENDER HELPERS
  // ============================================================================

  const getStepTitle = () => {
    if (authFlow.step === "auth") return authFlow.isSignUp ? "Create your account" : "Welcome back";
    if (authFlow.step === "signup-recovery") return "Welcome back";
    if (authFlow.step === "verify-otp") return "Verify your email";
    if (authFlow.step === "organization") return "Set up your organization";
    if (authFlow.step === "company-info") return "Company details";
    return "";
  };

  const getStepSubtitle = () => {
    if (authFlow.step === "auth") return authFlow.isSignUp
      ? "You'll be quoting in a few minutes."
      : "Your quotes and jobs are right where you left them.";
    if (authFlow.step === "signup-recovery") return "You have a signup to finish.";
    if (authFlow.step === "verify-otp") return `We sent a code to ${formState.email}.`;
    if (authFlow.step === "organization") return "This is the name your team and customers will see.";
    if (authFlow.step === "company-info") return "These go on your proposals. Fill in what you have.";
    return "";
  };

  // ============================================================================
  // RENDER
  // ============================================================================

  // Show loading state while validating invite token to prevent form flash
  if (validatingInviteToken) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[var(--content-bg)]" role="status">
        <QwohterMark size={36} breathing />
        <p className="text-sm text-[var(--content-muted-text)]">Checking your invitation…</p>
      </div>
    );
  }

  // /create-account without an invite
  if (showInviteRequired) return <InviteRequiredScreen />;

  const onboarding = authFlow.step === "verify-otp" || authFlow.step === "organization" || authFlow.step === "company-info";

  return (
    <AuthShell
      title={getStepTitle()}
      subtitle={getStepSubtitle()}
      wide={authFlow.step === "company-info"}
      progress={authFlow.step !== "auth" && authFlow.step !== "signup-recovery" && (
        <OnboardingProgress currentStep={authFlow.step} isSignUp={authFlow.isSignUp} isInvitee={isInvitee} />
      )}
    >
      {/* Auth Form (Sign-in / Sign-up) */}
      {authFlow.step === "auth" && (
        <AuthForm
          isSignUp={authFlow.isSignUp}
          email={formState.email}
          password={formState.password}
          firstName={formState.firstName}
          lastName={formState.lastName}
          loading={authFlow.loading}
          isEmailLocked={isEmailLocked}
          error={formError}
          onEmailChange={formState.setEmail}
          onPasswordChange={formState.setPassword}
          onFirstNameChange={formState.setFirstName}
          onLastNameChange={formState.setLastName}
          onSubmit={onAuthSubmit}
        />
      )}

      {/* Signup Recovery Prompt - shown when user returns with interrupted OTP flow */}
      {authFlow.step === "signup-recovery" && (
        <SignupRecoveryPrompt
          email={formState.email}
          fullName={formState.fullName}
          loading={authFlow.loading}
          onContinue={onRecoveryContinue}
          onStartOver={onRecoveryStartOver}
        />
      )}
      {authFlow.step === "signup-recovery" && (
        <InlineError message={formError} className="mt-4" />
      )}

      {/* OTP Verification Form */}
      {authFlow.step === "verify-otp" && (
        <OtpVerificationForm
          otpCode={formState.otpCode}
          loading={authFlow.loading}
          onOtpCodeChange={formState.setOtpCode}
          onSubmit={onOtpSubmit}
          onResendCode={onResendCode}
          error={formError}
        />
      )}

      {/* Organization Setup Form */}
      {authFlow.step === "organization" && (
        <OrganizationSetupForm
          orgName={formState.orgName}
          loading={authFlow.loading}
          onOrgNameChange={formState.setOrgName}
          onSubmit={onOrganizationSubmit}
          error={formError}
        />
      )}

      {/* Company Info Form */}
      {authFlow.step === "company-info" && (
        <CompanyInfoSetupForm
          phone={companyInfo.companyPhone}
          fax={companyInfo.companyFax}
          address={companyInfo.companyAddress}
          website={companyInfo.companyWebsite}
          industry={formState.industry}
          foundVia={formState.foundVia}
          loading={authFlow.loading}
          onPhoneChange={companyInfo.setCompanyPhone}
          onFaxChange={companyInfo.setCompanyFax}
          onAddressChange={companyInfo.setCompanyAddress}
          onWebsiteChange={companyInfo.setCompanyWebsite}
          onIndustryChange={formState.setIndustry}
          onFoundViaChange={formState.setFoundVia}
          onSubmit={onCompanyInfoSubmit}
          error={formError}
        />
      )}

      {onboarding && (
        <button type="button" onClick={handleSwitchAccount} className={`${authLink} mt-6`}>Sign out and use a different account</button>
      )}
    </AuthShell>
  );
};

export default Auth;
