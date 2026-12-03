// One empty state for list pages (Contacts, Companies, Forms), so they read the same.
import type { ElementType, ReactNode } from 'react';

interface ListEmptyStateProps {
  icon: ElementType;
  title: string;
  description: string;
  /** Actions; shown only when the list is truly empty, not filtered empty. */
  children?: ReactNode;
}

export function ListEmptyState({ icon: Icon, title, description, children }: ListEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
      <Icon className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
      <p className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-1">{title}</p>
      <p className="text-sm text-gray-500 max-w-md">{description}</p>
      {/* Actions a size down from toolbar buttons, so the heading stays the loudest line. */}
      {children && (
        <div className="mt-4 flex items-center gap-2 [&_button]:h-8 [&_button]:px-3 [&_button]:text-xs">
          {children}
        </div>
      )}
    </div>
  );
}
