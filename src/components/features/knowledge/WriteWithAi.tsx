/** Write with AI: the dealer says how they work, and the draft appears in the editor. Nothing is saved from here. */

import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, X } from 'lucide-react';
import { ChatLog, type ChatTurn } from '@/components/features/assistant/ChatLog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { writeArticle, type WriteTurn, type WrittenArticle } from '@/services/knowledgeService';
import { message as errorText } from './articleTypes';

type Turn = ChatTurn<Pick<WriteTurn, 'links'>>;

interface Props {
  orgId: string;
  /** The article as it is now, with any edits made since the last draft. */
  current: () => { title: string; markdown: string };
  onDraft: (a: WrittenArticle) => void;
  thinking: boolean;
  onThinking: (on: boolean) => void;
  onClose: () => void;
}

export function WriteWithAi({ orgId, current, onDraft, thinking, onThinking, onClose }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const nextId = useRef(0);

  async function send(content: string, before = turns) {
    // A failed request got no answer, so it isn't part of the conversation.
    const history = before.filter((t) => t.role === 'assistant' || !t.error).map((t) => ({ role: t.role, content: t.content }));
    const id = nextId.current++;
    setTurns([...before, { id, role: 'user', content }]);
    onThinking(true);
    try {
      const turn = await writeArticle(orgId, current(), history, content);
      if (turn.article) onDraft(turn.article);
      setTurns((t) => [...t, { id: nextId.current++, role: 'assistant', content: turn.reply, links: turn.links }]);
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: errorText(e) } : x)));
    } finally {
      onThinking(false);
    }
  }
  const submit = () => { if (text.trim() && !thinking) { void send(text.trim()); setText(''); } };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
      <div className="flex items-center justify-between text-sm font-medium text-[var(--content-header-text)]">
        Write with AI
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Close Write with AI" disabled={thinking} onClick={onClose}><X /></Button>
      </div>
      {turns.length === 0
        ? <p className="flex-1 text-sm text-[var(--content-muted-text)]">Say how you work in your own words. Rough notes are fine. The AI looks through your Knowledge, drafts the article and asks about anything missing.</p>
        : (
          <div className="flex min-h-0 flex-1 flex-col">
            <ChatLog turns={turns} thinking={thinking} thinkingLine="Looking through your Knowledge…" onRetry={(t) => void send(t.content, turns.filter((x) => x.id !== t.id))}
              renderExtras={(t) => t.links.length > 0 && (
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {/* A new tab: leaving this page would lose the draft. */}
                  {t.links.map((l) => <Link key={l.href} to={l.href} target="_blank" className="text-[var(--brand-coral-ink)] underline">{l.label}</Link>)}
                </p>
              )} />
          </div>
        )}
      <div className="flex items-end gap-2">
        <Textarea autoFocus aria-label="Tell the AI how you work" rows={3} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={turns.length ? 'Answer, or ask for a change' : "Over 14' high we need a lift. Manhattan jobs need two installers…"}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        <Button type="button" size="icon" aria-label="Send" disabled={!text.trim() || thinking} onClick={submit}><ArrowUp /></Button>
      </div>
    </div>
  );
}
