/** Where a message goes. Amounts belong to the pricing chat, which passes anything about wording on to the document writer. */

import type { Block } from './documentState';

export const routeMessage = (part: Block | null): 'price' | 'document' => (part && (part.kind === 'text' || part.kind === 'signature') ? 'document' : 'price');
