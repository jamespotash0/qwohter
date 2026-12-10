// Inline error next to the form/control it belongs to; use instead of destructive toasts.
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { toUserMessage } from "@/lib/userMessage";

export const InlineError = ({ message, className = "" }: { message?: string | null; className?: string }) =>
  message ? (
    <p role="alert" className={cn("flex items-start gap-1.5 text-sm text-destructive", className)}>
      <AlertCircle className="h-[1em] w-[1em] mt-[0.2em] shrink-0" />
      <span>{toUserMessage(message)}</span>
    </p>
  ) : null;
