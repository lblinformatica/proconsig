'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import { Edit2, Trash2, Search, Plus, Percent, Check, X, Download } from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SortableTh } from '@/components/SortableTh';
import { useRouter } from 'next/navigation';
import { Coeficiente } from '@/lib/coeficientes';
import { exportToExcel } from '@/lib/exportExcel';

export default function CoeficientesPage() {
  const router = useRouter();
  const [coeficientes, setCoeficientes] = useState<Coeficiente[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [nivel, setNivel] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  type CoefSortField = 'prazo' | 'coef_min' | 'coef_max' | 'min_parcelas_refin' | 'ativo';
  const [sortField, setSortField] = useState<CoefSortField | null>('prazo');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: CoefSortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Modal State for Add / Edit
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    prazo: '',
    coef_min: '',
    coef_max: '',
    min_parcelas_refin: '',
    ativo: true
  });
  const [formError, setFormError] = useState('');

  // Notification / Alert Modal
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

  // 1. Check user permission
  useEffect(() => {
    const checkUser = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.push('/login');
        return;
      }
      const { data: profile } = await supabase
        .from('usuarios')
        .select('nivel')
        .eq('supabase_user_id', session.user.id)
        .single();

      if (profile) {
        setNivel(profile.nivel);
        if (profile.nivel !== 'admin') {
          router.push('/vendas');
        }
      }
    };
    checkUser();
  }, [router]);

  // 2. Fetch coeficientes
  const fetchCoeficientes = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .schema(DB_SCHEMA)
      .from('coeficientes')
      .select('*')
      .order('prazo', { ascending: true });

    if (error) {
      console.error('Erro ao buscar coeficientes:', error);
      showAlert('Erro', 'Não foi possível carregar os coeficientes.', 'danger');
    } else if (data) {
      setCoeficientes(data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchCoeficientes();
  }, [fetchCoeficientes]);

  // Form helpers
  const handleOpenAdd = () => {
    setEditingId(null);
    setForm({
      prazo: '',
      coef_min: '',
      coef_max: '',
      min_parcelas_refin: '',
      ativo: true
    });
    setFormError('');
    setShowModal(true);
  };

  const handleOpenEdit = (item: Coeficiente) => {
    setEditingId(item.id);
    setForm({
      prazo: String(item.prazo),
      coef_min: String(item.coef_min).replace('.', ','),
      coef_max: String(item.coef_max).replace('.', ','),
      min_parcelas_refin: item.min_parcelas_refin !== null && item.min_parcelas_refin !== undefined ? String(item.min_parcelas_refin) : '',
      ativo: item.ativo
    });
    setFormError('');
    setShowModal(true);
  };

  const parseNumber = (val: string): number => {
    if (!val) return NaN;
    const clean = val.replace(/\./g, '').replace(',', '.');
    return parseFloat(clean);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const prazoNum = parseInt(form.prazo, 10);
    const minNum = parseNumber(form.coef_min);
    const maxNum = parseNumber(form.coef_max);
    const minParcelasNum = form.min_parcelas_refin.trim() ? parseInt(form.min_parcelas_refin.trim(), 10) : null;

    if (isNaN(prazoNum) || prazoNum <= 0) {
      setFormError('Informe um prazo válido (número inteiro maior que 0).');
      return;
    }

    if (isNaN(minNum) || isNaN(maxNum)) {
      setFormError('Informe valores numéricos válidos para os coeficientes mínimo e máximo.');
      return;
    }

    if (minNum > maxNum) {
      setFormError('O coeficiente mínimo não pode ser maior que o coeficiente máximo.');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        // Update
        const { error } = await supabase
          .schema(DB_SCHEMA)
          .from('coeficientes')
          .update({
            prazo: prazoNum,
            coef_min: minNum,
            coef_max: maxNum,
            min_parcelas_refin: minParcelasNum,
            ativo: form.ativo,
            updated_at: new Date().toISOString()
          })
          .eq('id', editingId);

        if (error) throw error;
        showAlert('Sucesso', 'Coeficiente atualizado com sucesso!', 'success');
      } else {
        // Insert
        const { error } = await supabase
          .schema(DB_SCHEMA)
          .from('coeficientes')
          .insert({
            prazo: prazoNum,
            coef_min: minNum,
            coef_max: maxNum,
            min_parcelas_refin: minParcelasNum,
            ativo: form.ativo
          });

        if (error) throw error;
        showAlert('Sucesso', 'Coeficiente cadastrado com sucesso!', 'success');
      }

      setShowModal(false);
      fetchCoeficientes();
    } catch (err: any) {
      setFormError(err.message || 'Erro ao salvar coeficiente.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (item: Coeficiente) => {
    const newStatus = !item.ativo;
    const { error } = await supabase
      .schema(DB_SCHEMA)
      .from('coeficientes')
      .update({ ativo: newStatus, updated_at: new Date().toISOString() })
      .eq('id', item.id);

    if (error) {
      showAlert('Erro', 'Não foi possível alterar o status do coeficiente.', 'danger');
    } else {
      fetchCoeficientes();
    }
  };

  const handleDelete = async (id: string, prazo: number) => {
    showConfirm(
      'Excluir Coeficiente',
      `Tem certeza que deseja excluir o coeficiente para o prazo de ${prazo}x? Esta ação não poderá ser desfeita.`,
      async () => {
        const { error } = await supabase
          .schema(DB_SCHEMA)
          .from('coeficientes')
          .delete()
          .eq('id', id);

        if (error) {
          showAlert('Erro', 'Erro ao excluir coeficiente: ' + error.message, 'danger');
        } else {
          showAlert('Sucesso', 'Coeficiente excluído com sucesso!', 'success');
          fetchCoeficientes();
        }
      },
      'danger'
    );
  };

  // Filter and sort list by search term
  const filteredCoeficientes = coeficientes
    .filter(c => {
      if (!search.trim()) return true;
      const term = search.trim().toLowerCase();
      const prazoStr = `${c.prazo}x`;
      const minStr = String(c.coef_min);
      const maxStr = String(c.coef_max);
      return prazoStr.includes(term) || String(c.prazo).includes(term) || minStr.includes(term) || maxStr.includes(term);
    })
    .sort((a, b) => {
      if (!sortField) return 0;
      const dir = sortDirection === 'asc' ? 1 : -1;
      if (sortField === 'ativo') return dir * (Number(Boolean(a.ativo)) - Number(Boolean(b.ativo)));
      if (sortField === 'min_parcelas_refin') return dir * ((a.min_parcelas_refin ?? 0) - (b.min_parcelas_refin ?? 0));
      return dir * (Number(a[sortField] ?? 0) - Number(b[sortField] ?? 0));
    });

  const handleExport = async () => {
    if (filteredCoeficientes.length === 0) {
      showAlert('Aviso', 'Nenhum coeficiente encontrado para exportar.');
      return;
    }
    setExporting(true);
    try {
      const rows = filteredCoeficientes.map(c => ({
        prazo: `${c.prazo}x`,
        coef_min: Number(c.coef_min || 0),
        coef_max: Number(c.coef_max || 0),
        min_parcelas_refin: c.min_parcelas_refin ?? 0,
        ativo: c.ativo ? 'Ativo' : 'Inativo'
      }));

      await exportToExcel(
        'Coeficientes',
        'coeficientes',
        [
          { header: 'Prazo', key: 'prazo', align: 'center' },
          { header: 'Coef. Mínimo', key: 'coef_min', align: 'center', numFmt: '0.000000' },
          { header: 'Coef. Máximo', key: 'coef_max', align: 'center', numFmt: '0.000000' },
          { header: 'Mín. Parcelas Refin', key: 'min_parcelas_refin', align: 'center' },
          { header: 'Status', key: 'ativo', align: 'center' }
        ],
        rows
      );
    } catch (err: any) {
      showAlert('Erro', 'Falha ao exportar coeficientes: ' + (err?.message || ''), 'danger');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <ConfirmModal
        isOpen={notification.isOpen}
        title={notification.title}
        message={notification.message}
        onConfirm={notification.onConfirm || (() => setNotification(prev => ({ ...prev, isOpen: false })))}
        onCancel={notification.onCancel}
        confirmText={notification.confirmText || (notification.onCancel ? 'Confirmar' : 'Entendi')}
        cancelText="Cancelar"
        confirmType={notification.type}
      />

      {/* Modal Add / Edit */}
      {showModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)', zIndex: 1000,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem'
        }}>
          <div className="card" style={{ maxWidth: '500px', width: '100%', padding: '1.5rem', borderRadius: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
                {editingId ? 'Editar Coeficiente' : 'Novo Coeficiente'}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            {formError && (
              <div style={{
                padding: '0.75rem', marginBottom: '1rem', borderRadius: '6px',
                backgroundColor: 'rgba(239, 68, 68, 0.1)', color: 'var(--color-danger)', fontSize: '0.85rem'
              }}>
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmitForm}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    Prazo (em meses)
                  </label>
                  <input
                    type="number"
                    value={form.prazo}
                    onChange={e => setForm(f => ({ ...f, prazo: e.target.value }))}
                    placeholder="Ex: 1, 3, 6, 12, 15"
                    required
                    style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                      Coeficiente Mínimo
                    </label>
                    <input
                      type="text"
                      value={form.coef_min}
                      onChange={e => setForm(f => ({ ...f, coef_min: e.target.value }))}
                      placeholder="Ex: 1,170"
                      required
                      style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                      Coeficiente Máximo
                    </label>
                    <input
                      type="text"
                      value={form.coef_max}
                      onChange={e => setForm(f => ({ ...f, coef_max: e.target.value }))}
                      placeholder="Ex: 1,400"
                      required
                      style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    Mínimo de Parcelas Refinanciáveis
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={form.min_parcelas_refin}
                    onChange={e => setForm(f => ({ ...f, min_parcelas_refin: e.target.value.replace(/\D/g, '') }))}
                    placeholder="Ex: 4"
                    style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
                  <input
                    type="checkbox"
                    id="coef_ativo"
                    checked={form.ativo}
                    onChange={e => setForm(f => ({ ...f, ativo: e.target.checked }))}
                    style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                  />
                  <label htmlFor="coef_ativo" style={{ fontSize: '0.9rem', cursor: 'pointer' }}>
                    Coeficiente Ativo (disponível para cálculo nas vendas)
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn btn-secondary"
                  disabled={saving}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving}
                >
                  {saving ? 'Salva...' : editingId ? 'Atualizar' : 'Cadastrar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Main Page Layout */}
      <div className="animate-fade-in" style={{ width: '100%', maxWidth: '1200px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              Coeficientes
            </h2>
            <p style={{ color: 'var(--color-text-muted)', margin: '0.25rem 0 0 0', fontSize: '0.9rem' }}>
              Gerencie a tabela de prazos e coeficientes para cálculo automático de prazo nas vendas.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <button
              onClick={handleExport}
              className="btn btn-secondary"
              disabled={exporting || loading}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <Download size={18} /> {exporting ? 'Exportando...' : 'Exportar'}
            </button>
            <button
              onClick={handleOpenAdd}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <Plus size={18} /> Novo Coeficiente
            </button>
          </div>
        </div>

        {/* Filter Card */}
        <div className="card" style={{ marginBottom: '1.5rem', padding: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', maxWidth: '400px' }}>
            <Search size={18} style={{ color: 'var(--color-text-muted)' }} />
            <input
              type="text"
              placeholder="Buscar por prazo ou coeficiente..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: '100%', border: 'none', background: 'transparent', outline: 'none', color: 'var(--color-text-main)' }}
            />
          </div>
        </div>

        {/* Table Card */}
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
              Carregando coeficientes...
            </div>
          ) : filteredCoeficientes.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
              Nenhum coeficiente encontrado.
            </div>
          ) : (
            <>
              <style>{`
                .coeficientes-report-table {
                  width: 100%;
                  border-collapse: collapse;
                }
                .coeficientes-report-table th,
                .coeficientes-report-table td {
                  padding: 0.5rem 0.5rem !important;
                  font-size: 0.78rem !important;
                }
              `}</style>
              <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="table coeficientes-report-table">
                  <thead>
                    <tr>
                      <SortableTh label="Prazo" field="prazo" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="80px" />
                      <SortableTh label="Coeficiente Mínimo" field="coef_min" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="145px" />
                      <SortableTh label="Coeficiente Máximo" field="coef_max" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="145px" />
                      <SortableTh label="Faixa de Aplicação" field="coef_min" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="165px" />
                      <SortableTh label="Mínimo Parcelas Refinanciamento" field="min_parcelas_refin" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="215px" />
                      <SortableTh label="Status" field="ativo" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="95px" />
                      <th style={{ textAlign: 'right', whiteSpace: 'nowrap', width: '90px' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCoeficientes.map(item => (
                      <tr key={item.id}>
                        <td style={{ textAlign: 'center', fontWeight: 700, color: 'var(--color-primary)', whiteSpace: 'nowrap' }}>
                          {item.prazo}x
                        </td>
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          {Number(item.coef_min).toFixed(6).replace('.', ',')}
                        </td>
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          {Number(item.coef_max).toFixed(6).replace('.', ',')}
                        </td>
                        <td style={{ color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                          {Number(item.coef_min).toFixed(4).replace('.', ',')} até {Number(item.coef_max).toFixed(4).replace('.', ',')}
                        </td>
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          {item.min_parcelas_refin ?? '-'}
                        </td>
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          <button
                            onClick={() => handleToggleStatus(item)}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
                            title={item.ativo ? 'Clique para inativar' : 'Clique para ativar'}
                          >
                            {item.ativo ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 700, fontSize: '0.85rem', color: 'var(--color-success)' }}>
                                <Check size={12} /> Ativo
                              </span>
                            ) : (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 700, fontSize: '0.85rem', color: 'var(--color-warning)' }}>
                                <X size={12} /> Inativo
                              </span>
                            )}
                          </button>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                            <button
                              onClick={() => handleOpenEdit(item)}
                              className="btn btn-secondary"
                              style={{ padding: '0.4rem' }}
                              title="Editar"
                            >
                              <Edit2 size={16} />
                            </button>
                            <button
                              onClick={() => handleDelete(item.id, item.prazo)}
                              className="btn btn-secondary"
                              style={{ padding: '0.4rem', color: 'var(--color-danger)' }}
                              title="Excluir"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
