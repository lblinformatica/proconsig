'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';
import {
  Search,
  Upload,
  Download,
  Trash2,
  X,
  AlertCircle,
  FileSpreadsheet,
  History,
  CheckCircle2,
  Copy
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { validateCPF, formatCPF } from '@/lib/cpf';

const PAGE_SIZE = 50;

export default function InadimplentesPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);

  type InadimplenteSortField = 'cpf' | 'nome' | 'data_importacao' | 'nome_arquivo';
  const [sortField, setSortField] = useState<InadimplenteSortField | null>('nome');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: InadimplenteSortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'data_importacao' ? 'desc' : 'asc');
    }
    setPage(0);
  };

  const [showImportModal, setShowImportModal] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [importing, setImporting] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [showConfirmDelete, setShowConfirmDelete] = useState<{ nome_arquivo: string; data_importacao: string } | null>(null);
  const [recordToDelete, setRecordToDelete] = useState<{ id: string; cpf: string; nome: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [notification, setNotification] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'success' | 'danger' | 'primary';
  }>({ isOpen: false, title: '', message: '', type: 'primary' });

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

  const showAlert = (title: string, message: string, type: 'success' | 'danger' | 'primary' = 'primary') => {
    setNotification({ isOpen: true, title, message, type });
  };

  const fetchInadimplentes = useCallback(async () => {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .schema(DB_SCHEMA)
      .from('inadimplentes')
      .select('*', { count: 'exact' })
      .order(sortField || 'nome', { ascending: sortField ? sortDirection === 'asc' : true })
      .range(from, to);

    let searchParam = search;
    if (search.includes('.') || search.includes('-')) {
      const onlyNumbers = search.replace(/[^\d]/g, '');
      if (onlyNumbers.length >= 11) {
        searchParam = onlyNumbers;
      }
    }

    if (search) {
      query = query.or(`nome.ilike.%${searchParam}%,cpf.ilike.%${searchParam}%`);
    }

    const { data, count, error } = await query;
    if (error) console.error(error);
    if (data) setData(data);
    if (count !== null) setTotal(count);
    setLoading(false);
  }, [page, search, sortField, sortDirection]);

  const fetchHistory = useCallback(async () => {
    const { data, error } = await supabase.schema(DB_SCHEMA).from('inadimplentes').select('nome_arquivo, data_importacao').order('data_importacao', { ascending: false });
    if (error) {
      console.error(error);
      return;
    }
    // Unique by filename and date
    const unique = Array.from(new Set(data?.map(i => JSON.stringify({ nome_arquivo: i.nome_arquivo, data_importacao: i.data_importacao })) || []))
      .map(s => JSON.parse(s));
    setHistory(unique);
  }, []);

  useEffect(() => {
    fetchInadimplentes();
  }, [fetchInadimplentes]);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const rows: any[] = XLSX.utils.sheet_to_json(ws);

        const now = new Date().toISOString();
        // Função auxiliar para buscar valor em colunas com nomes variados
        const findVal = (row: any, keys: string[]) => {
          for (const key of keys) {
            const found = Object.keys(row).find(k => k.toLowerCase().trim() === key.toLowerCase().trim());
            if (found && row[found] !== undefined && row[found] !== null) return row[found];
          }
          return null;
        };

        const toInsert = rows.map(row => ({
          cpf: String(findVal(row, ['cpf', 'cpf cliente']) || '').replace(/[^\d]/g, ''),
          nome: String(findVal(row, ['nome', 'cliente', 'nome cliente']) || ''),
          nome_arquivo: file.name,
          data_importacao: now
        })).filter(r => r.cpf);

        if (toInsert.length === 0) {
          showAlert('Erro na Importação', 'Não foi possível encontrar registros válidos no arquivo. Verifique se a coluna CPF está presente.', 'danger');
          setImporting(false);
          return;
        }

        // 1. Remover duplicados internos do arquivo baseado em CPF
        const uniqueToInsert: typeof toInsert = [];
        const seenInFile = new Set<string>();
        for (const r of toInsert) {
          if (!seenInFile.has(r.cpf)) {
            seenInFile.add(r.cpf);
            uniqueToInsert.push(r);
          }
        }

        if (uniqueToInsert.length === 0) {
          showAlert('Atenção', 'Nenhum registro exclusivo encontrado no arquivo.', 'primary');
          setImporting(false);
          return;
        }

        // 2. Evitar duplicados contra o banco de dados baseado em CPF
        const cpfs = Array.from(new Set(uniqueToInsert.map(r => r.cpf)));
        const { data: existing } = await supabase.schema(DB_SCHEMA).from('inadimplentes')
          .select('cpf')
          .in('cpf', cpfs);

        const existingSet = new Set(existing?.map(e => e.cpf) || []);
        const finalToInsert = uniqueToInsert.filter(r => !existingSet.has(r.cpf));

        if (finalToInsert.length === 0) {
          showAlert('Atenção', 'Todos os registros do arquivo já existem na base de dados.', 'primary');
          setImporting(false);
          setShowImportModal(false);
          return;
        }

        const { error } = await supabase.schema(DB_SCHEMA).from('inadimplentes').insert(finalToInsert);

        if (error) throw error;

        showAlert('Sucesso', `${finalToInsert.length} novos registros importados com sucesso!`, 'success');
        if (finalToInsert.length < toInsert.length) {
          showAlert('Importação Parcial', `${toInsert.length - finalToInsert.length} registros foram ignorados por já existirem.`, 'primary');
        }
        fetchInadimplentes();
        setShowImportModal(false);
      } catch (err: any) {
        showAlert('Erro', 'Falha ao importar: ' + err.message, 'danger');
      } finally {
        setImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleDeleteImport = async () => {
    if (!showConfirmDelete) return;

    setIsDeleting(true);
    const { error } = await supabase.schema(DB_SCHEMA).from('inadimplentes').delete()
      .eq('nome_arquivo', showConfirmDelete.nome_arquivo)
      .eq('data_importacao', showConfirmDelete.data_importacao);

    if (error) {
      showAlert('Erro', 'Falha ao excluir importação: ' + error.message, 'danger');
    } else {
      showAlert('Sucesso', 'Importação excluída com sucesso!', 'success');
      fetchInadimplentes();
      fetchHistory();
      setShowConfirmDelete(null);
    }
    setIsDeleting(false);
  };

  const handleDeleteSingle = async () => {
    if (!recordToDelete) return;

    setIsDeleting(true);
    const { error } = await supabase.schema(DB_SCHEMA).from('inadimplentes').delete()
      .eq('id', recordToDelete.id);

    if (error) {
      showAlert('Erro', 'Falha ao excluir registro: ' + error.message, 'danger');
    } else {
      showAlert('Sucesso', 'Registro removido da lista!', 'success');
      fetchInadimplentes();
      setRecordToDelete(null);
    }
    setIsDeleting(false);
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const allRows: any[] = [];
      let batchPage = 0;
      const batchSize = 1000;
      let hasMore = true;

      while (hasMore) {
        let query = supabase
          .schema(DB_SCHEMA)
          .from('inadimplentes')
          .select('*')
          .order(sortField || 'nome', { ascending: sortField ? sortDirection === 'asc' : true });

        if (search) {
          let searchParam = search;
          if (search.includes('.') || search.includes('-')) {
            const onlyNumbers = search.replace(/[^\d]/g, '');
            if (onlyNumbers.length >= 11) {
              searchParam = onlyNumbers;
            }
          }
          query = query.or(`nome.ilike.%${searchParam}%,cpf.ilike.%${searchParam}%,cpf.ilike.%${search}%`);
        }

        const { data: batchData, error } = await query.range(batchPage * batchSize, (batchPage + 1) * batchSize - 1);
        if (error) throw error;

        if (batchData && batchData.length > 0) {
          allRows.push(...batchData);
          if (batchData.length < batchSize) hasMore = false;
          else batchPage++;
        } else {
          hasMore = false;
        }
      }

      if (allRows.length === 0) {
        showAlert('Aviso', 'Nenhum inadimplente encontrado para exportar.', 'primary');
        return;
      }

      const exportData = allRows.map(item => ({
        'CPF': formatCPF(item.cpf || ''),
        'Nome': item.nome || '',
        'Importado em': item.data_importacao ? new Date(item.data_importacao).toLocaleString('pt-BR') : '',
        'Arquivo': item.nome_arquivo || ''
      }));

      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const ws = workbook.addWorksheet('Inadimplentes');
      const headers = Object.keys(exportData[0]);
      ws.columns = headers.map(h => ({ header: h, key: h, width: Math.max(h.length + 4, 12) }));

      const thinBorder = {
        top: { style: 'thin' as const, color: { argb: 'FF334155' } },
        left: { style: 'thin' as const, color: { argb: 'FF334155' } },
        bottom: { style: 'thin' as const, color: { argb: 'FF334155' } },
        right: { style: 'thin' as const, color: { argb: 'FF334155' } }
      };

      const headerRow = ws.getRow(1);
      headerRow.font = { bold: true };
      headerRow.height = 20;
      for (let col = 1; col <= headers.length; col++) {
        const cell = headerRow.getCell(col);
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = thinBorder;
      }

      const centerCols = new Set([1, 3]); // CPF, Importado em

      exportData.forEach(rowData => {
        const added = ws.addRow(rowData);
        for (let col = 1; col <= headers.length; col++) {
          const cell = added.getCell(col);
          cell.border = thinBorder;
          cell.alignment = {
            vertical: 'middle',
            horizontal: centerCols.has(col) ? 'center' : 'left'
          };
        }
      });

      headers.forEach((h, idx) => {
        let maxLen = h.length;
        exportData.forEach(row => {
          const rawVal = (row as Record<string, any>)[h];
          const strVal = rawVal !== null && rawVal !== undefined ? String(rawVal) : '';
          if (strVal.length > maxLen) maxLen = strVal.length;
        });
        ws.getColumn(idx + 1).width = Math.min(Math.max(maxLen + 4, 12), 55);
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `inadimplentes_${new Date().toISOString().split('T')[0]}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err: any) {
      showAlert('Erro', 'Falha ao exportar inadimplentes: ' + (err.message || err), 'danger');
    } finally {
      setExporting(false);
    }
  };

  const fs = { fontSize: '0.85rem' };
  const ls = { fontWeight: 700, fontSize: '0.9rem', marginBottom: '0.5rem', color: 'var(--color-primary)', display: 'block' };

  return (
    <>
      <div className="animate-fade-in" style={{ width: '100%', maxWidth: '1400px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>Inadimplentes</h2>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.5rem' }}>Gerenciamento de restritivos internos.</p>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button onClick={handleExport} disabled={exporting || loading} className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Download size={18} /> {exporting ? 'Exportando...' : 'Exportar'}
            </button>
            <button onClick={() => { setShowHistoryModal(true); fetchHistory(); }} className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <History size={18} /> Histórico
            </button>
            <button onClick={() => setShowImportModal(true)} className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Upload size={18} /> Importar Excel
            </button>
          </div>
        </div>

        <div className="card" style={{ marginBottom: '1.5rem', padding: '1rem' }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search size={18} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
              <input
                type="text"
                placeholder="Buscar por nome ou CPF..."
                value={search}
                onChange={handleSearchChange}
                className="input"
                style={{ width: '100%', paddingLeft: '2.5rem' }}
              />
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <style>{`
          .inadimplentes-report-table {
            width: 100%;
            border-collapse: collapse;
          }
          .inadimplentes-report-table th,
          .inadimplentes-report-table td {
            padding: 0.5rem 0.5rem !important;
            font-size: 0.78rem !important;
          }
        `}</style>
          <div className="table-wrapper" style={{ overflowX: 'auto' }}>
            <table className="table inadimplentes-report-table">
              <thead>
                <tr>
                  <SortableTh label="CPF" field="cpf" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="140px" />
                  <SortableTh label="Nome" field="nome" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="280px" />
                  <SortableTh label="Importado em" field="data_importacao" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="150px" />
                  <SortableTh label="Arquivo" field="nome_arquivo" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="240px" />
                  <th style={{ textAlign: 'center', width: '65px', whiteSpace: 'nowrap' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} style={{ padding: '3rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>Carregando...</td></tr>
                ) : data.length === 0 ? (
                  <tr><td colSpan={5} style={{ padding: '4rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>Nenhum inadimplente encontrado.</td></tr>
                ) : (
                  data.map((item) => (
                    <tr key={item.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          {formatCPF(item.cpf)}
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(item.cpf);
                              showAlert('Copiado', 'CPF copiado para a área de transferência!', 'success');
                            }}
                            style={{ background: 'transparent', border: 'none', padding: '0.15rem', cursor: 'pointer', color: 'var(--color-text-muted)', display: 'flex' }}
                            title="Copiar CPF"
                          >
                            <Copy size={12} />
                          </button>
                        </div>
                      </td>
                      <td style={{ maxWidth: '280px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.nome}>
                        {item.nome}
                      </td>
                      <td style={{ color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>{new Date(item.data_importacao).toLocaleString('pt-BR')}</td>
                      <td style={{ color: 'var(--color-text-muted)', maxWidth: '240px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.nome_arquivo}>
                        {item.nome_arquivo}
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <button
                          onClick={() => setRecordToDelete(item)}
                          className="btn btn-secondary"
                          style={{ padding: '0.3rem', color: 'var(--color-danger)', border: 'none', background: 'transparent' }}
                          title="Excluir da lista"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            totalPages={Math.ceil(total / PAGE_SIZE)}
            totalItems={total}
            itemLabel="registros"
            onPageChange={setPage}
            showWhenSinglePage={true}
            padding="1rem 1.25rem"
          />
        </div>

      </div>

      {/* Import Modal */}
      {showImportModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
          backgroundColor: 'rgba(0, 0, 0, 0.6)', backdropFilter: 'blur(10px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 9999, padding: '1.5rem'
        }}>
          <div className="card" style={{ width: '100%', maxWidth: '500px', padding: '0', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
            <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <FileSpreadsheet className="text-primary" /> Importar Inadimplentes
              </h3>
              <button onClick={() => setShowImportModal(false)} style={{ background: 'transparent', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div style={{ padding: '2rem' }}>
              <div
                style={{ background: 'var(--color-bg-body)', padding: '2.5rem 1.5rem', borderRadius: 'var(--radius)', border: '2px dashed var(--color-border)', textAlign: 'center', cursor: 'pointer' }}
                onClick={() => !importing && fileInputRef.current?.click()}
              >
                <Upload size={40} style={{ color: 'var(--color-primary)', marginBottom: '1rem', opacity: 0.8 }} />
                <p style={{ fontWeight: 600, marginBottom: '0.5rem' }}>{importing ? 'Processando...' : 'Clique para selecionar o arquivo Excel'}</p>
                <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>Colunas necessárias: <strong>cpf</strong> e <strong>nome</strong></p>
                <input type="file" ref={fileInputRef} onChange={handleImport} accept=".xlsx, .xls" style={{ display: 'none' }} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
          backgroundColor: 'rgba(0, 0, 0, 0.6)', backdropFilter: 'blur(10px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 9999, padding: '1.5rem'
        }}>
          <div className="card" style={{ width: '100%', maxWidth: '700px', padding: '0', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <History className="text-primary" /> Histórico de Importações
              </h3>
              <button onClick={() => setShowHistoryModal(false)} style={{ background: 'transparent', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div style={{ padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {history.length === 0 ? (
                <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '2rem' }}>Nenhuma importação realizada.</p>
              ) : (
                history.map((h, i) => (
                  <div key={i} style={{ padding: '1rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--color-bg-body)' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{h.nome_arquivo}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{new Date(h.data_importacao).toLocaleString('pt-BR')}</div>
                    </div>
                    <button onClick={() => setShowConfirmDelete(h)} className="btn btn-secondary" style={{ color: 'var(--color-danger)', border: 'none' }} title="Excluir esta importação">
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      <ConfirmModal
        isOpen={!!showConfirmDelete}
        title="Excluir Importação?"
        message={showConfirmDelete ? `Tem certeza que deseja excluir toda a importação do arquivo "${showConfirmDelete.nome_arquivo}"?` : ''}
        confirmType="danger"
        confirmText={isDeleting ? "Excluindo..." : "Sim, Excluir"}
        onConfirm={handleDeleteImport}
        onCancel={() => !isDeleting && setShowConfirmDelete(null)}
      />

      {/* Confirmation Modal - Single Delete */}
      <ConfirmModal
        isOpen={!!recordToDelete}
        title="Remover Inadimplente?"
        message={recordToDelete ? `Deseja remover o CPF ${formatCPF(recordToDelete.cpf)} (${recordToDelete.nome}) da lista de inadimplentes? Isso permitirá novas vendas para este cliente.` : ''}
        confirmType="danger"
        confirmText={isDeleting ? "Removendo..." : "Sim, Remover"}
        onConfirm={handleDeleteSingle}
        onCancel={() => !isDeleting && setRecordToDelete(null)}
      />

      <ConfirmModal
        isOpen={notification.isOpen}
        title={notification.title}
        message={notification.message}
        confirmType={notification.type}
        confirmText="Entendi"
        onConfirm={() => setNotification(n => ({ ...n, isOpen: false }))}
      />
    </>
  );
}
