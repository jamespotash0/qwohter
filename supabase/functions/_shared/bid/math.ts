// Plain-text readback of what changed between two versions.
import type { Priced, PricingOp, Snapshot } from './types.ts';
import { fmtCents, pct1 } from './money.ts';
import { opLabel } from './ops.ts';

const signed = (c: number) => (c > 0 ? `+${fmtCents(c)}` : fmtCents(c));
const plural = (n: number, what: string) => `${n} line${n === 1 ? '' : 's'} ${what}`;

const byId = (p: Priced, id: string) => p.variations.find(x => x.variationId === id);

type Version = { snapshot: Snapshot; ops: PricingOp[]; priced: Priced };

function opChanges(prev: Version, next: Version): string[] {
  const removed = prev.ops.map(op => ({ op, label: opLabel(op, prev.snapshot) }));
  const added: typeof removed = [];
  for (const op of next.ops) {
    const label = opLabel(op, next.snapshot);
    const i = removed.findIndex(r => r.label === label);
    if (i >= 0) removed.splice(i, 1);
    else added.push({ op, label });
  }
  const out: string[] = [];
  for (const a of added) {
    // Same step on the same lines with a new percent reads as one change, not a remove and an add.
    const i = 'pct' in a.op && a.op.pct != null ? removed.findIndex(r => r.op.type === a.op.type && 'pct' in r.op && r.op.pct != null
      && r.op.variationId === a.op.variationId && JSON.stringify('scope' in r.op && r.op.scope) === JSON.stringify('scope' in a.op && a.op.scope)) : -1;
    if (i < 0) { out.push(`Added: ${a.label}`); continue; }
    const r = removed.splice(i, 1)[0]!;
    const pct = `${(r.op as { pct: number }).pct}%`;
    out.push(r.label.replace(pct, `${pct} → ${(a.op as { pct: number }).pct}%`));
  }
  return [...out, ...removed.map(r => `Removed: ${r.label}`)];
}

function lineChanges(prev: Snapshot, next: Snapshot): string[] {
  const before = new Map(prev.lines.map(l => [l.id, l]));
  const after = new Set(next.lines.map(l => l.id));
  const added = next.lines.filter(l => !before.has(l.id)).length;
  const removed = prev.lines.filter(l => !after.has(l.id)).length;
  const recosted = next.lines.filter(l => before.has(l.id) && before.get(l.id)!.netExtCents !== l.netExtCents).length;
  return [
    ...(added ? [plural(added, 'added')] : []),
    ...(removed ? [plural(removed, 'removed')] : []),
    ...(recosted ? [plural(recosted, 're-costed')] : []),
  ];
}

export function diffVersions(prev: Version, next: Version): string[] {
  const out = [...opChanges(prev, next), ...lineChanges(prev.snapshot, next.snapshot)];
  const many = next.snapshot.variations.length > 1;
  for (const sv of next.snapshot.variations) {
    const a = byId(prev.priced, sv.id), b = byId(next.priced, sv.id);
    if (!a || !b) continue;
    const tag = many ? ` (${sv.name})` : '';
    if (a.sellCents !== b.sellCents) out.push(`Total ${signed(b.sellCents - a.sellCents)}${tag}`);
    if (pct1(a.margin) !== pct1(b.margin)) out.push(`Margin ${pct1(a.margin)} → ${pct1(b.margin)}${tag}`);
  }
  return out;
}
