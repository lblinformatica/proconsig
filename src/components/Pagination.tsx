'use client';

import { ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-react';

interface PaginationProps {
  page: number; // 0-indexed
  totalPages: number;
  totalItems?: number;
  itemLabel?: string;
  onPageChange: (newPage: number) => void;
  showWhenSinglePage?: boolean;
  borderTop?: boolean;
  padding?: string;
  marginTop?: string;
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  itemLabel,
  onPageChange,
  showWhenSinglePage = false,
  borderTop = true,
  padding = '1rem 1.25rem',
  marginTop
}: PaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);

  if (!showWhenSinglePage && safeTotalPages <= 1) {
    return null;
  }

  const isFirst = page <= 0;
  const isLast = page >= safeTotalPages - 1;

  const btnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem',
    padding: '0.4rem 0.7rem',
    fontSize: '0.82rem'
  };

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '0.75rem',
        padding,
        marginTop,
        borderTop: borderTop ? '1px solid var(--color-border)' : undefined
      }}
    >
      <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
        {totalItems !== undefined && itemLabel ? (
          <>
            Total: <strong>{totalItems}</strong> {itemLabel}
            {safeTotalPages > 1 && (
              <>
                {' '}— Página <strong>{page + 1}</strong> de <strong>{safeTotalPages}</strong>
              </>
            )}
          </>
        ) : (
          <>
            Página <strong>{page + 1}</strong> de <strong>{safeTotalPages}</strong>
          </>
        )}
      </span>

      {safeTotalPages > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isFirst}
            onClick={() => onPageChange(0)}
            style={btnStyle}
            title="Primeira página"
          >
            <ChevronsLeft size={15} /> Primeiro
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isFirst}
            onClick={() => onPageChange(Math.max(0, page - 1))}
            style={btnStyle}
            title="Página anterior"
          >
            <ChevronLeft size={15} /> Anterior
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isLast}
            onClick={() => onPageChange(Math.min(safeTotalPages - 1, page + 1))}
            style={btnStyle}
            title="Próxima página"
          >
            Próximo <ChevronRight size={15} />
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isLast}
            onClick={() => onPageChange(safeTotalPages - 1)}
            style={btnStyle}
            title="Última página"
          >
            Último <ChevronsRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

