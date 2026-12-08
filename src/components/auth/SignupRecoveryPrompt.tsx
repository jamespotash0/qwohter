/** Shown when someone comes back to a signup they left before verifying their email. */

import { useState } from 'react';
import { AuthButton, SupportLine } from './AuthShell';

interface SignupRecoveryPromptProps {
  email: string;
  fullName: string;
  loading: boolean;
  onContinue: () => Promise<void>;
  onStartOver: () => void;
}

export const SignupRecoveryPrompt = ({ email, fullName, loading, onContinue, onStartOver }: SignupRecoveryPromptProps) => {
  const [sending, setSending] = useState(false);

  const resume = async () => {
    setSending(true);
    try {
      await onContinue();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-sm">
        Hi {fullName?.split(' ')[0] || 'there'}, you were verifying <span className="break-words font-medium text-[var(--content-header-text)]">{email}</span>. We'll send a new code to that address.
      </p>
      <div className="space-y-3">
        <AuthButton onClick={resume} busy={sending} busyLabel="Sending a new code…" disabled={loading}>Send a new code</AuthButton>
        <AuthButton variant="outline" onClick={onStartOver} disabled={loading || sending}>Start over</AuthButton>
      </div>
      <SupportLine />
    </div>
  );
};
