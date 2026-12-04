/**
 * Job stages
 *
 * The vocabulary the whole back office navigates by.
 *
 * A mirror of what `project_progress.stage` can return, derived from
 * shipments, receipts and site visits. Add a stage to the view's CASE and here
 * together, or the rail shows a step no job reaches.
 *
 * Note there is no 'Billed'. Billing is prompted rather than derived (see
 * lib/billing/milestones), so a job that has been invoiced still reads
 * 'Ready to bill' until the schedule says otherwise. That is the view's
 * position and this does not argue with it.
 */

export const JOB_STAGES = [
  'Won',
  'Awaiting delivery',
  'Receiving',
  'Installing',
  'Ready to bill',
] as const;

export type JobStage = (typeof JOB_STAGES)[number];

/** Long labels, for headers and prose. Same strings the view emits. */
export const STAGE_LABELS: Record<JobStage, string> = {
  Won: 'Won',
  'Awaiting delivery': 'Awaiting delivery',
  Receiving: 'Receiving',
  Installing: 'Installing',
  'Ready to bill': 'Ready to bill',
};

/** Short labels for the rail, where every stage has to fit across a phone. */
export const STAGE_SHORT_LABELS: Record<JobStage, string> = {
  Won: 'Won',
  'Awaiting delivery': 'In transit',
  Receiving: 'Receiving',
  Installing: 'Installing',
  'Ready to bill': 'Bill',
};

/** The job header's single primary action, as a command. */
export const STAGE_PRIMARY_ACTIONS: Record<JobStage, string> = {
  Won: 'Add shipment',
  'Awaiting delivery': 'Receive delivery',
  Receiving: 'Schedule crew',
  Installing: 'Schedule crew',
  'Ready to bill': 'Create billing schedule',
};

/** One line explaining what the stage means, for empty states and tooltips. */
export const STAGE_DESCRIPTIONS: Record<JobStage, string> = {
  Won: 'Signed. Nothing has shipped yet.',
  'Awaiting delivery': 'Freight is on its way.',
  Receiving: 'Product is arriving on site or at the dock.',
  Installing: 'A crew is scheduled or on site.',
  'Ready to bill': 'Every site visit is complete. This is money owed.',
};

const STAGE_INDEX = new Map<string, number>(
  JOB_STAGES.map((stage, index) => [stage, index])
);

/** Position on the rail. Unknown stages sort to the front rather than throwing. */
export function stageIndex(stage: string | null | undefined): number {
  if (!stage) return 0;
  return STAGE_INDEX.get(stage) ?? 0;
}

/** Whether `stage` is a recognised job stage. */
export function isJobStage(stage: string | null | undefined): stage is JobStage {
  return !!stage && STAGE_INDEX.has(stage);
}

/**
 * Coerce whatever the view returned into a stage. 'Won' is the safest
 * fallback for a null.
 */
export function asJobStage(stage: string | null | undefined): JobStage {
  return isJobStage(stage) ? stage : 'Won';
}

/** Where a stage sits relative to where the job is now. */
export type StagePosition = 'done' | 'current' | 'upcoming';

export function stagePosition(stage: JobStage, current: JobStage): StagePosition {
  const a = stageIndex(stage);
  const b = stageIndex(current);
  if (a < b) return 'done';
  if (a === b) return 'current';
  return 'upcoming';
}
