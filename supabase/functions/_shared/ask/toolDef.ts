export interface ToolDef { name: string; description: string; input_schema: { type: 'object'; properties: Record<string, unknown>; required: string[] } }
export const str = (description: string) => ({ type: 'string', description });
