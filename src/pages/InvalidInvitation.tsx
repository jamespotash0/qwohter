/**
 * Invalid Invitation Page
 * Displayed when a user tries to access an invitation link that is:
 * - Already used
 * - Expired
 * - Revoked
 * - Invalid/Not found
 * - For a different email (EmailMismatch)
 */

import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthButton, AuthShell } from '@/components/auth/AuthShell';
import * as authService from '@/auth/services/authService';

// Error type matches the capitalized types from inviteTokens.ts
type InvitationErrorType = 'Used' | 'Expired' | 'Revoked' | 'NotFound' | 'Invalid' | 'EmailMismatch';

const VALID_ERROR_TYPES: InvitationErrorType[] = ['Used', 'Expired', 'Revoked', 'NotFound', 'Invalid', 'EmailMismatch'];

/**
 * Get error-specific messaging based on the error type
 */
const getErrorContent = (
  errorType: InvitationErrorType,
  isSignupInvite: boolean,
  inviteEmail?: string | null,
  currentEmail?: string | null,
) => {
  // Different messaging for signup invites (new org) vs team invites (join existing org)
  const contactEntity = isSignupInvite ? 'support' : "your organization's administrator";

  switch (errorType) {
    case 'EmailMismatch':
      return {
        title: "Wrong account",
        description: `This invitation is for ${inviteEmail || 'a different email'}. You're currently signed in as ${currentEmail || 'a different account'}.`,
        helpText: 'Sign out and accept the invitation with the correct account, or go back to your dashboard.',
      };
    case 'Used':
      return {
        title: "This invitation has been used",
        description: isSignupInvite
          ? "This signup invitation link has already been used to create an account."
          : "This invitation link has already been accepted by another user.",
        helpText: `If you believe this is an error, please contact ${contactEntity} for a new invitation.`,
      };
    case 'Expired':
      return {
        title: "This invitation has expired",
        description: isSignupInvite
          ? "Signup invitation links are valid for 7 days. This one is no longer active."
          : "Invitation links are valid for 24 hours. This one is no longer active.",
        helpText: `Please contact ${contactEntity} to receive a new invitation.`,
      };
    case 'Revoked':
      return {
        title: "This invitation has been revoked",
        description: "The administrator has cancelled this invitation.",
        helpText: `Please contact ${contactEntity} if you still need access.`,
      };
    case 'NotFound':
    case 'Invalid':
    default:
      return {
        title: "Invalid invitation link",
        description: "This invitation link is invalid or has been removed.",
        helpText: `Please contact ${contactEntity} for a valid invitation.`,
      };
  }
};

const InvalidInvitation: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Read error info from URL query params (reliable, survives state loss)
  const rawError = searchParams.get('error');
  const errorType: InvitationErrorType = VALID_ERROR_TYPES.includes(rawError as InvitationErrorType)
    ? (rawError as InvitationErrorType)
    : 'Invalid';
  const isSignupInvite = searchParams.get('type') === 'signup';
  const isEmailMismatch = errorType === 'EmailMismatch';

  // EmailMismatch-specific params
  const inviteEmail = searchParams.get('inviteEmail');
  const currentEmail = searchParams.get('currentEmail');

  // Direct access without ?error= param → redirect to landing
  const isValidAccess = !!rawError;

  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Check if user is signed in (for button display)
  useEffect(() => {
    authService.getSession().then((session) => {
      setIsSignedIn(!!session);
    });
  }, []);

  // Protect against direct URL access without error param
  useEffect(() => {
    if (!isValidAccess) {
      navigate('/', { replace: true });
    }
  }, [isValidAccess, navigate]);

  const handleGoToHome = () => {
    window.location.href = '/';
  };

  const handleGoToDashboard = () => {
    navigate('/dashboard', { replace: true });
  };

  const handleContact = () => {
    if (isSignupInvite) {
      window.location.href = 'mailto:support@qwohter.com?subject=Request%20for%20New%20Signup%20Invitation';
    } else {
      window.location.href = 'mailto:?subject=Request%20for%20New%20Invitation%20Link';
    }
  };

  /**
   * Sign out and redirect to accept the invite with the correct account.
   * The invite token was stored in sessionStorage by Auth.tsx before navigating here.
   */
  const handleSignOutAndAccept = async () => {
    setIsSigningOut(true);
    try {
      const storedToken = sessionStorage.getItem('mismatchInviteToken');
      await authService.signOut();

      if (storedToken) {
        // Redirect to create-account with the invite token so the flow restarts
        sessionStorage.removeItem('mismatchInviteToken');
        window.location.href = `/create-account?invite=${encodeURIComponent(storedToken)}`;
      } else {
        // Fallback: no token stored, just go to home
        window.location.href = '/';
      }
    } catch (err) {
      console.error('Sign out failed:', err);
      setIsSigningOut(false);
    }
  };

  // Redirecting
  if (!isValidAccess) return null;

  const content = getErrorContent(errorType, isSignupInvite, inviteEmail, currentEmail);

  return (
    <AuthShell title={content.title} subtitle={content.description}>
      <p className="mb-6 text-sm">{content.helpText}</p>
      <div className="space-y-3">
        {isEmailMismatch ? (
          <>
            <AuthButton onClick={handleSignOutAndAccept} busy={isSigningOut} busyLabel="Signing out…">Sign out and accept</AuthButton>
            <AuthButton variant="outline" onClick={handleGoToDashboard}>Go to Dashboard</AuthButton>
          </>
        ) : (
          <>
            <AuthButton onClick={isSignedIn ? handleGoToDashboard : handleGoToHome}>{isSignedIn ? 'Go to Dashboard' : 'Back to Qwohter'}</AuthButton>
            <AuthButton variant="outline" onClick={handleContact}>{isSignupInvite ? 'Contact support' : 'Contact your administrator'}</AuthButton>
          </>
        )}
      </div>
    </AuthShell>
  );
};

export default InvalidInvitation;
