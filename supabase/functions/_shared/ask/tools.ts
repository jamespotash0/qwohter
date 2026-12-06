// Tool definitions for the dashboard assistant. Read tools run server-side; action tools only propose.
export interface ToolDef { name: string; description: string; input_schema: { type: 'object'; properties: Record<string, unknown>; required: string[] } }

export const str = (description: string) => ({ type: 'string', description });
const bool = (description: string) => ({ type: 'boolean', description });
export const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDef =>
  ({ name, description, input_schema: { type: 'object', properties, required } });
export const action = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDef =>
  tool(name, description, { ...properties, summary: str('One line the dealer reads on the confirm card') }, [...required, 'summary']);

export const READ_TOOLS: ToolDef[] = [
  tool('search_records', 'Search bids, proposals, projects, contacts and companies by text.', { query: str('Search text') }, ['query']),
  tool('list_bids', 'List proposals made in the quoting flow, optionally by status or due date.', {
    status: { type: 'string', enum: ['Draft', 'Submitted', 'Won', 'Rejected'], description: 'Draft = still being priced, Submitted = out with the customer' },
    due_before: str('ISO date'),
  }),
  tool('bid_stats', 'Counts since a date: proposals sent, won, lost, win rate, plus how many are out or in draft now. Use for any how-many or win-rate question.', { since: str('ISO date') }, ['since']),
  tool('get_bid', 'One bid with variations, lines and current version totals.', { id: str('Bid id') }, ['id']),
  tool('list_jobs', 'List jobs in flight.', { late: bool('Only late jobs') }),
  tool('list_tasks', "List open tasks. The dealer's own unless everyone is set.", {
    everyone: bool("The whole team's tasks"), include_done: bool('Also finished tasks'), query: str('Words in the title, or a task number like AC-12'), due_before: str('ISO date'),
  }),
  tool('get_schedule', 'Scheduled work between two dates.', { from: str('ISO date'), to: str('ISO date') }, ['from', 'to']),
];

export const ACTION_TOOLS: ToolDef[] = [
  action('create_bid', 'Propose creating a new proposal, with its customer when the dealer named one.', {
    name: str('Proposal name'), customer_name: str('Contact full name'), customer_email: str('Contact email'), company: str('Customer company'),
  }, ['name']),
  action('create_task', 'Propose creating a task.', { title: str('Task title'), due: str('ISO date'), project_id: str('Project id') }, ['title']),
  action('update_task', 'Propose changing a task. Send only what changes.', {
    task_id: str('Task id from list_tasks'), status: { type: 'string', enum: ['todo', 'in_progress', 'done'] }, title: str('New title'), due: str('ISO date'),
    priority: { type: 'string', enum: ['Low', 'Medium', 'High'] },
  }, ['task_id']),
  action('set_reminder', 'Propose a reminder for the dealer, on a task or on its own.', {
    title: str('What to be reminded about'), remind_at: str("Local date and time, YYYY-MM-DDTHH:MM, in the dealer's time zone"), task_id: str('Existing task to remind about'),
    project_id: str('Project the new task belongs to'),
  }, ['title', 'remind_at']),
  action('add_contact', 'Propose adding a person to Contacts.', {
    name: str('Full name'), email: str('Email'), phone: str('Phone number'), company: str('Company they work for'),
  }, ['name']),
  action('edit_bid', "Propose changing a draft proposal's details. Send only what changes. Not for prices.", {
    bid_id: str('Bid id'), name: str('New proposal name'), due: str('ISO date'), job_location: str('Job site address'),
    customer_name: str('Contact full name'), customer_email: str('Contact email'), company: str('Customer company'),
  }, ['bid_id']),
  action('set_bid_status', 'Propose marking a bid won or lost.', { bid_id: str('Bid id'), status: { type: 'string', enum: ['won', 'lost'] } }, ['bid_id', 'status']),
  action('draft_email', 'Propose an email draft. It is never sent.', { to: str('Recipient'), subject: str('Subject'), body: str('Body') }, ['to', 'subject', 'body']),
  action('open_bid_chat', 'Propose opening a bid workspace with an instruction in its chat. Use this for any price change.', { bid_id: str('Bid id'), instruction: str('What to tell the bid chat') }, ['bid_id', 'instruction']),
];

const ACTION_NAMES = new Set(ACTION_TOOLS.map((t) => t.name));
export const isActionTool = (name: string): boolean => ACTION_NAMES.has(name);
export const READ_NAMES = new Set(READ_TOOLS.map((t) => t.name));

// Same-origin paths only: browsers read a backslash as "/" and drop tabs, so "/\host" or "/<tab>/host" leave the app.
export const isAppHref = (href: unknown): href is string => {
  // eslint-disable-next-line no-control-regex -- control characters are what this rejects
  if (typeof href !== 'string' || !href.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(href)) return false;
  try {
    return new URL(href, 'https://app.invalid').origin === 'https://app.invalid';
  } catch {
    return false;
  }
};
