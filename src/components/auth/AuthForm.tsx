import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Lock } from "@phosphor-icons/react";
import { sanitizeInput } from "@/utils/security";
import { validators } from "@/utils/validation";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { InlineError } from "@/components/common/InlineError";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { AuthButton, authLink } from "@/components/auth/AuthShell";
import { ProviderButtons } from "@/components/auth/ProviderButtons";
import { cn } from "@/lib/utils";

interface AuthFormProps {
  isSignUp: boolean;
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  loading: boolean;
  onEmailChange: (email: string) => void;
  onPasswordChange: (password: string) => void;
  onFirstNameChange?: (firstName: string) => void;
  onLastNameChange?: (lastName: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  isEmailLocked?: boolean;
  error?: string | null;
}

export const AuthForm: React.FC<AuthFormProps> = ({
  isSignUp,
  email,
  password,
  firstName,
  lastName,
  loading,
  onEmailChange,
  onPasswordChange,
  onFirstNameChange,
  onLastNameChange,
  onSubmit,
  isEmailLocked = false,
  error,
}) => {
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [touched, setTouched] = useState({ email: false, password: false, names: false });
  const [params] = useSearchParams();
  const [emailChosen, setEmailChosen] = useState(false);
  // Providers lead; email opens on request, for a locked team-invite email, or a link with ?method=email.
  const emailOpen = emailChosen || isEmailLocked || params.get('method') === 'email';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // Validate all fields on submit
    const emailValidation = validators.email(email);
    const emailErr = emailValidation.isValid ? undefined : emailValidation.error;
    setEmailError(emailErr);

    let passwordErr: string | undefined;
    if (isSignUp) {
      const passwordValidation = validators.password(password);
      passwordErr = passwordValidation.isValid ? undefined : passwordValidation.error;
    } else if (!password) {
      passwordErr = 'Password is required';
    }
    setPasswordError(passwordErr);

    setTouched({ email: true, password: true, names: true });

    if (emailErr || passwordErr || (isSignUp && (!firstName || !lastName))) {
      return;
    }

    onSubmit(e);
  };

  const invalid = 'border-red-600 focus:border-red-600 focus:ring-red-600';

  if (!emailOpen) {
    return (
      <div className="space-y-4">
        <ProviderButtons />
        <button type="button" onClick={() => setEmailChosen(true)} className={cn(authLink, "block w-fit mx-auto text-sm font-normal text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]")}>
          Continue with email
        </button>
        <InlineError className="text-xs" message={error} />
        {isSignUp && <Terms />}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <ProviderButtons />
      <div className="flex items-center gap-4 text-xs text-[var(--content-muted-text)]">
        <span className="h-px flex-1 bg-[var(--content-border)]" />
        or
        <span className="h-px flex-1 bg-[var(--content-border)]" />
      </div>

      {isSignUp && (
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="firstName">First name</Label>
            <Input id="firstName" value={firstName || ''} onChange={(e) => onFirstNameChange?.(sanitizeInput.string(e.target.value))} required className={touched.names && !firstName ? invalid : ''} autoComplete="given-name" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="lastName">Last name</Label>
            <Input id="lastName" value={lastName || ''} onChange={(e) => onLastNameChange?.(sanitizeInput.string(e.target.value))} required className={touched.names && !lastName ? invalid : ''} autoComplete="family-name" />
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="email">Email address</Label>
        <div className="relative">
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => {
              if (isEmailLocked) return;
              const newEmail = sanitizeInput.email(e.target.value);
              onEmailChange(newEmail);
              // While typing, only clear an error; a half-typed address isn't wrong yet.
              if (emailError && validators.email(newEmail).isValid) setEmailError(undefined);
            }}
            onBlur={() => {
              // Judge it on leaving the field; an empty one waits for submit.
              if (email) {
                const validation = validators.email(email);
                setEmailError(validation.isValid ? undefined : validation.error);
              }
              setTouched(prev => ({ ...prev, email: true }));
            }}
            placeholder="you@company.com"
            required
            disabled={isEmailLocked}
            className={touched.email && emailError ? invalid : ''}
            autoComplete="email"
          />
          {isEmailLocked && <Lock className="absolute right-3 top-3 h-4 w-4 text-[var(--content-muted-text)]" aria-label="Set by your invitation" />}
        </div>
        {touched.email && <InlineError message={emailError} />}
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <PasswordInput
          id="password"
          value={password}
          onChange={(e) => {
            onPasswordChange(sanitizeInput.string(e.target.value));
            // Clear submit error as user types
            if (passwordError) setPasswordError(undefined);
          }}
          onBlur={() => setTouched(prev => ({ ...prev, password: true }))}
          placeholder={isSignUp ? "Create a password" : "Your password"}
          required
          className={touched.password && passwordError ? invalid : ''}
          autoComplete={isSignUp ? "new-password" : "current-password"}
        />
        {isSignUp && <PasswordStrengthMeter password={password} />}
        <InlineError className="text-xs" message={(touched.password && passwordError) || error} />
      </div>

      <AuthButton type="submit" busy={loading} busyLabel={isSignUp ? "Creating account…" : "Signing in…"}>
        {isSignUp ? "Create account" : "Sign in"}
      </AuthButton>

      {!isSignUp && <Link to="/forgot-password" className={cn(authLink, "block w-fit mx-auto text-xs font-normal text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]")}>Forgot password?</Link>}

      {isSignUp && <Terms />}
    </form>
  );
};

const Terms = () => (
  <p className="text-xs text-[var(--content-muted-text)]">
    By creating an account you accept our{" "}
    <a href="/terms-of-service" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[var(--content-header-text)]">Terms of Service</a>{" "}
    and{" "}
    <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[var(--content-header-text)]">Privacy Policy</a>.
  </p>
);
