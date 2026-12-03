// Documents that stop a send: a failed read, or a quote that yielded no lines.
export function documentBlockers(
  docs: { id: string; name: string; status: string; kind: string }[],
  lines: { source_document_id: string | null }[],
): string[] {
  const withLines = new Set(lines.map(l => l.source_document_id));
  return docs
    .filter(d => d.status === 'failed' || (d.kind === 'quote' && !withLines.has(d.id)))
    .map(d => `${d.name}: couldn't be read — re-upload or remove it.`);
}
