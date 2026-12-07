import { mkdtempSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { extractOnce, once, treeRssKb, watchMemory } from '../../../api/_guard.ts';

describe('once', () => {
  it('shares one run between concurrent callers', async () => {
    const run = vi.fn(() => new Promise<string>((r) => setTimeout(() => r('path'), 20)));
    const get = once(run);
    expect(await Promise.all([get(), get(), get()])).toEqual(['path', 'path', 'path']);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('forgets a failure so the next call retries', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue('ok');
    const get = once(run);
    await expect(get()).rejects.toThrow('disk full');
    expect(await get()).toBe('ok');
  });
});

describe('extractOnce', () => {
  it('clears a half-extracted binary when no finished marker exists, and extracts only once', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'extract-test-'));
    writeFileSync(join(dir, 'chromium'), 'half');
    const seen: boolean[] = [];
    const get = extractOnce(dir, ['chromium'], async () => { seen.push(existsSync(join(dir, 'chromium'))); await new Promise((r) => setTimeout(r, 10)); return 'p'; });
    await Promise.all([get(), get()]);
    expect(seen).toEqual([false]);
    expect(existsSync(join(dir, 'chromium.ready'))).toBe(true);
  });
  it('leaves a finished extraction alone and writes no marker when it fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'extract-test-'));
    writeFileSync(join(dir, 'chromium'), 'whole');
    writeFileSync(join(dir, 'chromium.ready'), '');
    await extractOnce(dir, ['chromium'], async () => 1)();
    expect(readFileSync(join(dir, 'chromium'), 'utf8')).toBe('whole');
    const dir2 = mkdtempSync(join(tmpdir(), 'extract-test-'));
    await expect(extractOnce(dir2, [], async () => { throw new Error('killed'); })()).rejects.toThrow('killed');
    expect(existsSync(join(dir2, 'chromium.ready'))).toBe(false);
  });
});

describe('treeRssKb', () => {
  const procs = [{ pid: 1, ppid: 0, rssKb: 10 }, { pid: 2, ppid: 1, rssKb: 100 }, { pid: 3, ppid: 2, rssKb: 1000 }, { pid: 4, ppid: 9, rssKb: 5 }];
  it('sums a process and everything under it, nothing else', () => {
    expect(treeRssKb(procs, 1)).toBe(1110);
    expect(treeRssKb(procs, 2)).toBe(1100);
  });
});

describe('watchMemory', () => {
  it('fires once when the tree passes the limit, and stops when told to', async () => {
    const onOver = vi.fn();
    let kb = 50;
    const stop = watchMemory(1, 100, onOver, async () => [{ pid: 1, ppid: 0, rssKb: kb }], 5);
    await new Promise((r) => setTimeout(r, 30));
    expect(onOver).not.toHaveBeenCalled();
    kb = 500;
    await new Promise((r) => setTimeout(r, 30));
    expect(onOver).toHaveBeenCalledTimes(1);
    stop();
    const quiet = vi.fn();
    const stop2 = watchMemory(1, 100, quiet, async () => [{ pid: 1, ppid: 0, rssKb: 500 }], 5);
    stop2();
    await new Promise((r) => setTimeout(r, 30));
    expect(quiet).not.toHaveBeenCalled();
  });
});
