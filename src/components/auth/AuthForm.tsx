import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EnvelopeSimple, Lock, User } from "@phosphor-icons/react";
import { sanitizeInput } from "@/utils/security";
import { validators } from "@/utils/validation";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { useState } from "react";
import { Link } from "react-router-dom";
import { InlineError } from "@/components/common/InlineError";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { AuthButton, SupportLine, authLink } from "@/components/auth/AuthShell";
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

  // noValidate: our own messages, not the browser's "Please fill in this field".
  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <ProviderButtons />
      <div className="flex items-center gap-4 py-2 text-xs text-[var(--content-muted-text)]">
        <span className="h-px flex-1 bg-[var(--content-card-border)]" />
        or continue with email
        <span className="h-px flex-1 bg-[var(--content-card-border)]" />
      </div>

      {isSignUp && (
        <div className="grid grid-cols-2 gap-4">
          <Field icon={User} label="First name" htmlFor="firstName">
            <Input id="firstName" placeholder="First name" value={firstName || ''} onChange={(e) => onFirstNameChange?.(sanitizeInput.string(e.target.value))} required className={cn('pl-10', touched.names && !firstName && invalid)} autoComplete="given-name" />
          </Field>
          <Field icon={User} label="Last name" htmlFor="lastName">
            <Input id="lastName" placeholder="Last name" value={lastName || ''} onChange={(e) => onLastNameChange?.(sanitizeInput.string(e.target.value))} required className={cn('pl-10', touched.names && !lastName && invalid)} autoComplete="family-name" />
          </Field>
          {touched.names && (!firstName || !lastName) && <InlineError className="col-span-2" message="Enter your first and last name" />}
        </div>
      )}

      <div className="space-y-2">
        <Field icon={EnvelopeSimple} label="Email" htmlFor="email">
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
            placeholder="Email"
            required
            disabled={isEmailLocked}
            className={cn('pl-10', isEmailLocked && 'pr-10', touched.email && emailError && invalid)}
            autoComplete="email"
          />
          {isEmailLocked && <Lock className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--content-muted-text)]" aria-label="Set by your invitation" />}
        </Field>
        {touched.email && <InlineError message={emailError} />}
      </div>

      <div className="space-y-2">
        <Field icon={Lock} label="Password" htmlFor="password">
          <PasswordInput
            id="password"
            value={password}
            onChange={(e) => {
              onPasswordChange(sanitizeInput.string(e.target.value));
              // Clear submit error as user types
              if (passwordError) setPasswordError(undefined);
            }}
            onBlur={() => setTouched(prev => ({ ...prev, password: true }))}
            placeholder={isSignUp ? "Create a password" : "Password"}
            required
            className={cn('pl-10', touched.password && passwordError && invalid)}
            autoComplete={isSignUp ? "new-password" : "current-password"}
          />
        </Field>
        {isSignUp && <PasswordStrengthMeter password={password} />}
        <InlineError className="text-xs" message={(touched.password && passwordError) || error} />
      </div>

      <AuthButton type="submit" busy={loading} busyLabel={isSignUp ? "Creating account…" : "Signing in…"}>
        {isSignUp ? "Create account" : "Sign in"}
      </AuthButton>

      {!isSignUp && (
        <p className="text-center text-sm text-[var(--content-muted-text)]">
          Having trouble signing in? <Link to="/forgot-password" className={authLink}>Forgot password?</Link>
        </p>
      )}

      {isSignUp && <Terms />}
      <SupportLine />
    </form>
  );
};

// Leading icon, label kept for screen readers only.
const Field = ({ icon: Icon, label, htmlFor, children }: { icon: React.ElementType; label: string; htmlFor: string; children: React.ReactNode }) => (
  <div className="relative">
    <Label htmlFor={htmlFor} className="sr-only">{label}</Label>
    <Icon className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--content-muted-text)]" aria-hidden />
    {children}
  </div>
);

const Terms = () => (
  <p className="text-xs text-[var(--content-muted-text)]">
    By creating an account you accept our{" "}
    <a href="/terms-of-service" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[var(--content-header-text)]">Terms of Service</a>{" "}
    and{" "}
    <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[var(--content-header-text)]">Privacy Policy</a>.
  </p>
);
