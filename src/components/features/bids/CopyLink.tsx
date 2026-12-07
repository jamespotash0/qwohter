/** Copies a signing link; when the browser refuses, shows it to copy by hand. */

import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function CopyLink({ url, shown = false }: { url: string; /** The link is already on screen beside the button. */ shown?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="h-10" onClick={copy}>
        <span aria-live="polite">{state === 'copied' ? 'Copied' : 'Copy Link'}</span>
      </Button>
      {state === 'failed' && (
        <p role="alert" className="w-full break-all text-sm text-red-600">
          {shown ? "Couldn't copy. Select the link and copy it yourself." : `Couldn't copy. Here is the link: ${url}`}
        </p>
      )}
    </>
  );
}
