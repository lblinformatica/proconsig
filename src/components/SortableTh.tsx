'use client';

import { ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';

interface SortableThProps<T extends string> {
  label: string;
  field: T;
  sortField: T | null;
  sortDirection: 'asc' | 'desc';
  onSort: (field: T) => void;
  align?: 'left' | 'center' | 'right';
  width?: string;
}

export function SortableTh<T extends string>({
  label,
  field,
  sortField,
  sortDirection,
  onSort,
  align = 'left',
  width
}: SortableThProps<T>) {
  const isActive = sortField === field;
  const justifyContent =
    align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';

  return (
    <th
      onClick={() => onSort(field)}
      style={{
        textAlign: align,
        width,
        cursor: 'pointer',
        userSelect: 'none',
        whiteSpace: 'nowrap'
      }}
      title={`Ordenar por ${label}`}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent,
          gap: '0.35rem',
          color: isActive ? 'var(--color-primary)' : undefined
        }}
      >
        <span>{label}</span>
        {isActive ? (
          sortDirection === 'asc' ? (
            <ArrowUp size={13} style={{ flexShrink: 0 }} />
          ) : (
            <ArrowDown size={13} style={{ flexShrink: 0 }} />
          )
        ) : (
          <ArrowUpDown size={13} style={{ flexShrink: 0, opacity: 0.4 }} />
        )}
      </div>
    </th>
  );
}

