'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import { Edit2, Trash2, Search, Plus, Filter, User, Download } from 'lucide-react';
import Link from 'next/link';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';
import { exportToExcel } from '@/lib/exportExcel';

const PAGE_SIZE = 50;

export default function VendedoresList() {
  const [vendedores, setVendedores] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [nivel, setNivel] = useState('');
  const [exporting, setExporting] = useState(false);

  type VendedorSortField = 'codigo' | 'nome' | 'meta' | 'meta_diaria' | 'ativo';
  const [sortField, setSortField] = useState<VendedorSortField | null>('codigo');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: VendedorSortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setPage(0);
  };

  const [notification, setNotification] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'success' | 'danger' | 'primary';
    confirmText?: string;
    onConfirm?: () => void;
    onCancel?: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    type: 'primary'
  });

  const showAlert = (title: string, message: string, type: 'success' | 'danger' | 'primary' = 'primary') => {
    setNotification({
      isOpen: true,
      title,
      message,
      type,
      onConfirm: () => setNotification(prev => ({ ...prev, isOpen: false }))
    });
  };

  const showConfirm = (title: string, message: string, onConfirm: () => void, type: 'danger' | 'primary' = 'primary') => {
    setNotification({
      isOpen: true,
      title,
      message,
      type,
      onConfirm: () => {
        onConfirm();
        setNotification(prev => ({ ...prev, isOpen: false }));
      },
      onCancel: () => setNotification(prev => ({ ...prev, isOpen: false }))
    });
  };

  useEffect(() => {
    const fetchProfile = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        const { data: profile } = await supabase.from('usuarios').select('nivel').eq('supabase_user_id', session.user.id).single();
        if (profile) setNivel(profile.nivel);
      }
    };
    fetchProfile();
  }, []);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setPage(0);
  };

  const fetchVendedores = useCallback(async () => {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .schema(DB_SCHEMA)
      .from('vendedores')
      .select('*', { count: 'exact' })
      .order(sortField || 'codigo', { ascending: sortField ? sortDirection === 'asc' : true })
      .range(from, to);

    if (search) {
      query = query.or(`nome.ilike.%${search}%,codigo.ilike.%${search}%`);
    }

    const { data, count, error } = await query;
    if (error) {
      console.error('Erro ao buscar vendedores:', error);
      showAlert('Erro', 'Não foi possível carregar os vendedores.', 'danger');
    } else {
      if (data) setVendedores(data);
      if (count !== null) setTotal(count);
    }
    setLoading(false);
  }, [page, search, sortField, sortDirection]);

  useEffect(() => {
    fetchVendedores();
  }, [page, search, sortField, sortDirection, fetchVendedores]);

  const handleDelete = async (id: string) => {
    const seller = vendedores.find(v => v.id === id);
    if (!seller) return;

    setLoading(true);
    // Check if the seller has registered sales
    const { count, error: countError } = await supabase
      .schema(DB_SCHEMA)
      .from('vendas')
      .select('*', { count: 'exact', head: true })
      .or(`corretor.eq."${seller.codigo}",carteira.eq."${seller.codigo}"`);

    setLoading(false);

    if (countError) {
      console.error('Erro ao verificar vendas:', countError);
      showAlert('Erro', 'Não foi possível verificar as vendas do vendedor.', 'danger');
      return;
    }

    if (count && count > 0) {
      // Show warning modal suggesting deactivation
      setNotification({
        isOpen: true,
        title: 'Não é possível excluir',
        message: `Este vendedor possui ${count} venda(s) cadastrada(s) no sistema e não pode ser excluído por segurança dos dados. Recomendamos desativar o vendedor. Deseja desativá-lo agora?`,
        type: 'primary',
        confirmText: 'Desativar Vendedor',
        onConfirm: async () => {
          setLoading(true);
          const { error: updateError } = await supabase
            .schema(DB_SCHEMA)
            .from('vendedores')
            .update({ ativo: false })
            .eq('id', id);

          setLoading(false);
          setNotification(prev => ({ ...prev, isOpen: false }));

          if (updateError) {
            showAlert('Erro', 'Erro ao desativar vendedor: ' + updateError.message, 'danger');
          } else {
            fetchVendedores();
            showAlert('Sucesso', 'Vendedor desativado com sucesso!', 'success');
          }
        },
        onCancel: () => setNotification(prev => ({ ...prev, isOpen: false }))
      });
      return;
    }

    // Show normal delete modal
    setNotification({
      isOpen: true,
      title: 'Excluir Vendedor',
      message: 'Tem certeza que deseja excluir este vendedor? Esta ação não pode ser desfeita.',
      type: 'danger',
      confirmText: 'Sim, Confirmar',
      onConfirm: async () => {
        setLoading(true);
        const { error } = await supabase
          .schema(DB_SCHEMA)
          .from('vendedores')
          .delete()
          .eq('id', id);

        setLoading(false);
        setNotification(prev => ({ ...prev, isOpen: false }));

        if (error) {
          showAlert('Erro', 'Erro ao excluir vendedor: ' + error.message, 'danger');
        } else {
          fetchVendedores();
          showAlert('Sucesso', 'Vendedor excluído com sucesso!', 'success');
        }
      },
      onCancel: () => setNotification(prev => ({ ...prev, isOpen: false }))
    });
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      let allData: any[] = [];
      let pageIdx = 0;
      const batchSize = 1000;
      let hasMore = true;

      while (hasMore) {
        let query = supabase
          .schema(DB_SCHEMA)
          .from('vendedores')
          .select('*')
          .order(sortField || 'codigo', { ascending: sortField ? sortDirection === 'asc' : true })
          .range(pageIdx * batchSize, (pageIdx + 1) * batchSize - 1);

        if (search) {
          query = query.or(`nome.ilike.%${search}%,codigo.ilike.%${search}%`);
        }

        const { data, error } = await query;
        if (error) throw error;
        if (data && data.length > 0) {
          allData = [...allData, ...data];
          if (data.length < batchSize) hasMore = false;
          else pageIdx++;
        } else {
          hasMore = false;
        }
      }

      if (allData.length === 0) {
        showAlert('Aviso', 'Nenhum vendedor encontrado para exportar.');
        return;
      }

      const rows = allData.map(v => ({
        codigo: v.codigo || '-',
        nome: v.nome || '-',
        meta: Number(v.meta || 0),
        meta_diaria: Number(v.meta_diaria || 0),
        ativo: v.ativo ? 'Ativo' : 'Inativo'
      }));

      await exportToExcel(
        'Vendedores',
        'vendedores',
        [
          { header: 'Código', key: 'codigo', align: 'center' },
          { header: 'Nome', key: 'nome', align: 'left' },
          { header: 'Meta (R$)', key: 'meta', align: 'right', numFmt: '#,##0.00' },
          { header: 'Meta Diária (R$)', key: 'meta_diaria', align: 'right', numFmt: '#,##0.00' },
          { header: 'Status', key: 'ativo', align: 'center' }
        ],
        rows
      );
    } catch (err: any) {
      showAlert('Erro', 'Falha ao exportar vendedores: ' + (err?.message || ''), 'danger');
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <>
      <ConfirmModal
        isOpen={notification.isOpen}
        title={notification.title}
        message={notification.message}
        confirmType={notification.type}
        onConfirm={notification.onConfirm || (() => { })}
        onCancel={notification.onCancel}
        confirmText={notification.confirmText || (notification.onCancel ? 'Sim, Confirmar' : 'Entendi')}
      />

      <div className="animate-fade-in">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>Vendedores</h2>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.5rem' }}>Gerencie o cadastro de vendedores do sistema.</p>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <button
              className="btn btn-secondary"
              onClick={handleExport}
              disabled={exporting || loading}
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <Download size={18} /> {exporting ? 'Exportando...' : 'Exportar'}
            </button>
            <Link href="/vendedores/novo" className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Plus size={18} /> Novo Vendedor
            </Link>
          </div>
        </div>

        <div className="card" style={{ marginBottom: '2rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={18} style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
            <input type="text" placeholder="Buscar por Código ou Nome..." value={search} onChange={handleSearchChange} style={{ paddingLeft: '2.75rem', width: '100%' }} />
          </div>
          <button className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }} onClick={() => fetchVendedores()}>
            <Filter size={18} /> Filtrar
          </button>
        </div>

        <div className="card">
          {loading ? (
            <div style={{ textAlign: 'center', padding: '4rem' }}>Carregando vendedores...</div>
          ) : vendedores.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Nenhum vendedor encontrado.</div>
          ) : (
            <>
              <style>{`
                .vendedores-report-table {
                  width: 100%;
                  border-collapse: collapse;
                }
                .vendedores-report-table th,
                .vendedores-report-table td {
                  padding: 0.5rem 0.5rem !important;
                  font-size: 0.78rem !important;
                }
              `}</style>
              <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="table vendedores-report-table">
                  <thead>
                    <tr>
                      <SortableTh label="Código" field="codigo" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="80px" />
                      <SortableTh label="Nome" field="nome" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="200px" />
                      <SortableTh label="Formatado (Código - Nome)" field="codigo" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="240px" />
                      <SortableTh label="Meta Mensal" field="meta" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="right" width="120px" />
                      <SortableTh label="Meta Diária" field="meta_diaria" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="right" width="120px" />
                      <SortableTh label="Status" field="ativo" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="85px" />
                      <th style={{ textAlign: 'right', whiteSpace: 'nowrap', width: '90px' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendedores.map((v) => (
                      <tr key={v.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{v.codigo}</td>
                        <td style={{ maxWidth: '200px', whiteSpace: 'nowrap' }} title={v.nome}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', overflow: 'hidden' }}>
                            <div style={{ width: '24px', height: '24px', flexShrink: 0, borderRadius: '50%', backgroundColor: 'var(--color-bg-body)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' }}>
                              <User size={13} />
                            </div>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.nome}</span>
                          </div>
                        </td>
                        <td style={{ color: 'var(--color-text-muted)', maxWidth: '240px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={`${v.codigo} - ${v.nome}`}>
                          {`${v.codigo} - ${v.nome}`}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {v.meta ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v.meta) : 'R$ 0,00'}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {v.meta_diaria ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v.meta_diaria) : 'R$ 0,00'}
                        </td>
                        <td
                          style={{
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                            color: v.ativo ? 'var(--color-success)' : 'var(--color-danger)'
                          }}
                        >
                          {v.ativo ? 'Ativo' : 'Inativo'}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
                            <Link href={`/vendedores/${v.id}/editar`} className="btn btn-secondary" style={{ padding: '0.3rem' }} title="Editar">
                              <Edit2 size={15} />
                            </Link>
                            {nivel === 'admin' && (
                              <button className="btn btn-danger" style={{ padding: '0.3rem', background: 'transparent', color: 'var(--color-danger)', border: 'none' }} onClick={() => handleDelete(v.id)} title="Excluir">
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {total > 0 && (
                <Pagination
                  page={page}
                  totalPages={totalPages}
                  totalItems={total}
                  itemLabel="vendedores"
                  onPageChange={setPage}
                  showWhenSinglePage={true}
                  padding="1.5rem 0 0 0"
                  marginTop="1.5rem"
                />
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
