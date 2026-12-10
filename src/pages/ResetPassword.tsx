import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Label } from "@/components/ui/label";
import { AuthButton, AuthShell } from "@/components/auth/AuthShell";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { InlineError } from "@/components/common/InlineError";
import { useSignOut } from "@/auth";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeInput } from "@/utils/security";

const ResetPassword = () => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const { mutate: signOut } = useSignOut();

  useEffect(() => {
    let cancelled = false;

    const invalidLink = () => {
      if (cancelled) return;
      setSessionError('Reset links work once and expire after a short time.');
    };

    // The Supabase client is configured with flowType 'pkce' + detectSessionInUrl, so it
    // automatically exchanges the recovery link's `?code=` for a session and fires
    // PASSWORD_RECOVERY. Listen for that event in case it lands before this component mounts,
    // we also proactively check getSession() below.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
        setSessionError(null);
        setSessionReady(true);
      }
    });

    const handleSessionSetup = async () => {
      const hashParams = new URLSearchParams(window.location.hash.substring(1));

      // Supabase redirects here with an error in the URL when the link is expired/already used
      // (e.g. consumed by an email security scanner). Surface it instead of spinning.
      const errorCode =
        hashParams.get('error_code') || searchParams.get('error_code') ||
        hashParams.get('error') || searchParams.get('error');
      if (errorCode) {
        invalidLink();
        return;
      }

      // Legacy implicit-flow links carry tokens directly in the hash/query.
      const accessToken = hashParams.get('access_token') || searchParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token') || searchParams.get('refresh_token');
      if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (cancelled) return;
        if (error) {
          console.error('Error setting session:', error);
          setSessionError('There was an issue with your reset link. Please request a new password reset.');
          return;
        }
        setSessionReady(true);
        return;
      }

      // PKCE flow: detectSessionInUrl has already exchanged `?code=` and stripped it from the
      // URL, so the recovery session should already exist. Confirm it.
      const { data, error } = await supabase.auth.getSession();
      if (cancelled) return;
      if (error) {
        console.error('Session check error:', error);
        setSessionError('Session validation failed. Please try the reset link again.');
        return;
      }
      if (data.session) {
        setSessionReady(true);
        return;
      }

      invalidLink();
    };

    handleSessionSetup();

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [searchParams]);

  const validatePassword = (password: string) => {
    const minLength = password.length >= 8;
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumbers = /\d/.test(password);

    return {
      isValid: minLength && hasUpperCase && hasLowerCase && hasNumbers,
      errors: [
        !minLength && "At least 8 characters",
        !hasUpperCase && "One uppercase letter",
        !hasLowerCase && "One lowercase letter",
        !hasNumbers && "One number"
      ].filter(Boolean)
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!password || !confirmPassword) return;

    // The submit button is disabled until these hold; this guards Enter-key submits.
    if (!validatePassword(password).isValid || password !== confirmPassword || !sessionReady) return;

    setSubmitError(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: password
      });

      if (error) {
        console.error('Password update error:', error);

        if (error.message.includes('Auth session missing')) {
          throw new Error('Your session has expired. Please request a new password reset link.');
        }

        throw error;
      }

      signOut(undefined, {
        onSuccess: () => {
          console.log('User signed out after password reset');
        },
        onError: (error) => {
          console.error('Error signing out after password reset:', error);
        }
      });

      setSuccess(true);

      setTimeout(() => {
        navigate("/sign-in?method=email");
      }, 3000);

    } catch (error: any) {
      console.error('Password reset error:', error);
      setSubmitError(error.message || "Couldn't update your password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const passwordValidation = validatePassword(password);

  const expired = !!sessionError && !sessionReady;
  const matches = password === confirmPassword;

  return (
    <AuthShell
      headline={["Create a strong password", "to keep your account secure."]}
      title={success ? "Password updated" : expired ? "This link has expired" : "Reset your password"}
      subtitle={success ? "You've been signed out. Sign in with your new password." : expired ? sessionError : "Choose a new password for your account."}
    >
      {expired ? (
        <AuthButton onClick={() => navigate("/forgot-password")}>Send a new link</AuthButton>
      ) : success ? (
        <AuthButton onClick={() => navigate("/sign-in?method=email")}>Continue to sign in</AuthButton>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <PasswordInput id="password" value={password} onChange={(e) => setPassword(sanitizeInput.string(e.target.value))} autoComplete="new-password" required />
            {password && !passwordValidation.isValid && (
              <p className="text-xs text-[var(--content-muted-text)]">Still needs: {passwordValidation.errors.join(", ").toLowerCase()}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirm new password</Label>
            <PasswordInput id="confirmPassword" value={confirmPassword} onChange={(e) => setConfirmPassword(sanitizeInput.string(e.target.value))} autoComplete="new-password" required />
            {confirmPassword && !matches && <p className="text-xs text-[var(--content-muted-text)]">The passwords don't match yet.</p>}
          </div>
          <InlineError message={submitError} />
          <AuthButton type="submit" busy={loading} busyLabel="Updating…" disabled={!passwordValidation.isValid || !matches || !sessionReady}>
            {sessionReady ? "Update password" : "Checking your link…"}
          </AuthButton>
        </form>
      )}
    </AuthShell>
  );
};

export default ResetPassword;
