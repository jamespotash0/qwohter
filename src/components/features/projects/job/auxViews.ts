/**
 * Aux views
 *
 * The panels that belong to the whole job rather than to a step of it. Kept
 * apart from the header component so both the header and the page can name
 * them without either importing the other.
 */

/** Panels that belong to the whole job rather than to a stage of it. */
export const AUX_VIEWS = ['activity', 'tasks', 'changes', 'files'] as const;
export type AuxView = (typeof AUX_VIEWS)[number];

export const AUX_LABELS: Record<AuxView, string> = {
  activity: 'Activity',
  tasks: 'Tasks',
  changes: 'Changes',
  files: 'Files',
};
