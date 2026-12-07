// Process and memory helpers for the renderer. No dependencies, so tests can load them without Chrome installed.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** One shared promise per instance; a failure is forgotten so the next call retries. */
export function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | undefined;
  return () => (p ??= fn().catch((e) => { p = undefined; throw e; }));
}

/**
 * Chromium's own extractor returns as soon as its file exists, even half written, so a leftover from an interrupted
 * extraction is cleared unless our marker says the last one finished. One shared run per instance.
 */
export function extractOnce<T>(dir: string, leftovers: string[], run: () => Promise<T>): () => Promise<T> {
  return once(async () => {
    const ready = join(dir, 'chromium.ready');
    if (!existsSync(ready)) for (const n of leftovers) rmSync(join(dir, n), { recursive: true, force: true });
    const result = await run();
    writeFileSync(ready, '');
    return result;
  });
}

export interface Proc { pid: number; ppid: number; rssKb: number }

/** Resident memory of a process and everything under it. */
export function treeRssKb(procs: Proc[], root: number): number {
  const kids = new Map<number, Proc[]>();
  for (const p of procs) kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p]);
  let total = 0;
  const walk = (pid: number, seen: Set<number>) => {
    if (seen.has(pid)) return;
    seen.add(pid);
    const self = procs.find((p) => p.pid === pid);
    if (self) total += self.rssKb;
    for (const k of kids.get(pid) ?? []) walk(k.pid, seen);
  };
  walk(root, new Set());
  return total;
}

function procfs(): Proc[] {
  const out: Proc[] = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      const pages = Number(readFileSync(`/proc/${name}/statm`, 'utf8').split(' ')[1]);
      out.push({ pid: Number(name), ppid, rssKb: pages * 4 });
    } catch { /* the process ended while we looked */ }
  }
  return out;
}

const ps = (): Promise<Proc[]> => new Promise((resolve) => {
  execFile('ps', ['-A', '-o', 'pid=,ppid=,rss='], (err, stdout) => {
    if (err) return resolve([]);
    resolve(stdout.split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((c): c is [number, number, number] => c.length === 3 && c.every(Number.isFinite))
      .map(([pid, ppid, rssKb]) => ({ pid, ppid, rssKb })));
  });
});

export const listProcs = async (): Promise<Proc[]> => {
  try { return procfs(); } catch { return ps(); }
};

/** Calls onOver once if the tree under `root` grows past the limit. Returns the stop function. */
export function watchMemory(root: number, limitKb: number, onOver: (kb: number) => void, list = listProcs, everyMs = 250): () => void {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    const kb = treeRssKb(await list(), root);
    if (stopped) return;
    if (kb > limitKb) { stopped = true; onOver(kb); return; }
    timer = setTimeout(tick, everyMs);
  };
  let timer = setTimeout(tick, everyMs);
  return () => { stopped = true; clearTimeout(timer); };
}
