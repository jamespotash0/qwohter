/** Saves a draft as it's edited: after a pause, one save at a time, and never over someone else's change. */

import { ChangedElsewhere, SaveStopped } from '@/services/knowledgeService';

export type SaveState = { kind: 'saved' | 'unsaved' | 'saving' | 'conflict' } | { kind: 'failed' | 'stopped'; message: string };

const PAUSE_MS = 800;
const RETRY_MS = 5000;

interface Options<T> {
  /**
   * Saves and returns the new version. Refuses when `version` is no longer current; undefined saves regardless.
   * `tried` is a draft whose save failed: only its answer may have been lost, so finding it there isn't someone else's change.
   */
  save: (draft: T, version: string | undefined, tried?: T) => Promise<string>;
  version: string | undefined;
  tried?: T;
  onState: (s: SaveState) => void;
}

export function createAutosave<T>({ save, version, tried: earlier, onState }: Options<T>) {
  let waiting: { draft: T } | null = null;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tried: { draft: T } | null = earlier === undefined ? null : { draft: earlier };
  let conflict = false;
  let failed = false;
  let stopped = false;
  let told = '';
  const tell = (s: SaveState) => {
    const now = JSON.stringify(s);
    if (now !== told && !stopped) { told = now; onState(s); }
  };
  const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void flush(), ms); };

  async function run() {
    const now = waiting!;
    waiting = null;
    // While failing, the message stays put instead of flickering with each try.
    if (!failed) tell({ kind: 'saving' });
    try {
      const against = conflict ? undefined : version;
      version = tried ? await save(now.draft, against, tried.draft) : await save(now.draft, against);
      conflict = failed = false;
      tried = null;
      tell({ kind: waiting ? 'unsaved' : 'saved' });
    } catch (e) {
      if (stopped) return;
      if (e instanceof SaveStopped) { tell({ kind: 'stopped', message: e.message }); stopped = true; return; }
      // Anything typed since replaces it; otherwise this is still what has to be saved.
      waiting ??= now;
      conflict = e instanceof ChangedElsewhere;
      failed = !conflict;
      if (failed) tried = now;
      tell(conflict ? { kind: 'conflict' } : { kind: 'failed', message: e instanceof Error ? e.message : 'No connection.' });
    }
  }
  async function go() {
    clearTimeout(timer);
    running = run();
    await running;
    running = null;
    if (waiting && !conflict && !stopped) later(failed ? RETRY_MS : PAUSE_MS);
  }

  /** Saves what's waiting now. Does nothing while a conflict is undecided. */
  async function flush(): Promise<void> {
    if (running) await running;
    if (waiting && !running && !conflict && !stopped) await go();
  }

  return {
    change(draft: T) {
      if (stopped) return;
      waiting = { draft };
      // After a conflict the person decides; after a failure the next try is already set.
      if (conflict || failed) return;
      if (!running) { tell({ kind: 'unsaved' }); later(PAUSE_MS); }
    },
    flush,
    /** Keep this version, over the other person's. */
    async overwrite() { if (conflict && waiting && !running) await go(); },
    /** Gives up on what's waiting. */
    stop() { stopped = true; waiting = null; clearTimeout(timer); },
    pending: () => !stopped && (!!waiting || !!running),
    version: () => version,
  };
}
export type Autosave<T> = ReturnType<typeof createAutosave<T>>;
