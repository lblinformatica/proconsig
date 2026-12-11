'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import { formatGrupoLabel } from '@/lib/formatters';
import {
  Search,
  Filter,
  Upload,
  Download,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  X,
  CheckCircle2,
  AlertCircle,
  Database,
  Calendar,
  FileText,
  Clock,
  Trash2,
  CheckSquare,
  Square,
  FileDown,
  Copy,
  Check,
  Eye,
  UserCheck,
  UserMinus
} from 'lucide-react';

import * as XLSX from 'xlsx';
import { validateCPF, formatCPF } from '@/lib/cpf';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';


const PAGE_SIZE = 50;

interface ImportResult {
  total: number;
  imported: number;
  ignored: number;
  invalidCpf: number;
  duplicates: number;
}

// Função auxiliar para tratar datas em diversos formatos
function parseExcelDate(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().split('T')[0];

  // Suporte a número serial de data do Excel
  const num = Number(val);
  if (!isNaN(num) && num > 20000 && num < 60000) {
    const date = new Date((num - 25568) * 86400 * 1000);
    if (!isNaN(date.getTime())) {
      return date.toISOString().split('T')[0];
    }
  }

  const str = String(val).trim();

  // Tenta formato DD/MM/YYYY ou DD-MM-YYYY ou DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const [_, day, month, year] = dmyMatch;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  // Tenta formato YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.split(' ')[0];
  }

  return null;
}


export default function OperacoesPage() {
  const [operacoes, setOperacoes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [vendedoresMap, setVendedoresMap] = useState<Record<string, string>>({});
  const [vendedoresList, setVendedoresList] = useState<any[]>([]);

  useEffect(() => {
    const fetchVendedores = async () => {
      const { data } = await supabase
        .schema(DB_SCHEMA)
        .from('vendedores')
        .select('id, codigo, nome')
        .order('codigo', { ascending: true });
      if (data) {
        const sortedData = [...data].sort((a: any, b: any) =>
          String(a.codigo || '').localeCompare(String(b.codigo || ''), 'pt-BR', { numeric: true, sensitivity: 'base' })
        );
        setVendedoresList(sortedData);
        const map: Record<string, string> = {};
        data.forEach((v: any) => {
          const formatted = `${v.codigo} - ${v.nome}`;
          map[v.nome.trim().toUpperCase()] = formatted;
          map[formatted.trim().toUpperCase()] = formatted;
          map[v.codigo.trim().toUpperCase()] = formatted;
        });
        setVendedoresMap(map);
      }
    };
    fetchVendedores();
  }, []);

  const getVendedorDisplay = (vendedorStr: string) => {
    if (!vendedorStr) return '-';
    const clean = vendedorStr.trim().toUpperCase();
    if (clean.includes('-')) {
      const code = clean.split('-')[0].trim();
      if (vendedoresMap[code]) return vendedoresMap[code];
    }
    return vendedoresMap[clean] || vendedorStr;
  };
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState({
    data_inicio: '',
    data_fim: '',
    validez: 'todos', // 'todos', 'validos', 'invalidos'
    cliente_status: 'todos', // 'todos', 'cadastrados', 'nao_cadastrados'
    nome_arquivo: '',
    vendedor: 'todos'
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modal Notification State
  const [notification, setNotification] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'success' | 'danger' | 'primary';
    onConfirm?: () => void;
    onCancel?: () => void;
    confirmText?: string;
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


  // Import states
  const [showImportModal, setShowImportModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  type OperacaoSortField = 'operacao' | 'vencimento' | 'cpf' | 'cliente_cadastrado' | 'vendedor' | 'cpf_valido' | 'grupo' | 'valor' | 'data_importacao';
  const [sortField, setSortField] = useState<OperacaoSortField | null>('data_importacao');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleSort = (field: OperacaoSortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'data_importacao' ? 'desc' : 'asc');
    }
    setPage(0);
  };


  const fetchOperacoes = useCallback(async () => {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from('operacoes')
      .select('*', { count: 'exact' })
      .order(sortField || 'data_importacao', { ascending: sortField ? sortDirection === 'asc' : false })
      .range(from, to);

    if (filters.cliente_status === 'cadastrados') {
      query = query.eq('cliente_cadastrado', true);
    } else if (filters.cliente_status === 'nao_cadastrados') {
      query = query.eq('cliente_cadastrado', false);
    }

    if (filters.data_inicio) {
      // Usar a string pura do input date (YYYY-MM-DD) para evitar conversões de timezone do JS
      query = query.filter('vencimento', 'gte', filters.data_inicio);
    }

    if (filters.data_fim) {
      query = query.filter('vencimento', 'lte', filters.data_fim);
    }




    if (filters.validez === 'validos') {
      query = query.eq('cpf_valido', true);
    } else if (filters.validez === 'invalidos') {
      query = query.eq('cpf_valido', false);
    }

    if (search) {
      query = query.ilike('cpf', `%${search}%`);
    }

    if (filters.vendedor !== 'todos') {
      const sellerObj = vendedoresList.find(v => v.id === filters.vendedor);
      if (sellerObj) {
        const name = sellerObj.nome.trim().toUpperCase();
        const code = sellerObj.codigo.trim().toUpperCase();
        const formatted = `${code} - ${name}`;
        query = query.or(`vendedor.eq."${name}",vendedor.eq."${formatted}",vendedor.eq."${code}",vendedor.ilike."${code} - %"`);
      }
    }


    const { data, count, error } = await query;
    if (error) console.error('Erro ao buscar operações:', error);
    if (data) setOperacoes(data);
    if (count !== null) setTotal(count);
    setLoading(false);
  }, [page, search, filters, vendedoresList, sortField, sortDirection]);

  const fetchHistory = useCallback(async () => {
    const { data, error } = await supabase
      .rpc('get_import_history');

    if (error) {
      console.error('Erro ao buscar histórico:', error);
      return;
    }

    setHistory(data || []);
  }, []);


  useEffect(() => {
    fetchOperacoes();
    if (showHistoryModal) fetchHistory();
  }, [fetchOperacoes, showHistoryModal, fetchHistory]);

  const handleDeleteImport = async () => {
    if (!showConfirmDelete) return;
    const { nome_arquivo, data_importacao } = showConfirmDelete;

    setDeleting(`${nome_arquivo}-${data_importacao}`);
    const { error } = await supabase
      .from('operacoes')
      .delete()
      .eq('nome_arquivo', nome_arquivo)
      .eq('data_importacao', data_importacao);

    if (error) {
      showAlert('Erro', 'Erro ao excluir importação: ' + error.message, 'danger');
    } else {
      fetchOperacoes();
      fetchHistory();
      showAlert('Sucesso', 'Importação excluída com sucesso!', 'success');
    }
    setDeleting(null);
    setShowConfirmDelete(null);
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) return;

    showConfirm(
      'Excluir Selecionados',
      `Tem certeza que deseja excluir os ${selectedIds.size} registros selecionados? Esta ação não pode ser desfeita.`,
      async () => {
        setLoading(true);
        const { error } = await supabase
          .from('operacoes')
          .delete()
          .in('id', Array.from(selectedIds));

        if (error) {
          showAlert('Erro', 'Erro ao excluir registros: ' + error.message, 'danger');
        } else {
          setSelectedIds(new Set());
          fetchOperacoes();
          showAlert('Sucesso', 'Registros excluídos com sucesso!', 'success');
        }
        setLoading(false);
      },
      'danger'
    );
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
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
    setPage(0);
  };

  const handleDeleteAllFiltered = async () => {
    showConfirm(
      'Excluir Tudo',
      `ATENÇÃO: Você está prestes a excluir TODOS os ${total} registros que correspondem aos filtros atuais. Deseja continuar?`,
      async () => {
        setLoading(true);
        let query = supabase.from('operacoes').delete();

        if (search) {
          query = query.ilike('cpf', `%${search}%`);
        }

        if (filters.vendedor !== 'todos') {
          const sellerObj = vendedoresList.find(v => v.id === filters.vendedor);
          if (sellerObj) {
            const name = sellerObj.nome.trim().toUpperCase();
            const code = sellerObj.codigo.trim().toUpperCase();
            const formatted = `${code} - ${name}`;
            query = query.or(`vendedor.eq."${name}",vendedor.eq."${formatted}",vendedor.eq."${code}",vendedor.ilike."${code} - %"`);
          }
        }

        if (filters.cliente_status === 'cadastrados') {
          query = query.eq('cliente_cadastrado', true);
        } else if (filters.cliente_status === 'nao_cadastrados') {
          query = query.eq('cliente_cadastrado', false);
        }

        if (filters.data_inicio) query = query.filter('vencimento', 'gte', filters.data_inicio);
        if (filters.data_fim) query = query.filter('vencimento', 'lte', filters.data_fim);
        if (filters.validez === 'validos') query = query.eq('cpf_valido', true);
        if (filters.validez === 'invalidos') query = query.eq('cpf_valido', false);

        const { error } = await query;

        if (error) {
          showAlert('Erro', 'Erro ao excluir todos os registros: ' + error.message, 'danger');
        } else {
          fetchOperacoes();
          showAlert('Sucesso', 'Todos os registros filtrados foram excluídos.', 'success');
        }
        setLoading(false);
      },
      'danger'
    );
  };


  const handleExport = async () => {
    setLoading(true);
    let allData: any[] = [];
    let page = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
      let query = supabase
        .from('operacoes')
        .select('*')
        .order(sortField || 'data_importacao', { ascending: sortField ? sortDirection === 'asc' : false })
        .range(page * pageSize, (page + 1) * pageSize - 1);

      if (search) {
        query = query.ilike('cpf', `%${search}%`);
      }

      if (filters.vendedor !== 'todos') {
        const sellerObj = vendedoresList.find(v => v.id === filters.vendedor);
        if (sellerObj) {
          const name = sellerObj.nome.trim().toUpperCase();
          const code = sellerObj.codigo.trim().toUpperCase();
          const formatted = `${code} - ${name}`;
          query = query.or(`vendedor.eq."${name}",vendedor.eq."${formatted}",vendedor.eq."${code}",vendedor.ilike."${code} - %"`);
        }
      }

      if (filters.cliente_status === 'cadastrados') {
        query = query.eq('cliente_cadastrado', true);
      } else if (filters.cliente_status === 'nao_cadastrados') {
        query = query.eq('cliente_cadastrado', false);
      }

      if (filters.data_inicio) query = query.filter('vencimento', 'gte', filters.data_inicio);
      if (filters.data_fim) query = query.filter('vencimento', 'lte', filters.data_fim);

      if (filters.validez === 'validos') query = query.eq('cpf_valido', true);
      if (filters.validez === 'invalidos') query = query.eq('cpf_valido', false);

      const { data, error } = await query;

      if (error) {
        showAlert('Erro', 'Erro ao exportar dados: ' + error.message, 'danger');
        hasMore = false;
        break;
      }

      if (data && data.length > 0) {
        allData = [...allData, ...data];
        if (data.length < pageSize) {
          hasMore = false;
        } else {
          page++;
        }
      } else {
        hasMore = false;
      }
    }

    if (allData.length > 0) {
      const parseNum = (val: any) => {
        if (val === undefined || val === null || val === '') return 0;
        if (typeof val === 'number') return isNaN(val) ? 0 : val;
        const s = String(val).trim();
        if (!s) return 0;
        if (s.includes(',')) {
          const n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
          return isNaN(n) ? 0 : n;
        }
        const n = parseFloat(s);
        return isNaN(n) ? 0 : n;
      };

      const formatVencimento = (val: any) => {
        if (!val) return 'Sem Data';
        const d = new Date(String(val).includes('T') ? val : `${val}T12:00:00`);
        return isNaN(d.getTime()) ? 'Sem Data' : d.toLocaleDateString('pt-BR');
      };

      const exportData = allData.map(op => ({
        'Nome': op.nome_cliente || '',
        'CPF': op.cpf || '',
        'Contrato': parseNum(op.contrato),
        'Operação': op.operacao ?? '',
        'Vencimento': formatVencimento(op.vencimento),
        'Valor': parseNum(op.valor),
        'Parcela': parseNum(op.parcela_valor),
        'Saldo': parseNum(op.saldo),
        'Troco': parseNum(op.troco),
        'Coef': op.coef ?? '',
        'Grupo': formatGrupoLabel(op.grupo),
        'Vendedor': getVendedorDisplay(op.vendedor),
        'Conta Cobrança': op.contacobranca ?? '',
        'Fundo': op.fundo || '',
        'Convênio': op.convenio || '',
        'Status Cliente': op.cliente_cadastrado ? 'Cadastrado' : 'Não Cadastrado',
        'CPF Válido': op.cpf_valido ? 'Sim' : 'Não',
        'Data Importação': op.data_importacao ? new Date(op.data_importacao).toLocaleString('pt-BR') : ''
      }));

      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const ws = workbook.addWorksheet('Operações');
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

      const moneyCols = new Set([3, 6, 7, 8, 9]); // Contrato, Valor, Parcela, Saldo, Troco
      const centerCols = new Set([2, 3, 4, 5, 6, 7, 8, 9]); // CPF, Contrato, Operação, Vencimento, Valor, Parcela, Saldo, Troco

      exportData.forEach(rowData => {
        const added = ws.addRow(rowData);
        for (let col = 1; col <= headers.length; col++) {
          const cell = added.getCell(col);
          cell.border = thinBorder;
          if (moneyCols.has(col)) {
            cell.numFmt = '#,##0.00';
          }
          if (centerCols.has(col)) {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
          } else {
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
          }
        }
      });

      // Auto-fit colunas baseado no cabeçalho e no maior conteúdo
      headers.forEach((h, idx) => {
        let maxLen = h.length;
        exportData.forEach(row => {
          const rawVal = (row as Record<string, any>)[h];
          let strVal = '';
          if (rawVal !== null && rawVal !== undefined) {
            if (moneyCols.has(idx + 1) && typeof rawVal === 'number') {
              strVal = rawVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            } else {
              strVal = String(rawVal);
            }
          }
          if (strVal.length > maxLen) maxLen = strVal.length;
        });
        ws.getColumn(idx + 1).width = Math.min(Math.max(maxLen + 4, 12), 55);
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `operacoes_${new Date().toISOString().split('T')[0]}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else if (allData.length === 0) {
      showAlert('Aviso', 'Nenhum dado encontrado para os filtros selecionados.', 'primary');
    }
    setLoading(false);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === operacoes.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(operacoes.map(op => op.id)));
    }
  };

  const toggleSelectRow = (id: string) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedIds(newSelected);
  };




  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setImportResult(null);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws) as any[];

        const results: ImportResult = {
          total: data.length,
          imported: 0,
          ignored: 0,
          invalidCpf: 0,
          duplicates: 0
        };

        // Função auxiliar para buscar valor em colunas com nomes variados
        const findVal = (row: any, keys: string[]) => {
          for (const key of keys) {
            const found = Object.keys(row).find(k => k.toLowerCase().trim() === key.toLowerCase().trim());
            if (found && row[found] !== undefined && row[found] !== null) return row[found];
          }
          return null;
        };

        const toStaging: any[] = [];
        const fileName = file.name;
        const sessionId = crypto.randomUUID();
        const importTimestamp = new Date().toISOString();
        const ignoredSellers = new Set<string>();

        for (const row of data) {
          // Mapeamento Robusto
          const operacaoId = findVal(row, ['Operação', 'Operacao', 'op', 'cod op']) || 0;
          const vencimentoRaw = findVal(row, ['Vencimento', 'venc', 'data vencimento']);
          const cpfRaw = String(findVal(row, ['CPF', 'cpf cliente']) || '');
          const cpf = cpfRaw ? formatCPF(cpfRaw) : null;

          // Agora só ignora se realmente não tiver o CPF, que é a chave principal
          if (!cpf) {
            results.ignored++;
            continue;
          }

          // Validar se o vendedor existe (pelo código numérico antes do hífen)
          const vendedorRaw = String(findVal(row, ['Vendedor', 'Consultor']) || '').trim();
          const code = vendedorRaw.split('-')[0].trim();
          const sellerExists = code ? vendedoresList.some(v => v.codigo === code) : false;

          if (!sellerExists) {
            results.ignored++;
            ignoredSellers.add(vendedorRaw || 'Vazio/Não Informado');
            continue;
          }

          // Captura Grupo com detecção profunda
          const grupoRaw = findVal(row, ['Grupo', 'Grp', 'Grup', 'Cod Grupo']) || '';
          const grupoMatch = String(grupoRaw).match(/\d+/);
          const grupoNum = grupoMatch ? parseInt(grupoMatch[0]) : 0;

          // Regra da Parcela Zero: Se vazio ou inválido, vira 0
          const numParcelaRaw = findVal(row, ['Nº Parcela', 'n° parcela', 'Num Parcela', 'n parcela', 'Parcela']);
          const numParcela = (numParcelaRaw !== null && numParcelaRaw !== '') ? parseInt(String(numParcelaRaw)) : 0;

          const valor = findVal(row, ['Valor', 'Valor Bruto', 'Vlr']);
          const valorNum = typeof valor === 'number' ? valor : parseFloat(String(valor || 0).replace(',', '.'));

          const isValidCpf = validateCPF(cpf);

          toStaging.push({
            operacao: parseInt(String(operacaoId)),
            vencimento: parseExcelDate(vencimentoRaw),
            cpf,
            valor: isNaN(valorNum) ? 0 : valorNum,
            vendedor: vendedorRaw,
            contacobranca: String(findVal(row, ['Conta de Cob.', 'Conta Cobranca', 'Conta Cob']) || ''),
            fundo: String(findVal(row, ['Fundo', 'Fundo Investimento']) || ''),
            convenio: String(findVal(row, ['Convênio', 'Convenio']) || ''),
            grupo: isNaN(grupoNum) ? 0 : grupoNum,
            nome_arquivo: fileName,
            import_session_id: sessionId,
            data_importacao: importTimestamp,
            cpf_valido: isValidCpf,
            // Novos campos com fallbacks
            num_parcela: isNaN(numParcela) ? 0 : numParcela,
            nome_cliente: String(findVal(row, ['Nome', 'Nome Cliente', 'Cliente']) || ''),
            contrato: String(findVal(row, ['Contrato', 'Nº Contrato']) || ''),
            coef: parseFloat(String(findVal(row, ['Coef', 'Coeficiente']) || 0).replace(',', '.')),
            parcela_valor: parseFloat(String(findVal(row, ['Parcela', 'Vlr Parcela']) || 0).replace(',', '.')),
            troco: parseFloat(String(findVal(row, ['Troco', 'Vlr Troco']) || 0).replace(',', '.')),
            saldo: parseFloat(String(findVal(row, ['Saldo', 'Vlr Saldo']) || 0).replace(',', '.')),
          });
        }


        // 2. Upload to Staging in chunks of 500
        const chunkSize = 500;
        for (let i = 0; i < toStaging.length; i += chunkSize) {
          const chunk = toStaging.slice(i, i + chunkSize);
          const { error: stagingError } = await supabase
            .from('operacoes_staging')
            .insert(chunk);

          if (stagingError) {
            console.error('Erro ao enviar bloco para staging:', stagingError);
            throw stagingError;
          }
        }

        // 3. Trigger Server-Side Processing (The Magic Part)
        const { data: procData, error: procError } = await supabase
          .rpc('processar_importacao_operacoes', { p_session_id: sessionId });

        if (procError) throw procError;

        // 4. Update results with server data
        if (procData) {
          results.imported = procData.imported;
          results.duplicates = procData.duplicates;
          results.ignored += procData.ignored;
        }

        let alertMessage = `Registros Importados: ${results.imported}\nRegistros Ignorados: ${results.ignored}\nRegistros Duplicados: ${results.duplicates}`;
        if (ignoredSellers.size > 0) {
          alertMessage += `\n\nOs registros dos seguintes vendedores não cadastrados foram ignorados:\n- ${Array.from(ignoredSellers).join('\n- ')}`;
        }

        setShowImportModal(false);
        showAlert('Importação Concluída', alertMessage, 'success');
        fetchOperacoes();
      } catch (err: any) {
        console.error('Erro ao processar arquivo:', err);
        showAlert('Erro', 'Erro ao processar o arquivo: ' + err.message, 'danger');
      } finally {
        setImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsBinaryString(file);
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <>

      <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', width: '100%', minWidth: 0, maxWidth: '100%' }}>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>



          <div>
            <h2 style={{ margin: 0 }}>Operações</h2>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.5rem' }}>Gerenciamento e importação de operações bancárias.</p>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button
              onClick={handleExport}
              className="btn btn-secondary"
              title="Exportar para Excel"
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <FileDown size={18} /> Exportar
            </button>
            <button
              onClick={() => setShowHistoryModal(true)}
              className="btn btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <Clock size={18} /> Histórico
            </button>
            <button
              onClick={() => setShowImportModal(true)}
              className="btn btn-primary"
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <Upload size={18} /> Importar Operações
            </button>
          </div>


        </div>

        {/* Filters */}
        <div className="card" style={{ marginBottom: '2rem' }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ flex: '1.2', minWidth: '180px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>CPF</label>
              <div style={{ position: 'relative' }}>
                <Search size={18} style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
                <input
                  type="text"
                  placeholder="Buscar por CPF..."
                  value={search}
                  onChange={handleSearchChange}
                  style={{ paddingLeft: '2.75rem', width: '100%' }}
                />
              </div>
            </div>
            <div style={{ flex: '1.2', minWidth: '180px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Vendedor</label>
              <select
                value={filters.vendedor}
                onChange={e => setFilters(f => ({ ...f, vendedor: e.target.value }))}
                style={{ width: '100%', padding: '0.5rem' }}
              >
                <option value="todos">Todos</option>
                {vendedoresList.map(v => (
                  <option key={v.id} value={v.id}>{v.codigo} - {v.nome}</option>
                ))}
              </select>
            </div>
            <div style={{ flex: '1', minWidth: '150px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Status Cliente</label>
              <select
                value={filters.cliente_status}
                onChange={e => setFilters(f => ({ ...f, cliente_status: e.target.value }))}
                style={{ width: '100%', padding: '0.5rem' }}
              >
                <option value="todos">Todos</option>
                <option value="cadastrados">Cadastrados</option>
                <option value="nao_cadastrados">Não Cadastrados</option>
              </select>
            </div>
            <div style={{ width: '140px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Data Início</label>
              <input
                type="date"
                value={filters.data_inicio}
                onChange={e => setFilters(f => ({ ...f, data_inicio: e.target.value }))}
                style={{ width: '100%', padding: '0.5rem' }}
              />
            </div>
            <div style={{ width: '140px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Data Fim</label>
              <input
                type="date"
                value={filters.data_fim}
                onChange={e => setFilters(f => ({ ...f, data_fim: e.target.value }))}
                style={{ width: '100%', padding: '0.5rem' }}
              />
            </div>
            <div style={{ width: '130px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Validez CPF</label>
              <select
                value={filters.validez}
                onChange={e => setFilters(f => ({ ...f, validez: e.target.value }))}
                style={{ width: '100%', padding: '0.5rem' }}
              >
                <option value="todos">Todos</option>
                <option value="validos">Válidos</option>
                <option value="invalidos">Inválidos</option>
              </select>
            </div>
            <button
              className="btn btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', height: '42px', padding: '0 1.5rem' }}
              onClick={() => fetchOperacoes()}
            >
              <Filter size={18} /> Filtrar
            </button>
          </div>
        </div>


        {/* Bulk Actions Bar */}
        {selectedIds.size > 0 && (
          <div className="card animate-fade-in" style={{
            marginBottom: '1.5rem',
            padding: '0.75rem 1.25rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--color-primary-light)',
            border: '1px solid var(--color-primary)',
            width: '100%',
            boxSizing: 'border-box'
          }}>
            <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
              {selectedIds.size} {selectedIds.size === 1 ? 'registro selecionado' : 'registros selecionados'}
            </span>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <button onClick={() => setSelectedIds(new Set())} className="btn btn-secondary" style={{ padding: '0.5rem 1rem' }}>Cancelar</button>
              <button onClick={handleDeleteSelected} className="btn btn-danger" style={{ padding: '0.5rem 1rem' }}>Excluir Selecionados</button>
            </div>
          </div>
        )}

        {selectedIds.size === 0 && (search || filters.nome_arquivo || filters.data_inicio || filters.data_fim || filters.validez !== 'todos') && total > 0 && (
          <div style={{ marginBottom: '1.5rem', textAlign: 'right' }}>
            <button
              onClick={handleDeleteAllFiltered}
              className="btn btn-danger"
              style={{ fontSize: '0.8rem', padding: '0.5rem 1rem', background: 'transparent', color: 'var(--color-danger)', border: '1px solid var(--color-danger)' }}
            >
              <Trash2 size={14} /> Excluir todos os {total} resultados da busca
            </button>
          </div>
        )}


        {/* Table */}
        <div className="card">
          {loading ? (
            <div style={{ textAlign: 'center', padding: '4rem' }}>Carregando operações...</div>
          ) : operacoes.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Nenhuma operação encontrada.</div>
          ) : (
            <>
              <style>{`
                .operacoes-report-table {
                  width: 100%;
                  border-collapse: collapse;
                }
                .operacoes-report-table th,
                .operacoes-report-table td {
                  padding: 0.5rem 0.5rem !important;
                  font-size: 0.78rem !important;
                }
              `}</style>
              <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="table operacoes-report-table">
                  <thead>
                    <tr>
                      <th style={{ width: '32px', paddingRight: '0', textAlign: 'center' }}>
                        <button
                          onClick={toggleSelectAll}
                          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', display: 'inline-flex', alignItems: 'center' }}
                        >
                          {selectedIds.size === operacoes.length && operacoes.length > 0 ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </th>
                      <SortableTh label="Contrato" field="operacao" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="80px" />
                      <SortableTh label="Vencimento" field="vencimento" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="95px" />
                      <SortableTh label="CPF" field="cpf" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="125px" />
                      <SortableTh label="Cliente" field="cliente_cadastrado" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="70px" />
                      <SortableTh label="Vendedor" field="vendedor" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="150px" />
                      <SortableTh label="Status CPF" field="cpf_valido" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="90px" />
                      <SortableTh label="Grupo" field="grupo" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="100px" />
                      <SortableTh label="Valor" field="valor" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="right" width="90px" />
                      <SortableTh label="Importado em" field="data_importacao" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="130px" />
                      <th style={{ width: '60px', textAlign: 'center', whiteSpace: 'nowrap' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {operacoes.map((op) => (
                      <tr key={op.id} style={{ backgroundColor: selectedIds.has(op.id) ? 'var(--color-primary-light)' : 'transparent' }}>
                        <td style={{ paddingRight: '0' }}>
                          <button
                            onClick={() => toggleSelectRow(op.id)}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', display: 'flex', alignItems: 'center' }}
                          >
                            {selectedIds.has(op.id) ? <CheckSquare size={16} /> : <Square size={16} />}
                          </button>
                        </td>
                        <td style={{ color: 'var(--color-primary)', fontSize: '0.8rem', paddingLeft: '0.5rem' }}>{op.operacao}</td>
                        <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                          {op.vencimento
                            ? new Date(op.vencimento + 'T12:00:00').toLocaleDateString('pt-BR')
                            : 'Sem Data'}
                        </td>

                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            {op.cpf}
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(op.cpf);
                                showAlert('Copiado', 'CPF copiado para a área de transferência!', 'success');
                              }}
                              style={{ background: 'transparent', border: 'none', padding: '0.25rem', cursor: 'pointer', color: 'var(--color-text-muted)', display: 'flex' }}
                              title="Copiar CPF"
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </td>

                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', justifyContent: 'center' }}>
                            {op.cliente_cadastrado ? (
                              <span title="Cliente Cadastrado" style={{ color: 'var(--color-success)' }}><UserCheck size={18} /></span>
                            ) : (
                              <span title="Cliente Não Cadastrado" style={{ color: 'var(--color-danger)' }}><UserMinus size={18} /></span>
                            )}
                          </div>
                        </td>
                        <td
                          style={{
                            maxWidth: '150px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                          title={getVendedorDisplay(op.vendedor)}
                        >
                          {getVendedorDisplay(op.vendedor)}
                        </td>

                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap', color: op.cpf_valido ? 'var(--color-success)' : 'var(--color-danger)' }}>
                          {op.cpf_valido ? 'Válido' : 'Inválido'}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {formatGrupoLabel(op.grupo)}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(op.valor)}
                        </td>
                        <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <Clock size={14} style={{ flexShrink: 0 }} />
                            {new Date(op.data_importacao).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <Link
                            href={`/operacoes/${op.id}`}
                            className="btn btn-secondary"
                            style={{ padding: '0.3rem', background: 'transparent', border: 'none', color: 'var(--color-primary)', display: 'inline-flex' }}
                            title="Visualizar Detalhes"
                          >
                            <Eye size={18} />
                          </Link>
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
                itemLabel="operações"
                onPageChange={setPage}
                showWhenSinglePage={total > 0}
                padding="1.5rem 0 0 0"
                marginTop="1.5rem"
              />
            </>
          )}
        </div>

      </div>

      {/* Import Modal */}
      {showImportModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: 'rgba(0, 0, 0, 0.6)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1.5rem'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '520px',
            padding: '0',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
            border: '1px solid rgba(255, 255, 255, 0.1)'
          }}>

            <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <FileSpreadsheet className="text-primary" /> Importar Operações
              </h3>
              <button onClick={() => { if (!importing) setShowImportModal(false); }} style={{ background: 'transparent', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '2rem' }}>
              {!importResult ? (
                <div style={{ textAlign: 'center' }}>
                  <div style={{
                    border: '2px dashed var(--color-border)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '3rem 2rem',
                    backgroundColor: 'var(--color-bg-body)',
                    cursor: importing ? 'wait' : 'pointer',
                    transition: 'all 0.2s'
                  }}
                    onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--color-primary)'}
                    onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--color-border)'}
                    onClick={() => !importing && fileInputRef.current?.click()}
                  >
                    <Upload size={40} style={{ color: 'var(--color-primary)', marginBottom: '1rem' }} />
                    <p style={{ fontWeight: 600, marginBottom: '0.5rem' }}>
                      {importing ? 'Processando arquivo...' : 'Clique para selecionar o arquivo Excel'}
                    </p>
                    <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
                      Modelo: Grupo 2_18.04.2026.xlsx
                    </p>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleImport}
                      accept=".xlsx, .xls"
                      style={{ display: 'none' }}
                    />
                  </div>

                  <div style={{ marginTop: '1.5rem', textAlign: 'left', backgroundColor: 'rgba(79,70,229,0.05)', padding: '1rem', borderRadius: 'var(--radius-md)', border: '1px solid rgba(79,70,229,0.1)' }}>
                    <p style={{ fontSize: '0.8rem', color: 'var(--color-primary)', fontWeight: 600, marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <AlertCircle size={14} /> Campos necessários:
                    </p>
                    <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: 0, lineHeight: 1.5 }}>
                      Operação, Vencimento, CPF, Valor, Vendedor, Conta de Cob., Fundo, Convênio e Grupo.
                    </p>
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '2rem', padding: '1rem', backgroundColor: 'var(--color-success-bg)', borderRadius: 'var(--radius-md)', color: 'var(--color-success)' }}>
                    <CheckCircle2 size={24} />
                    <div>
                      <strong style={{ display: 'block' }}>Importação Concluída</strong>
                      <span style={{ fontSize: '0.875rem' }}>O processamento do arquivo foi finalizado.</span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div className="card" style={{ padding: '1rem', backgroundColor: 'var(--color-bg-body)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '0.25rem' }}>Registros Importados</span>
                      <strong style={{ fontSize: '1.25rem', color: 'var(--color-success)' }}>{importResult.imported}</strong>
                    </div>
                    <div className="card" style={{ padding: '1rem', backgroundColor: 'var(--color-bg-body)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '0.25rem' }}>Já Importados</span>
                      <strong style={{ fontSize: '1.25rem', color: 'var(--color-warning)' }}>{importResult.duplicates}</strong>
                    </div>
                    <div className="card" style={{ padding: '1rem', backgroundColor: 'var(--color-bg-body)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '0.25rem' }}>CPF Inválido</span>
                      <strong style={{ fontSize: '1.25rem', color: 'var(--color-danger)' }}>{importResult.invalidCpf}</strong>
                    </div>
                    <div className="card" style={{ padding: '1rem', backgroundColor: 'var(--color-bg-body)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '0.25rem' }}>Ignorados/Erro</span>
                      <strong style={{ fontSize: '1.25rem', color: 'var(--color-text-muted)' }}>{importResult.ignored}</strong>
                    </div>
                  </div>

                  <button
                    onClick={() => { setShowImportModal(false); setImportResult(null); }}
                    className="btn btn-primary"
                    style={{ width: '100%', marginTop: '2rem' }}
                  >
                    Fechar Resumo
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1.5rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '700px', padding: '0', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Clock className="text-primary" /> Histórico de Importações
              </h3>
              <button onClick={() => setShowHistoryModal(false)} style={{ background: 'transparent', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div style={{ padding: '1.5rem', overflowY: 'auto', flexGrow: 1 }}>
              {history.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>Nenhuma importação encontrada.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {history.map((h, i) => (
                    <div key={i} className="card" style={{ padding: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--color-bg-body)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <div style={{ backgroundColor: 'var(--color-primary-light)', padding: '0.75rem', borderRadius: 'var(--radius-md)', color: 'var(--color-primary)' }}>
                          <FileSpreadsheet size={24} />
                        </div>
                        <div>
                          <strong style={{ display: 'block', fontSize: '1rem' }}>{h.nome_arquivo || 'Sem nome'}</strong>
                          <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <Calendar size={12} /> {new Date(h.data_importacao).toLocaleString()} • <Database size={12} /> {h.total_registros} registros
                          </span>
                        </div>
                      </div>
                      <button
                        className="btn btn-danger"
                        style={{ padding: '0.5rem 1rem', fontSize: '0.875rem' }}
                        disabled={deleting === `${h.nome_arquivo}-${h.data_importacao}`}
                        onClick={() => setShowConfirmDelete(h)}
                      >
                        {deleting === `${h.nome_arquivo}-${h.data_importacao}` ? 'Excluindo...' : 'Excluir'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--color-border)', textAlign: 'right' }}>
              <button onClick={() => setShowHistoryModal(false)} className="btn btn-secondary">Fechar</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showConfirmDelete && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1.5rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '400px', padding: '2rem', textAlign: 'center' }}>
            <div style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', width: '60px', height: '60px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
              <AlertCircle size={32} />
            </div>
            <h3 style={{ marginBottom: '1rem' }}>Excluir Importação?</h3>
            <p style={{ color: 'var(--color-text-muted)', marginBottom: '2rem', fontSize: '0.95rem', lineHeight: '1.5' }}>
              Tem certeza que deseja excluir todos os <strong>{showConfirmDelete.total_registros} registros</strong> do arquivo
              <br /><strong>"{showConfirmDelete.nome_arquivo}"</strong>?
              <br /><small>Importado em {new Date(showConfirmDelete.data_importacao).toLocaleString()}</small>
            </p>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <button onClick={() => setShowConfirmDelete(null)} className="btn btn-secondary" style={{ flex: 1 }}>Cancelar</button>
              <button
                onClick={handleDeleteImport}
                className="btn btn-danger"
                style={{ flex: 1 }}
                disabled={deleting !== null}
              >
                {deleting ? 'Excluindo...' : 'Sim, Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}



      <ConfirmModal
        isOpen={notification.isOpen}
        title={notification.title}
        message={notification.message}
        confirmType={notification.type}
        onConfirm={notification.onConfirm || (() => { })}
        onCancel={notification.onCancel}
        confirmText={notification.confirmText || 'OK'}
      />
    </>
  );
}

