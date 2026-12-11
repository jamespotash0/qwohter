import { useState } from "react";
import { Link } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthButton, AuthShell, authLink } from "@/components/auth/AuthShell";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/common/InlineError";
import { useResetPassword } from "@/auth";
import { sanitizeInput } from "@/utils/security";
import { validators } from "@/utils/validation";

const ForgotPassword = () => {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { mutate: resetPassword, isPending: loading } = useResetPassword();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validators.email(email);
    if (!check.isValid) return setError(check.error ?? 'Enter your email address');

    resetPassword(
      email,
      {
        onSuccess: () => setSent(true),
        onError: (err: any) => setError(err.message || "Couldn't send the reset email. Please try again."),
      }
    );
  };

  return (
    <AuthShell
      headline={["Don't worry, we've got you.", "Reset your password in seconds."]}
      title={sent ? "Check your email" : "Forgot your password?"}
      subtitle={sent ? `If ${email} has an account, a reset link is on its way.` : "Enter your email address and we'll send you a link to reset it."}
    >
      {sent ? (
        <AuthButton variant="outline" onClick={() => setSent(false)}>Send another email</AuthButton>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="email">Email address</Label>
            <Input id="email" type="email" value={email} onChange={(e) => { setEmail(sanitizeInput.email(e.target.value)); setError(null); }} placeholder="you@company.com" autoComplete="email" required />
            <InlineError message={error} />
          </div>
          <AuthButton type="submit" busy={loading} busyLabel="Sending…">Send reset link</AuthButton>
        </form>
      )}
      <Link to="/sign-in" className={cn(authLink, "mt-6 block w-fit mx-auto text-xs font-normal text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]")}>Back to sign in</Link>
    </AuthShell>
  );
};

export default ForgotPassword;
