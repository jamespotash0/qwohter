/** Turns raw technical errors into plain copy before they reach the screen; the raw text goes to Sentry. */

import * as Sentry from '@sentry/react';

export const GENERIC_ERROR = 'Something went wrong. Please try again.';

// Database, auth-server and runtime wording. Our own copy never reads like this.
const TECHNICAL = [
  /row[- ]level security|violates .*(policy|constraint)|duplicate key|foreign key|null value in column/i,
  /\b(relation|column|function|schema|table) .*(does not exist|not found)|schema cache/i,
  /permission denied for|invalid input syntax|syntax error at|PGRST\d+|\b(22|23|42|P0)[0-9A-Z]{3}\b/i,
  /\bJWT\b|jwt expired|non-2xx status|FunctionsHttpError|FunctionsRelayError|FunctionsFetchError/i,
  /\b(TypeError|ReferenceError|SyntaxError)\b|Cannot read propert|is not a function|undefined is not|unexpected token/i,
  // A failed fetch is as often the server refusing as a bad connection; don't blame the user's network.
  /failed to fetch|networkerror|load failed|network request failed|StorageUnknownError/i,
];

export function toUserMessage(text: string): string {
  if (!TECHNICAL.some((p) => p.test(text))) return text;
  Sentry.captureMessage(`Shown to user as generic error: ${text}`, 'error');
  return GENERIC_ERROR;
}

/** Same, for a value that may not be a string (toast titles and descriptions can be JSX). */
export const userFacing = <T,>(value: T): T => (typeof value === 'string' ? (toUserMessage(value) as T) : value);
