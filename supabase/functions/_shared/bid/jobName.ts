// A proposal starts with a stand-in name; the first quote that says which job it's for gives it a real one.

export const NEW_PROPOSAL = 'New proposal';
/** What a proposal started from a file is called until then. */
export const fileTitle = (fileName: string) => fileName.replace(/\.[^.]+$/, '');
/** Names nobody chose, so they may be replaced. */
export const defaultNames = (fileName: string) => [NEW_PROPOSAL, fileTitle(fileName)];

export const jobName = (files: { kind: string | null; extraction?: { projectName?: string | null } | null }[]): string | null =>
  files.filter((f) => f.kind === 'quote').map((f) => (f.extraction?.projectName ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)).find(Boolean) ?? null;
