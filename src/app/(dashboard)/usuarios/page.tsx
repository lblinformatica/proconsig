'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { ShieldCheck, XCircle, Search, UserCheck, Shield, Edit2, Trash2, UserMinus, BarChart, TrendingUp, LogIn, Download } from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { EditUserModal } from '@/components/EditUserModal';
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';
import { adminChangeUserStatus, adminDeleteUser } from '@/app/actions/admin';
import { exportToExcel } from '@/lib/exportExcel';

const PAGE_SIZE = 50;

export default function UsuariosPage() {
  const [usuarios, setUsuarios] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);

  type UsuarioSortField = 'nome' | 'conta' | 'email' | 'nivel' | 'ultima_atividade' | 'ultimo_login' | 'status' | 'created_at';
  const [sortField, setSortField] = useState<UsuarioSortField | null>('created_at');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleSort = (field: UsuarioSortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'ultimo_login' || field === 'ultima_atividade' ? 'desc' : 'asc');
    }
    setPage(0);
  };

  // Notification Modal State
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

  // Modal States
  const [modalOpen, setModalOpen] = useState(false);
  const [actionType, setActionType] = useState<'approve_op' | 'approve_admin' | 'deactivate' | 'reactivate' | 'reject' | 'delete' | null>(null);
  const [selectedUser, setSelectedUser] = useState<any>(null);

  // Edit Modal State
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [userToEdit, setUserToEdit] = useState<any>(null);
  const [impersonatingId, setImpersonatingId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const handleImpersonate = (usr: any) => {
    showConfirm(
      'Acessar como Usuário',
      `Deseja entrar no sistema usando o perfil de ${usr.nome} (${usr.nivel})?`,
      async () => {
        setImpersonatingId(usr.id);
        try {
          let { data: { session } } = await supabase.auth.getSession();
          const { data: refreshed } = await supabase.auth.refreshSession();
          if (refreshed?.session) {
            session = refreshed.session;
          }
          if (!session?.access_token) {
            showAlert('Erro', 'Sessão expirada. Faça login novamente.', 'danger');
            return;
          }

          const resp = await fetch('/api/auth/impersonate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ targetUserId: usr.id })
          });

          const data = await resp.json();
          if (!resp.ok || !data?.hashed_token) {
            showAlert('Erro', data?.error || 'Não foi possível acessar como este usuário.', 'danger');
            return;
          }

          const { error: otpError } = await supabase.auth.verifyOtp({
            token_hash: data.hashed_token,
            type: 'magiclink'
          });

          if (otpError) {
            showAlert('Erro', otpError.message || 'Falha ao autenticar sessão do usuário.', 'danger');
            return;
          }

          window.location.href = '/dashboard';
        } catch (err: any) {
          showAlert('Erro', err?.message || 'Erro inesperado ao trocar de usuário.', 'danger');
        } finally {
          setImpersonatingId(null);
        }
      },
      'primary'
    );
  };

  const fetchUsuarios = useCallback(async () => {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from('usuarios')
      .select('*', { count: 'exact' })
      .order(sortField || 'created_at', { ascending: sortField ? sortDirection === 'asc' : false })
      .range(from, to);

    if (busca) {
      query = query.or(`nome.ilike.%${busca}%,email.ilike.%${busca}%`);
    }

    const { data, count } = await query;
    if (data) setUsuarios(data);
    if (count !== null) setTotal(count);
    setLoading(false);
  }, [page, busca, sortField, sortDirection]);

  useEffect(() => {
    fetchUsuarios();
  }, [fetchUsuarios]);

  const isOnline = (ultimaAtividadeStr: string | null) => {
    if (!ultimaAtividadeStr) return false;
    const lastActive = new Date(ultimaAtividadeStr).getTime();
    return (Date.now() - lastActive) < 90000;
  };

  const formatLastLogin = (ultimoLoginStr: string | null) => {
    if (!ultimoLoginStr) return '-';
    const date = new Date(ultimoLoginStr);
    return date.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const confirmAction = (user: any, type: typeof actionType) => {
    setSelectedUser(user);
    setActionType(type);
    setModalOpen(true);
  };

  const handleActionConfirm = async () => {
    if (!selectedUser || !actionType) return;

    if (actionType === 'delete') {
      const res = await adminDeleteUser(selectedUser.id);
      if (res.error) {
        showAlert('Erro', res.error, 'danger');
      } else {
        fetchUsuarios();
      }
    } else {
      const res = await adminChangeUserStatus(selectedUser.id, actionType);
      if (res.error) showAlert('Erro', res.error, 'danger');
      else fetchUsuarios();
    }

    setModalOpen(false);
    setSelectedUser(null);
    setActionType(null);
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
          .from('usuarios')
          .select('*')
          .order(sortField || 'created_at', { ascending: sortField ? sortDirection === 'asc' : false })
          .range(pageIdx * batchSize, (pageIdx + 1) * batchSize - 1);

        if (busca) {
          query = query.or(`nome.ilike.%${busca}%,email.ilike.%${busca}%`);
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
        showAlert('Aviso', 'Nenhum usuário encontrado para exportar.');
        return;
      }

      const rows = allData.map(usr => ({
        nome: usr.nome || '-',
        conta: usr.conta || '-',
        email: usr.email || '-',
        nivel: usr.nivel || '-',
        logado: isOnline(usr.ultima_atividade) ? 'Sim' : 'Não',
        ultimo_login: formatLastLogin(usr.ultimo_login),
        status: usr.status ? String(usr.status).toUpperCase() : '-'
      }));

      await exportToExcel(
        'Usuários',
        'usuarios',
        [
          { header: 'Nome', key: 'nome', align: 'left' },
          { header: 'Conta', key: 'conta', align: 'left' },
          { header: 'E-mail', key: 'email', align: 'left' },
          { header: 'Perfil', key: 'nivel', align: 'center' },
          { header: 'Logado', key: 'logado', align: 'center' },
          { header: 'Último Login', key: 'ultimo_login', align: 'center' },
          { header: 'Status', key: 'status', align: 'center' }
        ],
        rows
      );
    } catch (err: any) {
      showAlert('Erro', 'Falha ao exportar usuários: ' + (err?.message || ''), 'danger');
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="animate-fade-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
        <h2 style={{ margin: 0 }}>Gerenciamento de Usuários</h2>
        <button
          className="btn btn-secondary"
          onClick={handleExport}
          disabled={exporting || loading}
          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
        >
          <Download size={18} /> {exporting ? 'Exportando...' : 'Exportar'}
        </button>
      </div>

      <div className="card" style={{ marginBottom: '2rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={18} style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
          <input
            type="text"
            placeholder="Buscar por nome ou e-mail..."
            value={busca}
            onChange={(e) => { setBusca(e.target.value); setPage(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(0);
                fetchUsuarios();
              }
            }}
            style={{ paddingLeft: '2.75rem', width: '100%' }}
          />
        </div>
        <button className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }} onClick={() => { setPage(0); fetchUsuarios(); }}>
          <Search size={18} /> Filtrar
        </button>
      </div>

      <div className="card">
        {loading ? (
          <div style={{ textAlign: 'center', padding: '2rem' }}>Buscando usuários...</div>
        ) : usuarios.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Nenhum usuário encontrado.</div>
        ) : (
          <>
            <style>{`
              .usuarios-report-table {
                width: 100%;
                border-collapse: collapse;
              }
              .usuarios-report-table th,
              .usuarios-report-table td {
                padding: 0.5rem 0.5rem !important;
                font-size: 0.78rem !important;
              }
            `}</style>
            <div className="table-wrapper" style={{ overflowX: 'auto' }}>
              <table className="table usuarios-report-table">
                <thead>
                  <tr>
                    <SortableTh label="Nome" field="nome" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="220px" />
                    <SortableTh label="Conta" field="conta" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="110px" />
                    <SortableTh label="E-mail" field="email" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="210px" />
                    <SortableTh label="Perfil" field="nivel" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="110px" />
                    <SortableTh label="Logado" field="ultima_atividade" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="80px" />
                    <SortableTh label="Último Login" field="ultimo_login" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="135px" />
                    <SortableTh label="Status" field="status" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="90px" />
                    <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {usuarios.map((usr) => (
                    <tr key={usr.id}>
                      <td style={{ maxWidth: '220px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={usr.nome}>
                        {usr.nome}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{usr.conta}</td>
                      <td style={{ maxWidth: '210px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={usr.email}>
                        {usr.email}
                      </td>
                      <td style={{ textTransform: 'capitalize', whiteSpace: 'nowrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {usr.nivel === 'admin' && <Shield size={14} color="var(--color-primary)" />}
                          {usr.nivel === 'operacional' && <UserCheck size={14} color="var(--color-text-muted)" />}
                          {usr.nivel === 'financeiro' && <BarChart size={14} color="var(--color-warning)" />}
                          {usr.nivel === 'vendedor' && <TrendingUp size={14} color="var(--color-success)" />}
                          {usr.nivel}
                        </span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <span style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            backgroundColor: isOnline(usr.ultima_atividade) ? 'var(--color-success)' : 'var(--color-text-muted)',
                            display: 'inline-block'
                          }} />
                          <span style={{ color: isOnline(usr.ultima_atividade) ? 'var(--color-success)' : 'var(--color-text-muted)' }}>
                            {isOnline(usr.ultima_atividade) ? 'Sim' : 'Não'}
                          </span>
                        </div>
                      </td>
                      <td style={{ color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                        {formatLastLogin(usr.ultimo_login)}
                      </td>
                      <td
                        style={{
                          whiteSpace: 'nowrap',
                          textTransform: 'capitalize',
                          color:
                            usr.status === 'ativo'
                              ? 'var(--color-success)'
                              : usr.status === 'inativo'
                                ? 'var(--color-warning)'
                                : usr.status === 'rejeitado'
                                  ? 'var(--color-danger)'
                                  : 'var(--color-warning)'
                        }}
                      >
                        {usr.status}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {usr.status === 'ativo' && (
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '0.4rem', marginRight: '0.4rem', background: 'transparent', color: 'var(--color-success)', border: 'none' }}
                            onClick={() => handleImpersonate(usr)}
                            disabled={impersonatingId === usr.id}
                            title="Acessar como este usuário"
                          >
                            <LogIn size={16} />
                          </button>
                        )}
                        <button
                          className="btn btn-secondary"
                          style={{ padding: '0.4rem', marginRight: '0.4rem', background: 'transparent', color: 'var(--color-primary)', border: 'none' }}
                          onClick={() => { setUserToEdit(usr); setEditModalOpen(true); }}
                          title="Editar Dados e E-mail"
                        >
                          <Edit2 size={16} />
                        </button>

                        {usr.status === 'pendente' && (
                          <>
                            <button
                              className="btn btn-success"
                              style={{ padding: '0.4rem', marginRight: '0.4rem' }}
                              onClick={() => confirmAction(usr, 'approve_op')}
                              title="Aprovar como Operacional"
                            >
                              <UserCheck size={16} />
                            </button>
                            <button
                              className="btn btn-primary"
                              style={{ padding: '0.4rem', marginRight: '0.4rem' }}
                              onClick={() => confirmAction(usr, 'approve_admin')}
                              title="Aprovar como Administrador"
                            >
                              <ShieldCheck size={16} />
                            </button>
                            <button
                              className="btn btn-danger"
                              style={{ padding: '0.4rem', marginRight: '0.4rem', background: 'transparent', color: 'var(--color-danger)', border: '1px solid var(--color-danger)' }}
                              onClick={() => confirmAction(usr, 'reject')}
                              title="Rejeitar Cadastro"
                            >
                              <XCircle size={16} />
                            </button>
                          </>
                        )}

                        {usr.status === 'ativo' && (
                          <>
                            <button
                              className="btn btn-danger"
                              style={{ padding: '0.4rem', marginRight: '0.4rem', color: 'var(--color-warning)', background: 'transparent', border: '1px solid var(--color-warning)' }}
                              onClick={() => confirmAction(usr, 'deactivate')}
                              title="Desativar Acesso"
                            >
                              <UserMinus size={16} />
                            </button>
                          </>
                        )}

                        {usr.status === 'inativo' && (
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '0.4rem', marginRight: '0.4rem' }}
                            onClick={() => confirmAction(usr, 'reactivate')}
                            title="Reativar Acesso"
                          >
                            <ShieldCheck size={16} />
                          </button>
                        )}

                        <button
                          className="btn btn-danger"
                          style={{ padding: '0.4rem', border: 'none', background: 'transparent', color: 'var(--color-danger)' }}
                          onClick={() => confirmAction(usr, 'delete')}
                          title="Excluir Permanentemente"
                        >
                          <Trash2 size={16} />
                        </button>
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
                itemLabel="usuários"
                onPageChange={setPage}
                showWhenSinglePage={true}
                padding="1.5rem 0 0 0"
                marginTop="1.5rem"
              />
            )}
          </>
        )}
      </div>

      <ConfirmModal
        isOpen={modalOpen}
        title={
          actionType === 'delete' ? 'Excluir Usuário Permanentemente' :
            actionType === 'reject' ? 'Rejeitar Cadastro' :
              actionType === 'deactivate' ? 'Desativar Usuário' :
                actionType === 'reactivate' ? 'Reativar Usuário' : 'Aprovar Acesso'
        }
        message={
          <span>
            {actionType === 'delete' && <>Tem certeza que deseja apagar o registro de <strong>{selectedUser?.nome}</strong> para sempre? Historicamente, sugerimos apenas "Desativar" para não quebrar a relação dele com as Vendas e Clientes registrados.</>}
            {actionType === 'reject' && <>Você está rejeitando o pedido de acesso de <strong>{selectedUser?.nome}</strong>. O status dele ficará bloqueado e não terá qualquer acesso no CentralPagamentos.</>}
            {actionType === 'deactivate' && <>Isso revogará temporariamente o acesso do usuário <strong>{selectedUser?.nome}</strong> da plataforma. Essa ação pode ser desfeita a qualquer momento.</>}
            {actionType === 'reactivate' && <>Restabelecer acesso para o perfil de <strong>{selectedUser?.nome}</strong> ({selectedUser?.nivel}).</>}
            {actionType === 'approve_op' && <>Aprovar o cadastro e garantir nível <strong>Operacional</strong> para <strong>{selectedUser?.nome}</strong>?</>}
            {actionType === 'approve_admin' && <>Aprovar o cadastro e garantir plenos poderes como <strong>Administrador</strong> para <strong>{selectedUser?.nome}</strong>?</>}
          </span>
        }
        confirmText={
          actionType === 'delete' ? 'Sim, Excluir' :
            actionType === 'reject' ? 'Rejeitar Cadastro' :
              actionType === 'deactivate' ? 'Desativar Acesso' :
                actionType === 'reactivate' ? 'Reativar' :
                  'Confirmar Aprovação'
        }
        onConfirm={handleActionConfirm}
        onCancel={() => setModalOpen(false)}
      />

      <EditUserModal
        isOpen={editModalOpen}
        user={userToEdit}
        onClose={() => setEditModalOpen(false)}
        onSuccess={fetchUsuarios}
      />


      {/* Custom Notification Modal */}
      <ConfirmModal
        isOpen={notification.isOpen}
        title={notification.title}
        message={notification.message}
        confirmType={notification.type}
        onConfirm={notification.onConfirm || (() => { })}
        onCancel={notification.onCancel}
        confirmText={notification.onCancel ? 'Confirmar' : 'Entendi'}
      />
    </div>
  );
}

