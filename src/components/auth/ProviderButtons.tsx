import { useState } from "react";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/common/InlineError";
import { signInWithProvider, type SignInProvider } from "@/auth/services/authService";

// Off until the Azure provider is set up in Supabase.
const MICROSOFT_ON = import.meta.env.VITE_MICROSOFT_SIGN_IN === "true";

const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);

const MicrosoftMark = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
    <path fill="#F25022" d="M1 1h10.5v10.5H1z" />
    <path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" />
    <path fill="#00A4EF" d="M1 12.5h10.5V23H1z" />
    <path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" />
  </svg>
);

const PROVIDERS: { id: SignInProvider; label: string; Mark: () => React.JSX.Element; on: boolean }[] = [
  { id: "google", label: "Continue with Google", Mark: GoogleMark, on: true },
  { id: "azure", label: "Continue with Microsoft", Mark: MicrosoftMark, on: MICROSOFT_ON },
];

export const ProviderButtons = () => {
  const [busy, setBusy] = useState<SignInProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (id: SignInProvider, label: string) => {
    setBusy(id);
    setError(null);
    const { error } = await signInWithProvider(id);
    // On success the browser is already leaving.
    if (error) {
      setError(`Couldn't reach ${label.replace("Continue with ", "")}. Try again.`);
      setBusy(null);
    }
  };

  const shown = PROVIDERS.filter((p) => p.on);
  // Side by side when there are two; one alone spells out what it does.
  const paired = shown.length > 1;

  return (
    <div className="space-y-2">
      <div className={paired ? "grid grid-cols-2 gap-4" : undefined}>
        {shown.map(({ id, label, Mark }) => (
          <Button key={id} type="button" variant="outline" className="ask-press w-full" disabled={busy !== null} onClick={() => start(id, label)}>
            <Mark />
            {paired ? label.replace("Continue with ", "") : label}
          </Button>
        ))}
      </div>
      <InlineError message={error} />
    </div>
  );
};
