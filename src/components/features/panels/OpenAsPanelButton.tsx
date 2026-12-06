// "Open as panel": opens a page's panel without leaving where you are.
import type { MouseEvent } from 'react';
import { SquareSplitHorizontal } from '@phosphor-icons/react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { usePanels, type PanelId } from '@/stores/ui/panelsStore';
import { iconButton } from './PanelHeader';

interface Props {
  id: PanelId;
  /** Page headers get a tooltip; the sidebar row's hover button doesn't need one. */
  tooltip?: boolean;
  className?: string;
}

export function OpenAsPanelButton({ id, tooltip = false, className = '' }: Props) {
  const show = usePanels((s) => s.show);
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    show(id, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };
  const button = (
    <button type="button" className={`${iconButton} ${className}`} onClick={onClick} aria-label="Open as panel">
      <SquareSplitHorizontal size={16} />
    </button>
  );
  if (!tooltip) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>Open as panel</TooltipContent>
    </Tooltip>
  );
}
