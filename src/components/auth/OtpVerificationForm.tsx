import { useState, useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check } from "@phosphor-icons/react";
import { InlineError } from "@/components/common/InlineError";
import { AuthButton, SupportLine, authLink } from "@/components/auth/AuthShell";
import { cn } from "@/lib/utils";

interface OtpVerificationFormProps {
  otpCode: string;
  loading: boolean;
  onOtpCodeChange: (code: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onResendCode: () => Promise<void>;
  error?: string | null;
}

export const OtpVerificationForm: React.FC<OtpVerificationFormProps> = ({
  otpCode,
  loading,
  onOtpCodeChange,
  onSubmit,
  onResendCode,
  error,
}) => {
  const [resendLoading, setResendLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Format display value with dash (XXX-XXX)
  const formatForDisplay = (digits: string): string => {
    if (digits.length <= 3) return digits;
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}`;
  };

  const [displayValue, setDisplayValue] = useState(formatForDisplay(otpCode));

  // Sync display value when otpCode changes externally
  useEffect(() => {
    setDisplayValue(formatForDisplay(otpCode));
  }, [otpCode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown(prev => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasteData = e.clipboardData.getData('text');
    const digits = pasteData.replace(/\D/g, '').slice(0, 6);
    onOtpCodeChange(digits);
  };

  const handleResendCode = async () => {
    try {
      setResendLoading(true);
      await onResendCode();

      onOtpCodeChange('');
      setDisplayValue('');
      setResendCooldown(60);
      inputRef.current?.focus();
    } catch (error) {
      console.error('Failed to resend code:', error);
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={onSubmit} className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="otp">6-digit code</Label>
          <Input
            id="otp"
            ref={inputRef}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={displayValue}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
              onOtpCodeChange(digits);
              setDisplayValue(formatForDisplay(digits));
            }}
            onPaste={handlePaste}
            placeholder="000-000"
            autoFocus
            maxLength={7}
            className={cn('h-14 text-center text-2xl font-medium tabular-nums tracking-[0.2em]', error && 'border-red-600 focus:border-red-600 focus:ring-red-600')}
          />
          <InlineError message={error} />
        </div>
        <AuthButton type="submit" busy={loading} busyLabel="Verifying…" disabled={otpCode.length !== 6}>Verify email</AuthButton>
      </form>

      <p className="text-sm text-[var(--content-muted-text)]" role="status">
        {resendCooldown > 0 ? (
          <span className="ask-enter inline-flex items-center gap-2 tabular-nums">
            <Check className="h-4 w-4 text-green-700 dark:text-green-400" aria-hidden /> New code sent. You can ask again in {resendCooldown}s.
          </span>
        ) : (
          <>
            Didn't get it?{' '}
            <button type="button" onClick={handleResendCode} disabled={resendLoading} className={cn(authLink, 'disabled:opacity-50')}>
              {resendLoading ? 'Sending…' : 'Send a new code'}
            </button>
          </>
        )}
      </p>
      <SupportLine />
    </div>
  );
};
