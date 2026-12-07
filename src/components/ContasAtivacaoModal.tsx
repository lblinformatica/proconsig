'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import { formatGrupoLabel } from '@/lib/formatters';
import { Search, X, Landmark, Loader2 } from 'lucide-react';

export interface ContaAtivacaoItem {
  id: number;
  grupo: number;
  nome_grupo?: string | null;
  conta_ativacao: number;
  empresa_ativacao: string | null;
  empresa_credora: string | null;
}

interface ContasAtivacaoModalProps {
  isOpen: boolean;
  grupoSelecionado?: string;
  onClose: () => void;
  onSelect: (conta: ContaAtivacaoItem) => void;
}

export function ContasAtivacaoModal({
  isOpen,
  grupoSelecionado,
  onClose,
  onSelect
}: ContasAtivacaoModalProps) {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [contas, setContas] = useState<ContaAtivacaoItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filtrarPorGrupo, setFiltrarPorGrupo] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setSearchTerm('');
    setFiltrarPorGrupo(Boolean(grupoSelecionado && grupoSelecionado.trim() !== ''));

    if (contas.length > 0) return;

    const loadContas = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .schema(DB_SCHEMA)
        .from('contas')
        .select('id, grupo, nome_grupo, conta_ativacao, empresa_ativacao, empresa_credora')
        .order('grupo', { ascending: true })
        .order('conta_ativacao', { ascending: true });

      if (!error && data) {
        setContas(data as ContaAtivacaoItem[]);
      }
      setLoading(false);
    };

    loadContas();
  }, [isOpen, grupoSelecionado, contas.length]);

  const filteredContas = useMemo(() => {
    return contas.filter(c => {
      if (filtrarPorGrupo && grupoSelecionado) {
        if (String(c.grupo) !== String(grupoSelecionado).trim()) return false;
      }
      if (searchTerm.trim()) {
        const term = searchTerm.trim().toLowerCase();
        const grupoLabel = formatGrupoLabel(c.grupo, c.nome_grupo).toLowerCase();
        const contaStr = String(c.conta_ativacao ?? '').toLowerCase();
        const empAtiv = String(c.empresa_ativacao ?? '').toLowerCase();
        const empCred = String(c.empresa_credora ?? '').toLowerCase();
        if (
          !grupoLabel.includes(term) &&
          !contaStr.includes(term) &&
          !empAtiv.includes(term) &&
          !empCred.includes(term)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [contas, filtrarPorGrupo, grupoSelecionado, searchTerm]);

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '1rem'
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '780px',
          height: '72vh',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          overflow: 'hidden',
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)'
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '1rem 1.25rem',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--color-bg-body)'
          }}
        >
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Landmark size={18} color="var(--color-primary)" /> Contas de Ativação
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer', padding: '0.25rem' }}
            title="Fechar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Search & Filter */}
        <div
          style={{
            padding: '0.85rem 1.25rem',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            gap: '1rem',
            alignItems: 'center',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: '0.75rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-text-muted)'
              }}
            />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Buscar por conta, grupo, empresa ativação ou credora..."
              autoFocus
              style={{ width: '100%', paddingLeft: '2.25rem', height: '38px', fontSize: '0.85rem' }}
            />
          </div>

          {grupoSelecionado && grupoSelecionado.trim() !== '' && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                checked={filtrarPorGrupo}
                onChange={e => setFiltrarPorGrupo(e.target.checked)}
                style={{ width: 'auto', margin: 0 }}
              />
              Apenas Grupo {grupoSelecionado}
            </label>
          )}
        </div>

        <style>{`
          .vercel-scroll {
            scrollbar-width: thin;
            scrollbar-color: rgba(156, 163, 175, 0.35) transparent;
          }
          .vercel-scroll::-webkit-scrollbar {
            width: 6px;
            height: 6px;
          }
          .vercel-scroll::-webkit-scrollbar-track {
            background: transparent;
          }
          .vercel-scroll::-webkit-scrollbar-button {
            display: none;
            width: 0;
            height: 0;
          }
          .vercel-scroll::-webkit-scrollbar-thumb {
            background: rgba(156, 163, 175, 0.35);
            border-radius: 9999px;
          }
          .vercel-scroll::-webkit-scrollbar-thumb:hover {
            background: rgba(156, 163, 175, 0.6);
          }
        `}</style>

        {/* Table */}
        <div className="vercel-scroll" style={{ overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
              <Loader2 className="animate-spin" style={{ margin: '0 auto 0.5rem', color: 'var(--color-primary)' }} />
              Carregando contas...
            </div>
          ) : filteredContas.length === 0 ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.9rem' }}>
              Nenhuma conta de ativação encontrada.
            </div>
          ) : (
            <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead style={{ position: 'sticky', top: 0, backgroundColor: 'var(--color-bg-surface)', zIndex: 1 }}>
                <tr>
                  <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left' }}>Grupo</th>
                  <th style={{ padding: '0.6rem 0.75rem', textAlign: 'center' }}>Conta Ativação</th>
                  <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left' }}>Empresa Ativação</th>
                  <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left' }}>Empresa Credora</th>
                  <th style={{ padding: '0.6rem 0.75rem', textAlign: 'right' }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {filteredContas.map(c => (
                  <tr
                    key={c.id}
                    onClick={() => onSelect(c)}
                    style={{ cursor: 'pointer', borderBottom: '1px solid var(--color-border)' }}
                  >
                    <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>
                      {formatGrupoLabel(c.grupo, c.nome_grupo)}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem', textAlign: 'center', fontWeight: 700, color: 'var(--color-primary)' }}>
                      {c.conta_ativacao}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem' }}>
                      {c.empresa_ativacao || '-'}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem' }}>
                      {c.empresa_credora || '-'}
                    </td>
                    <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={e => {
                          e.stopPropagation();
                          onSelect(c);
                        }}
                        style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                      >
                        Selecionar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '0.75rem 1.25rem',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            backgroundColor: 'var(--color-bg-body)',
            fontSize: '0.78rem',
            color: 'var(--color-text-muted)'
          }}
        >
          <span>{filteredContas.length} conta(s) exibida(s)</span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

