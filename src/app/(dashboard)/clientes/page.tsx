'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Edit2, Trash2, Search, Plus, Filter, User, Copy, Check, Download } from 'lucide-react';
import Link from 'next/link';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';
import { exportToExcel } from '@/lib/exportExcel';

const PAGE_SIZE = 50;

export default function ClientesList() {
  const [clientes, setClientes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [nivel, setNivel] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  type ClienteSortField = 'nome' | 'cpf' | 'email' | 'telefone';
  const [sortField, setSortField] = useState<ClienteSortField | null>('nome');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: ClienteSortField) => {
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
    onConfirm?: () => void;
    onCancel?: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    type: 'primary'
  });

  const showAlert = (title: string, message: string, type: 'success' | 'danger' | 'primary' = 'primary') => {
    setNotification({ isOpen: true, title, message, type, onConfirm: () => setNotification(prev => ({ ...prev, isOpen: false })) });
  };

  const showConfirm = (title: string, message: string, onConfirm: () => void, type: 'danger' | 'primary' = 'primary') => {
    setNotification({
      isOpen: true,
      title,
      message,
      type,
      onConfirm: () => { onConfirm(); setNotification(prev => ({ ...prev, isOpen: false })); },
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
    const v = e.target.value;
    if (/[a-zA-Z]/.test(v)) {
      setSearch(v);
    } else {
      const digits = v.replace(/\D/g, '').slice(0, 11);
      let formatted = digits;
      if (digits.length > 9) {
        formatted = `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
      } else if (digits.length > 6) {
        formatted = `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
      } else if (digits.length > 3) {
        formatted = `${digits.slice(0, 3)}.${digits.slice(3)}`;
      }
      setSearch(formatted);
    }
    setPage(0);
  };

  const fetchClientes = useCallback(async () => {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from('clientes')
      .select('*', { count: 'exact' })
      .order(sortField || 'nome', { ascending: sortField ? sortDirection === 'asc' : true })
      .range(from, to);

    if (search) {
      query = query.or(`nome.ilike.%${search}%,cpf.ilike.%${search}%`);
    }

    const { data, count } = await query;
    if (data) setClientes(data);
    if (count !== null) setTotal(count);
    setLoading(false);
  }, [page, search, sortField, sortDirection]);

  useEffect(() => {
    fetchClientes();
  }, [page, search, sortField, sortDirection, fetchClientes]);

  const handleDelete = async (id: string) => {
    showConfirm(
      'Excluir Cliente',
      'Tem certeza que deseja excluir este cliente? Esta ação não pode ser desfeita.',
      async () => {
        setLoading(true);
        const { error } = await supabase.from('clientes').delete().eq('id', id);
        if (error) {
          showAlert('Erro', 'Erro ao excluir cliente: ' + (error.code === '23503' ? 'Este cliente possui vendas vinculadas e não pode ser excluído.' : error.message), 'danger');
        } else {
          fetchClientes();
          showAlert('Sucesso', 'Cliente excluído com sucesso!', 'success');
        }
        setLoading(false);
      },
      'danger'
    );
  };

  const handleCopy = (cpf: string, id: string) => {
    navigator.clipboard.writeText(cpf);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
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
          .from('clientes')
          .select('*')
          .order(sortField || 'nome', { ascending: sortField ? sortDirection === 'asc' : true })
          .range(pageIdx * batchSize, (pageIdx + 1) * batchSize - 1);

        if (search) {
          query = query.or(`nome.ilike.%${search}%,cpf.ilike.%${search}%`);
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
        showAlert('Aviso', 'Nenhum cliente encontrado para exportar.');
        return;
      }

      const { data: telData } = await supabase
        .from('telefones')
        .select('cliente_id, telefone, tipo');

      const telByClient = new Map<string, string[]>();
      (telData || []).forEach((t: any) => {
        if (!t.cliente_id || !t.telefone) return;
        const label = t.tipo ? `${t.telefone} (${t.tipo})` : String(t.telefone);
        if (!telByClient.has(t.cliente_id)) telByClient.set(t.cliente_id, []);
        telByClient.get(t.cliente_id)!.push(label);
      });

      const formatDateBR = (val: any) => {
        if (!val) return '';
        const d = new Date(String(val).includes('T') ? val : `${val}T12:00:00`);
        return isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
      };

      const rows = allData.map(c => ({
        nome: c.nome || '',
        cpf: c.cpf || '',
        tipo_cliente: c.tipo_cliente || '',
        data_nascimento: formatDateBR(c.data_nascimento),
        sexo: c.sexo || '',
        estado_civil: c.estado_civil || '',
        naturalidade: c.naturalidade || '',
        nacionalidade: c.nacionalidade || '',
        email: c.email || '',
        telefones: (telByClient.get(c.id) || []).join(' | '),
        nome_pai: c.nome_pai || '',
        nome_mae: c.nome_mae || '',
        conjuge: c.conjuge || '',
        rg: c.rg || '',
        uf_rg: c.uf_rg || '',
        orgao_expedidor: c.orgao_expedidor || '',
        data_emissao_rg: formatDateBR(c.data_emissao_rg),
        cep: c.cep || '',
        endereco: c.endereco || '',
        numero: c.numero || '',
        complemento: c.complemento || '',
        bairro: c.bairro || '',
        cidade: c.cidade || '',
        estado: c.estado || '',
        ocupacao: c.ocupacao || '',
        ocupacao_detalhe: c.ocupacao_detalhe || '',
        especie: c.especie || '',
        data_admissao: formatDateBR(c.data_admissao),
        salario: c.salario !== null && c.salario !== undefined && c.salario !== '' ? Number(c.salario) : '',
        banco: c.banco || '',
        tipo_conta: c.tipo_conta || '',
        agencia: c.agencia || '',
        agencia_dv: c.agencia_dv || '',
        conta: c.conta || '',
        conta_dv: c.conta_dv || '',
        op: c.op || '',
        dia_util: c.dia_util || '',
        forma_credito: c.forma_credito === 'pix' ? 'PIX' : c.forma_credito ? 'Crédito em Conta' : '',
        credito_banco: c.credito_banco || '',
        credito_tipo_conta: c.credito_tipo_conta || '',
        credito_agencia: c.credito_agencia || '',
        credito_agencia_dv: c.credito_agencia_dv || '',
        credito_conta: c.credito_conta || '',
        credito_conta_dv: c.credito_conta_dv || '',
        pix_tipo_chave: c.pix_tipo_chave || '',
        pix_chave: c.pix_chave || '',
        created_at: c.created_at ? new Date(c.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : ''
      }));

      await exportToExcel(
        'Clientes',
        'clientes',
        [
          { header: 'Nome', key: 'nome', align: 'left' },
          { header: 'CPF', key: 'cpf', align: 'center' },
          { header: 'Tipo Cliente', key: 'tipo_cliente', align: 'center' },
          { header: 'Data Nascimento', key: 'data_nascimento', align: 'center' },
          { header: 'Sexo', key: 'sexo', align: 'center' },
          { header: 'Estado Civil', key: 'estado_civil', align: 'center' },
          { header: 'Naturalidade', key: 'naturalidade', align: 'left' },
          { header: 'Nacionalidade', key: 'nacionalidade', align: 'left' },
          { header: 'E-mail', key: 'email', align: 'left' },
          { header: 'Telefones', key: 'telefones', align: 'left' },
          { header: 'Nome do Pai', key: 'nome_pai', align: 'left' },
          { header: 'Nome da Mãe', key: 'nome_mae', align: 'left' },
          { header: 'Cônjuge', key: 'conjuge', align: 'left' },
          { header: 'RG', key: 'rg', align: 'center' },
          { header: 'UF RG', key: 'uf_rg', align: 'center' },
          { header: 'Órgão Expedidor', key: 'orgao_expedidor', align: 'center' },
          { header: 'Data Emissão RG', key: 'data_emissao_rg', align: 'center' },
          { header: 'CEP', key: 'cep', align: 'center' },
          { header: 'Endereço', key: 'endereco', align: 'left' },
          { header: 'Número', key: 'numero', align: 'center' },
          { header: 'Complemento', key: 'complemento', align: 'left' },
          { header: 'Bairro', key: 'bairro', align: 'left' },
          { header: 'Cidade', key: 'cidade', align: 'left' },
          { header: 'Estado', key: 'estado', align: 'center' },
          { header: 'Ocupação', key: 'ocupacao', align: 'left' },
          { header: 'Detalhe Ocupação', key: 'ocupacao_detalhe', align: 'left' },
          { header: 'Espécie', key: 'especie', align: 'center' },
          { header: 'Data Admissão', key: 'data_admissao', align: 'center' },
          { header: 'Salário (R$)', key: 'salario', align: 'right', numFmt: '#,##0.00' },
          { header: 'Banco (Débito)', key: 'banco', align: 'left' },
          { header: 'Tipo Conta (Débito)', key: 'tipo_conta', align: 'center' },
          { header: 'Agência (Débito)', key: 'agencia', align: 'center' },
          { header: 'DV Agência (Débito)', key: 'agencia_dv', align: 'center' },
          { header: 'Conta (Débito)', key: 'conta', align: 'center' },
          { header: 'DV Conta (Débito)', key: 'conta_dv', align: 'center' },
          { header: 'OP (Débito)', key: 'op', align: 'center' },
          { header: 'Dia Útil', key: 'dia_util', align: 'center' },
          { header: 'Forma Recebimento', key: 'forma_credito', align: 'center' },
          { header: 'Banco (Crédito)', key: 'credito_banco', align: 'left' },
          { header: 'Tipo Conta (Crédito)', key: 'credito_tipo_conta', align: 'center' },
          { header: 'Agência (Crédito)', key: 'credito_agencia', align: 'center' },
          { header: 'DV Agência (Crédito)', key: 'credito_agencia_dv', align: 'center' },
          { header: 'Conta (Crédito)', key: 'credito_conta', align: 'center' },
          { header: 'DV Conta (Crédito)', key: 'credito_conta_dv', align: 'center' },
          { header: 'Tipo Chave PIX', key: 'pix_tipo_chave', align: 'center' },
          { header: 'Chave PIX', key: 'pix_chave', align: 'left' },
          { header: 'Data Cadastro', key: 'created_at', align: 'center' }
        ],
        rows
      );
    } catch (err: any) {
      showAlert('Erro', 'Falha ao exportar clientes: ' + (err?.message || ''), 'danger');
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
        confirmText={notification.onCancel ? 'Sim, Confirmar' : 'Entendi'}
      />

      <div className="animate-fade-in">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>Clientes</h2>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.5rem' }}>Gerencie o cadastro de clientes do sistema.</p>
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
            <Link href="/clientes/novo" className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Plus size={18} /> Novo Cliente
            </Link>
          </div>
        </div>

        <div className="card" style={{ marginBottom: '2rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={18} style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
            <input type="text" placeholder="Buscar por Nome ou CPF..." value={search} onChange={handleSearchChange} style={{ paddingLeft: '2.75rem', width: '100%' }} />
          </div>
          <button className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }} onClick={() => fetchClientes()}>
            <Filter size={18} /> Filtrar
          </button>
        </div>

        <div className="card">
          {loading ? (
            <div style={{ textAlign: 'center', padding: '4rem' }}>Carregando clientes...</div>
          ) : clientes.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Nenhum cliente encontrado.</div>
          ) : (
            <>
              <style>{`
                .clientes-report-table {
                  width: 100%;
                  border-collapse: collapse;
                }
                .clientes-report-table th,
                .clientes-report-table td {
                  padding: 0.5rem 0.5rem !important;
                  font-size: 0.78rem !important;
                }
              `}</style>
              <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="table clientes-report-table">
                  <thead>
                    <tr>
                      <SortableTh label="Nome" field="nome" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="260px" />
                      <SortableTh label="CPF" field="cpf" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="140px" />
                      <SortableTh label="Email" field="email" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="240px" />
                      <SortableTh label="Telefone" field="telefone" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="140px" />
                      <th style={{ textAlign: 'right', whiteSpace: 'nowrap', width: '90px' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientes.map((c) => (
                      <tr key={c.id}>
                        <td style={{ maxWidth: '260px', whiteSpace: 'nowrap' }} title={c.nome}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', overflow: 'hidden' }}>
                            <div style={{ width: '24px', height: '24px', flexShrink: 0, borderRadius: '50%', backgroundColor: 'var(--color-bg-body)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' }}>
                              <User size={13} />
                            </div>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.nome}</span>
                          </div>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            {c.cpf}
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(c.cpf);
                                showAlert('Copiado', 'CPF copiado para a área de transferência!', 'success');
                              }}
                              style={{ background: 'transparent', border: 'none', padding: '0.15rem', cursor: 'pointer', color: 'var(--color-text-muted)', display: 'flex' }}
                              title="Copiar CPF"
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </td>
                        <td style={{ maxWidth: '240px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={c.email || '-'}>{c.email || '-'}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{c.telefone || '-'}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
                            <Link href={`/clientes/${c.id}/editar`} className="btn btn-secondary" style={{ padding: '0.3rem' }} title="Editar">
                              <Edit2 size={15} />
                            </Link>
                            {nivel === 'admin' && (
                              <button className="btn btn-danger" style={{ padding: '0.3rem', background: 'transparent', color: 'var(--color-danger)', border: 'none' }} onClick={() => handleDelete(c.id)} title="Excluir">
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

              <Pagination
                page={page}
                totalPages={totalPages}
                totalItems={total}
                itemLabel="clientes"
                onPageChange={setPage}
                showWhenSinglePage={total > 0}
                padding="1.5rem 0 0 0"
                marginTop="1.5rem"
              />
            </>
          )}
        </div>

      </div>
    </>
  );
}
