'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Link from 'next/link';
import { supabase , DB_SCHEMA } from '@/lib/supabaseClient';
import {
  Search,
  Filter,
  Upload,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  X,
  CheckCircle2,
  AlertCircle,
  Database,
  Calendar,
  Clock,
  Trash2,
  CheckSquare,
  Square,
  FileDown,
  Copy,
  Eye,
  UserCheck,
  UserMinus,
  Target,
  RotateCcw,
  Save
} from 'lucide-react';

import * as XLSX from 'xlsx';
import { validateCPF, formatCPF } from '@/lib/cpf';
import { ConfirmModal } from '@/components/ConfirmModal';
import { getCampaignPeriod, calcularDiasUteisPeriodo } from '@/lib/campanha';

const PAGE_SIZE = 50;

interface ImportResult {
  total: number;
  imported: number;
  ignored: number;
  invalidCpf: number;
  duplicates: number;
}

function parseExcelDate(val: any): string | null {
  if (val === undefined || val === null || val === '') return null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.toISOString().split('T')[0];
  }

  const num = Number(val);
  if (!isNaN(num) && num > 20000 && num < 60000) {
    const date = new Date((num - 25568) * 86400 * 1000);
    if (!isNaN(date.getTime())) {
      return date.toISOString().split('T')[0];
    }
  }

  const str = String(val).trim();
  const dmyMatch = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmyMatch) {
    const [, day, month, year] = dmyMatch;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.split(' ')[0].split('T')[0];
  }

  return null;
}

function parseNumericValue(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const str = String(val).trim();
  if (!str) return 0;
  if (str.includes(',')) {
    const parsed = parseFloat(str.replace(/\./g, '').replace(',', '.'));
    return isNaN(parsed) ? 0 : parsed;
  }
  const parsed = parseFloat(str);
  return isNaN(parsed) ? 0 : parsed;
}

interface PainelVendedorRow {
  vendedor: string;
  objetivo: number;
  vendas: number;
}

export default function MetasPage() {
  const [metas, setMetas] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [vendedoresMap, setVendedoresMap] = useState<Record<string, string>>({});
  const [vendedoresList, setVendedoresList] = useState<any[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const defaultPeriodo = useMemo(() => getCampaignPeriod(new Date()), []);
  const [campanhaInicio, setCampanhaInicio] = useState<string>(() => getCampaignPeriod(new Date()).startYmd);
  const [campanhaFim, setCampanhaFim] = useState<string>(() => getCampaignPeriod(new Date()).endYmd);
  const diasUteisAuto = useMemo(
    () => calcularDiasUteisPeriodo(defaultPeriodo.startYmd, defaultPeriodo.endYmd, true, new Date()),
    [defaultPeriodo]
  );
  const [diasUteis, setDiasUteis] = useState<number>(() => {
    const p = getCampaignPeriod(new Date());
    return Math.max(calcularDiasUteisPeriodo(p.startYmd, p.endYmd, true, new Date()), 1);
  });
  const [savingCampanha, setSavingCampanha] = useState(false);
  const [campanhaAlterada, setCampanhaAlterada] = useState(false);
  const [painelExpanded, setPainelExpanded] = useState(true);
  const [painelLoading, setPainelLoading] = useState(false);
  const [painelRows, setPainelRows] = useState<PainelVendedorRow[]>([]);

  useEffect(() => {
    const checkAdmin = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id) {
        const { data: profile } = await supabase
          .from('usuarios')
          .select('nivel')
          .eq('supabase_user_id', session.user.id)
          .single();
        if (profile?.nivel?.toLowerCase() === 'admin') {
          setIsAdmin(true);
        }
      }
    };
    checkAdmin();
  }, []);

  useEffect(() => {
    const fetchVendedores = async () => {
      const { data } = await supabase
        .schema(DB_SCHEMA)
        .from('vendedores')
        .select('id, codigo, nome')
        .order('codigo', { ascending: true });
      if (data) {
        setVendedoresList(data);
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
    return vendedoresMap[clean] || vendedorStr;
  };

  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState({
    data_inicio: '',
    data_fim: '',
    validez: 'todos',
    cliente_status: 'todos',
    nome_arquivo: '',
    vendedor: 'todos'
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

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

  const [showImportModal, setShowImportModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const applySharedFilters = useCallback(
    (query: any) => {
      let q = query;

      if (filters.cliente_status === 'cadastrados') {
        q = q.eq('cliente_cadastrado', true);
      } else if (filters.cliente_status === 'nao_cadastrados') {
        q = q.eq('cliente_cadastrado', false);
      }

      if (filters.data_inicio) {
        q = q.filter('vencimento', 'gte', filters.data_inicio);
      }

      if (filters.data_fim) {
        q = q.filter('vencimento', 'lte', filters.data_fim);
      }

      if (filters.validez === 'validos') {
        q = q.eq('cpf_valido', true);
      } else if (filters.validez === 'invalidos') {
        q = q.eq('cpf_valido', false);
      }

      if (search) {
        q = q.ilike('cpf', `%${search}%`);
      }

      if (filters.vendedor !== 'todos') {
        const sellerObj = vendedoresList.find(v => v.id === filters.vendedor);
        if (sellerObj) {
          const name = sellerObj.nome.trim().toUpperCase();
          const formatted = `${sellerObj.codigo} - ${sellerObj.nome}`.trim().toUpperCase();
          q = q.or(`vendedor.eq."${name}",vendedor.eq."${formatted}"`);
        }
      }

      return q;
    },
    [search, filters, vendedoresList]
  );

  const fetchMetas = useCallback(async () => {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    const baseQuery = supabase
      .from('metas')
      .select('*', { count: 'exact' })
      .order('data_importacao', { ascending: false })
      .order('operacao', { ascending: true })
      .range(from, to);

    const { data, count, error } = await applySharedFilters(baseQuery);
    if (error) console.error('Erro ao buscar metas:', error);
    if (data) setMetas(data);
    if (count !== null) setTotal(count);
    setLoading(false);
  }, [page, applySharedFilters]);

  const fetchHistory = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_metas_import_history');
    if (error) {
      console.error('Erro ao buscar histórico de metas:', error);
      return;
    }
    setHistory(data || []);
  }, []);

  useEffect(() => {
    fetchMetas();
    if (showHistoryModal) fetchHistory();
  }, [fetchMetas, showHistoryModal, fetchHistory]);

  const fetchAllRows = async (table: string, selectCols: string) => {
    let allRows: any[] = [];
    let pageIdx = 0;
    const batchSize = 1000;
    let hasMore = true;

    while (hasMore) {
      const { data, error } = await supabase
        .schema(DB_SCHEMA)
        .from(table)
        .select(selectCols)
        .range(pageIdx * batchSize, (pageIdx + 1) * batchSize - 1);

      if (error) throw error;

      if (data && data.length > 0) {
        allRows = [...allRows, ...data];
        if (data.length < batchSize) hasMore = false;
        else pageIdx++;
      } else {
        hasMore = false;
      }
    }
    return allRows;
  };

  const fetchPainelMetas = useCallback(async () => {
    if (!isAdmin) return;
    setPainelLoading(true);
    try {
      const [allMetas, allVendas] = await Promise.all([
        fetchAllRows('metas', 'operacao, vendedor, contrato'),
        fetchAllRows('vendas', 'codigo_operacao, contrato, valor, status')
      ]);

      const vendasMap = new Map<string, any>();
      allVendas.forEach((v: any) => {
        if (!v.status || String(v.status).trim().toLowerCase() !== 'pago') return;
        const codOp = v.codigo_operacao ? String(v.codigo_operacao).trim() : '';
        const numContrato = v.contrato ? String(v.contrato).trim() : '';
        if (codOp) vendasMap.set(codOp, v);
        if (numContrato && !vendasMap.has(numContrato)) vendasMap.set(numContrato, v);
      });

      const resolveVendedorLabel = (rawVendedor: string) => {
        if (!rawVendedor) return 'NÃO INFORMADO';
        const clean = rawVendedor.trim().toUpperCase();
        if (vendedoresMap[clean]) return vendedoresMap[clean];
        const rawCode = clean.includes('-') ? clean.split('-')[0].trim() : clean;
        const found =
          vendedoresList.find((v: any) => {
            const formatted = `${v.codigo} - ${v.nome}`.trim().toUpperCase();
            return (
              formatted === clean ||
              v.codigo.trim().toUpperCase() === rawCode ||
              v.nome.trim().toUpperCase() === clean
            );
          }) ||
          vendedoresList.find((v: any) => clean.includes(v.nome.trim().toUpperCase()));
        return found ? `${found.codigo} - ${found.nome}` : rawVendedor.trim();
      };

      const map = new Map<string, PainelVendedorRow>();
      allMetas.forEach((m: any) => {
        const vendedorLabel = resolveVendedorLabel(m.vendedor || '');
        const valorObjetivo = parseNumericValue(m.contrato);
        const opKey = m.operacao ? String(m.operacao).trim() : '';
        const vendaMatch = opKey ? vendasMap.get(opKey) : undefined;
        const valorVenda = vendaMatch ? (parseNumericValue(vendaMatch.valor) || valorObjetivo) : 0;

        if (!map.has(vendedorLabel)) {
          map.set(vendedorLabel, {
            vendedor: vendedorLabel,
            objetivo: 0,
            vendas: 0
          });
        }
        const row = map.get(vendedorLabel)!;
        row.objetivo += valorObjetivo;
        row.vendas += valorVenda;
      });

      const rows = Array.from(map.values()).sort((a, b) => a.vendedor.localeCompare(b.vendedor, 'pt-BR'));
      setPainelRows(rows);
    } catch (err) {
      console.error('Erro ao calcular resumo de metas por vendedor:', err);
    } finally {
      setPainelLoading(false);
    }
  }, [isAdmin, vendedoresList, vendedoresMap]);

  useEffect(() => {
    if (isAdmin) {
      fetchPainelMetas();
      const loadCampanha = async () => {
        const { data } = await supabase
          .schema(DB_SCHEMA)
          .from('campanha_metas')
          .select('data_inicial, data_final, dias_uteis')
          .eq('id', 1)
          .maybeSingle();
        if (data) {
          if (data.data_inicial) setCampanhaInicio(data.data_inicial);
          if (data.data_final) setCampanhaFim(data.data_final);
          if (data.dias_uteis) setDiasUteis(Number(data.dias_uteis));
          setCampanhaAlterada(false);
        }
      };
      loadCampanha();
    }
  }, [isAdmin, fetchPainelMetas]);

  const handleSaveCampanha = async () => {
    if (!campanhaInicio || !campanhaFim) {
      showAlert('Atenção', 'Informe a Data Inicial e a Data Final da campanha.', 'danger');
      return;
    }
    setSavingCampanha(true);
    try {
      const { error } = await supabase
        .schema(DB_SCHEMA)
        .from('campanha_metas')
        .upsert({
          id: 1,
          data_inicial: campanhaInicio,
          data_final: campanhaFim,
          dias_uteis: Math.max(diasUteis, 1),
          updated_at: new Date().toISOString()
        });
      if (error) throw error;
      setCampanhaAlterada(false);
      showAlert('Sucesso', 'Dados da campanha gravados com sucesso!', 'success');
    } catch (err: any) {
      showAlert('Erro', 'Erro ao gravar dados da campanha: ' + (err.message || err), 'danger');
    } finally {
      setSavingCampanha(false);
    }
  };

  const painelCalculado = useMemo(() => {
    const divisor = Math.max(diasUteis || 1, 1);
    const rows = painelRows.map(r => {
      const restam = r.objetivo - r.vendas;
      const atingido = r.objetivo > 0 ? (r.vendas / r.objetivo) * 100 : 0;
      const objetivoDiario = restam > 0 ? restam / divisor : 0;
      return {
        ...r,
        restam,
        atingido,
        objetivoDiario
      };
    });

    const totalObjetivo = rows.reduce((acc, r) => acc + r.objetivo, 0);
    const totalVendas = rows.reduce((acc, r) => acc + r.vendas, 0);
    const totalRestam = totalObjetivo - totalVendas;
    const percRestam = totalObjetivo > 0 ? (totalRestam / totalObjetivo) * 100 : 0;
    const percAtingido = totalObjetivo > 0 ? (totalVendas / totalObjetivo) * 100 : 0;
    const totalObjetivoDiario = rows.reduce((acc, r) => acc + r.objetivoDiario, 0);

    const meta70 = totalObjetivo * 0.7;
    const atingido70 = totalVendas;
    const percAtingido70 = meta70 > 0 ? (atingido70 / meta70) * 100 : 0;
    const restam70 = meta70 - totalVendas;
    const percRestam70 = meta70 > 0 ? (restam70 / meta70) * 100 : 0;

    return {
      rows,
      totalObjetivo,
      totalVendas,
      totalRestam,
      percRestam,
      percAtingido,
      totalObjetivoDiario,
      meta70,
      atingido70,
      percAtingido70,
      restam70,
      percRestam70
    };
  }, [painelRows, diasUteis]);

  const handleDeleteImport = async () => {
    if (!showConfirmDelete) return;
    const { nome_arquivo, data_importacao } = showConfirmDelete;

    setDeleting(`${nome_arquivo}-${data_importacao}`);
    const { error } = await supabase
      .from('metas')
      .delete()
      .eq('nome_arquivo', nome_arquivo)
      .eq('data_importacao', data_importacao);

    if (error) {
      showAlert('Erro', 'Erro ao excluir importação: ' + error.message, 'danger');
    } else {
      fetchMetas();
      fetchHistory();
      fetchPainelMetas();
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
          .from('metas')
          .delete()
          .in('id', Array.from(selectedIds));

        if (error) {
          showAlert('Erro', 'Erro ao excluir registros: ' + error.message, 'danger');
        } else {
          setSelectedIds(new Set());
          fetchMetas();
          fetchPainelMetas();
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
        const query = applySharedFilters(supabase.from('metas').delete());
        const { error } = await query;

        if (error) {
          showAlert('Erro', 'Erro ao excluir todos os registros: ' + error.message, 'danger');
        } else {
          fetchMetas();
          fetchPainelMetas();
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
    let currentPage = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
      const baseQuery = supabase
        .from('metas')
        .select('*')
        .order('operacao', { ascending: true })
        .range(currentPage * pageSize, (currentPage + 1) * pageSize - 1);

      const { data, error } = await applySharedFilters(baseQuery);

      if (error) {
        showAlert('Erro', 'Erro ao exportar dados: ' + error.message, 'danger');
        break;
      }

      if (data && data.length > 0) {
        allData = [...allData, ...data];
        if (data.length < pageSize) {
          hasMore = false;
        } else {
          currentPage++;
        }
      } else {
        hasMore = false;
      }
    }

    const hasAcompanhamento = isAdmin && painelCalculado.rows.length > 0;

    if (allData.length > 0 || hasAcompanhamento) {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const thinBorder = {
        top: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } }
      };
      const applyRowBorders = (row: any) => {
        row.eachCell({ includeEmpty: true }, (cell: any) => {
          cell.border = thinBorder;
        });
      };

      if (hasAcompanhamento) {
        const formatDateBR = (ymd: string) => {
          if (!ymd) return '-';
          const [y, m, d] = ymd.split('-');
          return `${d}/${m}/${y}`;
        };

        const wsAcomp = workbook.addWorksheet('Acompanhamento de Metas');
        wsAcomp.columns = [
          { width: 28 },
          { width: 20 },
          { width: 20 },
          { width: 20 },
          { width: 16 },
          { width: 22 }
        ];

        const titleRow = wsAcomp.addRow(['Acompanhamento de Metas por Vendedor']);
        titleRow.font = { bold: true, size: 13 };
        titleRow.getCell(1).border = thinBorder;

        const campRow = wsAcomp.addRow(['Campanha', `${formatDateBR(campanhaInicio)} a ${formatDateBR(campanhaFim)}`, 'Dias úteis restantes:', diasUteis]);
        campRow.getCell(1).font = { bold: true };
        campRow.getCell(3).font = { bold: true };
        campRow.eachCell((cell) => { cell.border = thinBorder; });

        wsAcomp.addRow([]);

        const headerAcomp = wsAcomp.addRow(['Vendedor', 'Objetivo (R$)', 'Vendas (R$)', 'Restam (R$)', 'Atingido (%)', 'Objetivo Diário (R$)']);
        headerAcomp.font = { bold: true };
        headerAcomp.alignment = { vertical: 'middle', horizontal: 'center' };
        applyRowBorders(headerAcomp);

        painelCalculado.rows.forEach(r => {
          const row = wsAcomp.addRow([
            r.vendedor,
            Number(r.objetivo.toFixed(2)),
            Number(r.vendas.toFixed(2)),
            Number(r.restam.toFixed(2)),
            `${r.atingido.toFixed(2).replace('.', ',')}%`,
            Number(r.objetivoDiario.toFixed(2))
          ]);
          row.getCell(2).numFmt = '#,##0.00';
          row.getCell(3).numFmt = '#,##0.00';
          row.getCell(4).numFmt = '#,##0.00';
          row.getCell(5).alignment = { horizontal: 'center' };
          row.getCell(6).numFmt = '#,##0.00';
          applyRowBorders(row);
        });

        const totalAcomp = wsAcomp.addRow([
          'TOTAL GERAL',
          Number(painelCalculado.totalObjetivo.toFixed(2)),
          Number(painelCalculado.totalVendas.toFixed(2)),
          Number(painelCalculado.totalRestam.toFixed(2)),
          `${painelCalculado.percAtingido.toFixed(2).replace('.', ',')}%`,
          Number(painelCalculado.totalObjetivoDiario.toFixed(2))
        ]);
        totalAcomp.font = { bold: true };
        totalAcomp.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
          if (colNumber === 2 || colNumber === 3 || colNumber === 4 || colNumber === 6) {
            cell.numFmt = '#,##0.00';
          } else if (colNumber === 5) {
            cell.alignment = { horizontal: 'center' };
          }
        });
        applyRowBorders(totalAcomp);

        wsAcomp.addRow([]);
        const resHeader = wsAcomp.addRow(['Resumo da Campanha', 'Valor (R$)', 'Percentual (%)']);
        resHeader.font = { bold: true };
        resHeader.eachCell((cell) => { cell.border = thinBorder; });

        const resumoItems = [
          ['Restam (Meta 100%)', Number(painelCalculado.totalRestam.toFixed(2)), `${painelCalculado.percRestam.toFixed(2).replace('.', ',')}%`],
          ['Meta 70%', Number(painelCalculado.meta70.toFixed(2)), '70,00%'],
          ['Atingido 70%', Number(painelCalculado.atingido70.toFixed(2)), `${painelCalculado.percAtingido70.toFixed(2).replace('.', ',')}%`],
          ['Restam 70%', Number(painelCalculado.restam70.toFixed(2)), `${painelCalculado.percRestam70.toFixed(2).replace('.', ',')}%`]
        ];
        resumoItems.forEach(item => {
          const rRow = wsAcomp.addRow(item);
          rRow.getCell(1).font = { bold: true };
          rRow.getCell(2).numFmt = '#,##0.00';
          rRow.getCell(3).alignment = { horizontal: 'center' };
          rRow.eachCell((cell) => { cell.border = thinBorder; });
        });
      }

      if (allData.length > 0) {
        const exportData = allData.map(m => ({
          'Operação': m.operacao,
          'Vencimento': m.vencimento ? new Date(m.vencimento + 'T12:00:00').toLocaleDateString('pt-BR') : '',
          'CPF/CNPJ': m.cpf,
          'Nome': m.nome_cliente,
          'Vendedor': m.vendedor,
          'Contrato': m.contrato,
          'Restam': m.restam,
          'Coef': m.coef,
          'Parcela': m.parcela_valor,
          'Troco': m.troco,
          'Data Pagamento': m.data_pagamento ? new Date(m.data_pagamento + 'T12:00:00').toLocaleDateString('pt-BR') : '',
          'Código Cobrança': m.codigo_cobranca,
          'Cód. Fundo': m.cod_fundo,
          'Convênio': m.convenio,
          'Saldo': m.saldo,
          'Status Cliente': m.cliente_cadastrado ? 'Cadastrado' : 'Não Cadastrado',
          'CPF Válido': m.cpf_valido ? 'Sim' : 'Não',
          'Data Importação': new Date(m.data_importacao).toLocaleString('pt-BR')
        }));

        const ws = workbook.addWorksheet('Metas');
        const headers = Object.keys(exportData[0]);
        ws.columns = headers.map(h => ({ header: h, key: h, width: Math.max(h.length + 4, 15) }));
        const headerRow = ws.getRow(1);
        headerRow.font = { bold: true };
        headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
        applyRowBorders(headerRow);

        exportData.forEach(rowData => {
          const added = ws.addRow(rowData);
          applyRowBorders(added);
        });
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `metas_${new Date().toISOString().split('T')[0]}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      showAlert('Aviso', 'Nenhum dado encontrado para os filtros selecionados.', 'primary');
    }
    setLoading(false);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === metas.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(metas.map(m => m.id)));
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
        const data = XLSX.utils.sheet_to_json(ws, { defval: null }) as any[];

        const results: ImportResult = {
          total: data.length,
          imported: 0,
          ignored: 0,
          invalidCpf: 0,
          duplicates: 0
        };

        const findVal = (row: any, keys: string[]) => {
          for (const key of keys) {
            const found = Object.keys(row).find(k => k.toLowerCase().trim() === key.toLowerCase().trim());
            if (found && row[found] !== undefined && row[found] !== null && row[found] !== '') return row[found];
          }
          return null;
        };

        const toStaging: any[] = [];
        const fileName = file.name;
        const sessionId = crypto.randomUUID();
        const importTimestamp = new Date().toISOString();
        const ignoredSellers = new Set<string>();

        for (const row of data) {
          const operacaoRaw = findVal(row, ['Operação', 'Operacao', 'op', 'cod op']);
          const operacaoId = parseInt(String(operacaoRaw || '').replace(/\D/g, ''), 10);

          const cpfRaw = findVal(row, ['CPF/CNPJ', 'CPF', 'cpf cliente']);
          const cpfDigits = String(cpfRaw || '').replace(/\D/g, '');
          if (!cpfDigits || isNaN(operacaoId) || operacaoId <= 0) {
            results.ignored++;
            continue;
          }

          const normalizedCpfDigits = cpfDigits.length <= 11 ? cpfDigits.padStart(11, '0') : cpfDigits;
          const cpf = formatCPF(normalizedCpfDigits);
          const isValidCpf = validateCPF(cpf);
          if (!isValidCpf) {
            results.invalidCpf++;
          }

          const vendedorRaw = String(findVal(row, ['Vendedor', 'Consultor']) || '').trim();
          const code = vendedorRaw.split('-')[0].trim();
          const sellerExists = code
            ? vendedoresList.some(v => v.codigo.trim() === code || v.codigo.trim() === code.padStart(2, '0'))
            : false;

          if (!sellerExists) {
            results.ignored++;
            ignoredSellers.add(vendedorRaw || 'Vazio/Não Informado');
            continue;
          }

          const restamRaw = findVal(row, ['Restam', 'Parcelas Restantes', 'Qtd Parcelas']);
          const restamNum = restamRaw !== null ? parseInt(String(restamRaw), 10) : 0;

          const codigoCobrancaRaw = findVal(row, ['Código Cobrança', 'Codigo Cobranca', 'Cod Cobranca', 'Conta de Cob.', 'Conta Cobranca']);
          const codigoCobrancaNum = codigoCobrancaRaw !== null ? parseInt(String(codigoCobrancaRaw), 10) : null;

          toStaging.push({
            operacao: operacaoId,
            vencimento: parseExcelDate(findVal(row, ['Vencimento', 'venc', 'data vencimento'])),
            cpf,
            nome_cliente: String(findVal(row, ['Nome', 'Nome Cliente', 'Cliente']) || '').trim(),
            vendedor: vendedorRaw,
            contrato: parseNumericValue(findVal(row, ['Contrato', 'Valor Contrato'])),
            restam: isNaN(restamNum) ? 0 : restamNum,
            coef: parseNumericValue(findVal(row, ['Coef', 'Coeficiente'])),
            parcela_valor: parseNumericValue(findVal(row, ['Parcela', 'Vlr Parcela'])),
            troco: parseNumericValue(findVal(row, ['Troco', 'Vlr Troco'])),
            data_pagamento: parseExcelDate(findVal(row, ['Data Pagamento', 'Data Pgto', 'Dt Pagamento'])),
            codigo_cobranca: codigoCobrancaNum !== null && !isNaN(codigoCobrancaNum) ? codigoCobrancaNum : null,
            cod_fundo: String(findVal(row, ['Cód. Fundo', 'Cod. Fundo', 'Cod Fundo', 'Fundo']) || '').trim(),
            convenio: String(findVal(row, ['Convênio', 'Convenio']) || '').trim(),
            saldo: parseNumericValue(findVal(row, ['Saldo', 'Vlr Saldo'])),
            nome_arquivo: fileName,
            import_session_id: sessionId,
            data_importacao: importTimestamp,
            cpf_valido: isValidCpf
          });
        }

        if (toStaging.length === 0) {
          showAlert(
            'Nenhum registro válido',
            'Nenhum registro válido foi encontrado na planilha. Verifique as colunas e se os vendedores estão cadastrados.',
            'danger'
          );
          setImporting(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        const chunkSize = 500;
        for (let i = 0; i < toStaging.length; i += chunkSize) {
          const chunk = toStaging.slice(i, i + chunkSize);
          const { error: stagingError } = await supabase
            .from('metas_staging')
            .insert(chunk);

          if (stagingError) {
            console.error('Erro ao enviar bloco para staging de metas:', stagingError);
            throw stagingError;
          }
        }

        const { data: procData, error: procError } = await supabase
          .rpc('processar_importacao_metas', { p_session_id: sessionId });

        if (procError) throw procError;

        if (procData) {
          results.imported = procData.imported;
          results.duplicates = procData.duplicates;
          results.ignored += procData.ignored;
        }

        let alertMessage = `Registros Importados: ${results.imported}\nRegistros Ignorados: ${results.ignored}\nCPFs Inválidos: ${results.invalidCpf}`;
        if (ignoredSellers.size > 0) {
          alertMessage += `\n\nOs registros dos seguintes vendedores não cadastrados foram ignorados:\n- ${Array.from(ignoredSellers).join('\n- ')}`;
        }

        setShowImportModal(false);
        showAlert('Importação Concluída', alertMessage, 'success');
        setPage(0);
        fetchMetas();
        fetchPainelMetas();
      } catch (err: any) {
        console.error('Erro ao processar arquivo de metas:', err);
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
            <h1 style={{ margin: 0 }}>Metas</h1>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.5rem' }}>Gerenciamento e importação de contratos de metas.</p>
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
              <Upload size={18} /> Importar Metas
            </button>
          </div>
        </div>

        {/* Quadro Campanha (Apenas Admin) */}
        {isAdmin && (
          <div className="card animate-fade-in" style={{ marginBottom: '1rem', padding: '1rem 1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Calendar size={18} style={{ color: 'var(--color-primary)' }} />
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Campanha</h3>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                    Data Inicial:
                  </label>
                  <input
                    type="date"
                    value={campanhaInicio}
                    onChange={e => {
                      const nextStart = e.target.value;
                      setCampanhaInicio(nextStart);
                      setDiasUteis(Math.max(calcularDiasUteisPeriodo(nextStart, campanhaFim, false), 1));
                      setCampanhaAlterada(true);
                    }}
                    style={{ padding: '0.35rem 0.5rem', fontSize: '0.82rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                    Data Final:
                  </label>
                  <input
                    type="date"
                    value={campanhaFim}
                    onChange={e => {
                      const nextEnd = e.target.value;
                      setCampanhaFim(nextEnd);
                      setDiasUteis(Math.max(calcularDiasUteisPeriodo(campanhaInicio, nextEnd, false), 1));
                      setCampanhaAlterada(true);
                    }}
                    style={{ padding: '0.35rem 0.5rem', fontSize: '0.82rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                    Dias úteis restantes:
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={diasUteis}
                    onChange={e => {
                      const val = parseInt(e.target.value, 10);
                      setDiasUteis(isNaN(val) || val < 1 ? 1 : val);
                      setCampanhaAlterada(true);
                    }}
                    style={{ width: '68px', padding: '0.35rem 0.5rem', textAlign: 'center', fontWeight: 700, borderRadius: '6px', border: '1px solid var(--color-border)' }}
                  />
                </div>

                {(diasUteis !== Math.max(diasUteisAuto, 1) || campanhaInicio !== defaultPeriodo.startYmd || campanhaFim !== defaultPeriodo.endYmd) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCampanhaInicio(defaultPeriodo.startYmd);
                      setCampanhaFim(defaultPeriodo.endYmd);
                      setDiasUteis(Math.max(diasUteisAuto, 1));
                      setCampanhaAlterada(true);
                    }}
                    className="btn btn-secondary"
                    style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}
                    title={`Restaurar período automático (7º dia útil: ${defaultPeriodo.startYmd} a ${defaultPeriodo.endYmd})`}
                  >
                    <RotateCcw size={13} /> Auto ({diasUteisAuto})
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSaveCampanha}
                  disabled={savingCampanha}
                  className={campanhaAlterada ? 'btn btn-primary' : 'btn btn-secondary'}
                  style={{ padding: '0.35rem 0.85rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}
                >
                  <Save size={14} /> {savingCampanha ? 'Gravando...' : 'Gravar'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Painel de Metas por Vendedor (Apenas Admin) */}
        {isAdmin && (
          <div className="card animate-fade-in" style={{ marginBottom: '1.5rem', padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div
                onClick={() => setPainelExpanded(p => !p)}
                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', userSelect: 'none' }}
              >
                <Target size={20} style={{ color: 'var(--color-primary)' }} />
                <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
                  Acompanhamento de Metas por Vendedor
                </h2>
                {painelExpanded ? <ChevronUp size={18} color="var(--color-text-muted)" /> : <ChevronDown size={18} color="var(--color-text-muted)" />}
              </div>
            </div>

            {painelExpanded && (
              <div style={{ marginTop: '1rem' }}>
                {painelLoading ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-muted)', fontSize: '0.9rem' }}>
                    Calculando metas por vendedor...
                  </div>
                ) : painelCalculado.rows.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--color-text-muted)', fontSize: '0.9rem' }}>
                    Nenhum contrato de meta encontrado para calcular o resumo.
                  </div>
                ) : (
                  <>
                    <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                      <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                        <thead>
                          <tr>
                            <th style={{ textAlign: 'left' }}>Vendedor</th>
                            <th style={{ textAlign: 'right' }}>Objetivo</th>
                            <th style={{ textAlign: 'right' }}>Vendas</th>
                            <th style={{ textAlign: 'right' }}>Restam</th>
                            <th style={{ textAlign: 'center', width: '160px' }}>Atingido</th>
                            <th style={{ textAlign: 'right' }}>Objetivo Diário</th>
                          </tr>
                        </thead>
                        <tbody>
                          {painelCalculado.rows.map(r => (
                            <tr key={r.vendedor}>
                              <td style={{ fontWeight: 600 }}>{r.vendedor}</td>
                              <td style={{ textAlign: 'right' }}>
                                {r.objetivo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </td>
                              <td style={{ textAlign: 'right', color: 'var(--color-success)', fontWeight: 600 }}>
                                {r.vendas.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </td>
                              <td style={{ textAlign: 'right', color: r.restam > 0 ? 'var(--color-danger)' : 'var(--color-success)', fontWeight: 600 }}>
                                {r.restam.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}>
                                  <div style={{ flex: 1, height: '7px', backgroundColor: 'var(--color-bg-body)', borderRadius: '4px', overflow: 'hidden', minWidth: '60px' }}>
                                    <div
                                      style={{
                                        height: '100%',
                                        width: `${Math.min(Math.max(r.atingido, 0), 100)}%`,
                                        backgroundColor: r.atingido >= 100 ? 'var(--color-success)' : r.atingido >= 70 ? '#3b82f6' : 'var(--color-primary)',
                                        borderRadius: '4px'
                                      }}
                                    />
                                  </div>
                                  <span style={{ fontWeight: 700, minWidth: '52px', textAlign: 'right' }}>
                                    {r.atingido.toFixed(2).replace('.', ',')}%
                                  </span>
                                </div>
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: 600 }}>
                                {r.objetivoDiario.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr style={{ backgroundColor: 'var(--color-bg-surface-hover)', fontWeight: 700, borderTop: '2px solid var(--color-border)' }}>
                            <td>TOTAL GERAL</td>
                            <td style={{ textAlign: 'right' }}>
                              {painelCalculado.totalObjetivo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                            </td>
                            <td style={{ textAlign: 'right', color: 'var(--color-success)' }}>
                              {painelCalculado.totalVendas.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                            </td>
                            <td style={{ textAlign: 'right', color: 'var(--color-danger)' }}>
                              {painelCalculado.totalRestam.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              {painelCalculado.percAtingido.toFixed(2).replace('.', ',')}%
                            </td>
                            <td style={{ textAlign: 'right', color: 'var(--color-primary)' }}>
                              {painelCalculado.totalObjetivoDiario.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Resumo Geral + Resumo 70% */}
                    <div style={{ marginTop: '1rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
                      <div style={{ padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-body)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>Restam (Meta 100%)</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.25rem' }}>
                          <span style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-danger)' }}>
                            {painelCalculado.totalRestam.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-text-muted)' }}>
                            {painelCalculado.percRestam.toFixed(2).replace('.', ',')}%
                          </span>
                        </div>
                      </div>

                      <div style={{ padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-body)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>Meta 70%</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.25rem' }}>
                          <span style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-primary)' }}>
                            {painelCalculado.meta70.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                            70% do Objetivo
                          </span>
                        </div>
                      </div>

                      <div style={{ padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-body)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>Atingido 70%</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.25rem' }}>
                          <span style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-success)' }}>
                            {painelCalculado.atingido70.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-success)' }}>
                            {painelCalculado.percAtingido70.toFixed(2).replace('.', ',')}%
                          </span>
                        </div>
                      </div>

                      <div style={{ padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-body)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>Restam 70%</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.25rem' }}>
                          <span style={{ fontSize: '1.05rem', fontWeight: 700, color: painelCalculado.restam70 > 0 ? 'var(--color-warning, #ea8508)' : 'var(--color-success)' }}>
                            {painelCalculado.restam70.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-text-muted)' }}>
                            {painelCalculado.percRestam70.toFixed(2).replace('.', ',')}%
                          </span>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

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
                onChange={e => { setFilters(f => ({ ...f, vendedor: e.target.value })); setPage(0); }}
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
                onChange={e => { setFilters(f => ({ ...f, cliente_status: e.target.value })); setPage(0); }}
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
                onChange={e => { setFilters(f => ({ ...f, data_inicio: e.target.value })); setPage(0); }}
                style={{ width: '100%', padding: '0.5rem' }}
              />
            </div>
            <div style={{ width: '140px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Data Fim</label>
              <input
                type="date"
                value={filters.data_fim}
                onChange={e => { setFilters(f => ({ ...f, data_fim: e.target.value })); setPage(0); }}
                style={{ width: '100%', padding: '0.5rem' }}
              />
            </div>
            <div style={{ width: '130px' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Validez CPF</label>
              <select
                value={filters.validez}
                onChange={e => { setFilters(f => ({ ...f, validez: e.target.value })); setPage(0); }}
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
              onClick={() => fetchMetas()}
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

        {selectedIds.size === 0 && (search || filters.nome_arquivo || filters.data_inicio || filters.data_fim || filters.validez !== 'todos' || filters.vendedor !== 'todos' || filters.cliente_status !== 'todos') && total > 0 && (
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
            <div style={{ textAlign: 'center', padding: '4rem' }}>Carregando metas...</div>
          ) : metas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Nenhuma meta encontrada.</div>
          ) : (
            <>
              <div className="table-wrapper">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: '30px', paddingRight: '0' }}>
                        <button
                          onClick={toggleSelectAll}
                          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', display: 'flex', alignItems: 'center' }}
                        >
                          {selectedIds.size === metas.length && metas.length > 0 ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </th>
                      <th style={{ paddingLeft: '0.5rem', width: '90px' }}>Operação</th>
                      <th style={{ width: '100px' }}>Vencimento</th>
                      <th style={{ width: '140px' }}>CPF</th>
                      <th style={{ width: '100px', textAlign: 'center' }}>Cliente</th>
                      <th style={{ width: '160px' }}>Vendedor</th>
                      <th style={{ width: '90px' }}>Status CPF</th>
                      <th style={{ width: '70px', textAlign: 'center' }}>Restam</th>
                      <th style={{ width: '110px' }}>Parcela</th>
                      <th style={{ width: '110px' }}>Saldo</th>
                      <th style={{ width: '150px' }}>Importado em</th>
                      <th style={{ width: '50px', textAlign: 'center' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metas.map((m) => (
                      <tr key={m.id} style={{ backgroundColor: selectedIds.has(m.id) ? 'var(--color-primary-light)' : 'transparent' }}>
                        <td style={{ paddingRight: '0' }}>
                          <button
                            onClick={() => toggleSelectRow(m.id)}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', display: 'flex', alignItems: 'center' }}
                          >
                            {selectedIds.has(m.id) ? <CheckSquare size={16} /> : <Square size={16} />}
                          </button>
                        </td>
                        <td style={{ fontWeight: 600, color: 'var(--color-primary)', fontSize: '0.8rem', paddingLeft: '0.5rem' }}>{m.operacao}</td>
                        <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                          {m.vencimento
                            ? new Date(m.vencimento + 'T12:00:00').toLocaleDateString('pt-BR')
                            : 'Sem Data'}
                        </td>
                        <td style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            {m.cpf}
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(m.cpf);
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
                            {m.cliente_cadastrado ? (
                              <span title={`Cliente Cadastrado: ${m.nome_cliente || ''}`} style={{ color: 'var(--color-success)' }}><UserCheck size={18} /></span>
                            ) : (
                              <span title={`Cliente Não Cadastrado: ${m.nome_cliente || ''}`} style={{ color: 'var(--color-danger)' }}><UserMinus size={18} /></span>
                            )}
                          </div>
                        </td>
                        <td style={{ fontSize: '0.85rem' }}>
                          {getVendedorDisplay(m.vendedor)}
                        </td>
                        <td>
                          <span className={`badge ${m.cpf_valido ? 'badge-success' : 'badge-danger'}`}>
                            {m.cpf_valido ? 'Válido' : 'Inválido'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 600 }}>{m.restam ?? 0}</td>
                        <td style={{ fontWeight: 500 }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(m.parcela_valor || 0)}
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(m.saldo || 0)}
                        </td>
                        <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <Clock size={14} style={{ flexShrink: 0 }} />
                            {new Date(m.data_importacao).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <Link
                            href={`/metas/${m.id}`}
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

              {totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--color-border)' }}>
                  <span style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
                    Total: {total} metas — Página {page + 1} de {totalPages}
                  </span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="btn btn-secondary" style={{ padding: '0.5rem' }} disabled={page === 0} onClick={() => setPage(p => p - 1)}><ChevronLeft size={18} /></button>
                    <button className="btn btn-secondary" style={{ padding: '0.5rem' }} disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)}><ChevronRight size={18} /></button>
                  </div>
                </div>
              )}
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
          <div className="card animate-scale-up" style={{
            width: '100%',
            maxWidth: '520px',
            padding: '0',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
            border: '1px solid rgba(255, 255, 255, 0.1)'
          }}>
            <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <FileSpreadsheet className="text-primary" /> Importar Metas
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
                      Modelo: metas.xlsx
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
                      <AlertCircle size={14} /> Campos esperados:
                    </p>
                    <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: 0, lineHeight: 1.5 }}>
                      Operação, Vencimento, CPF/CNPJ, Nome, Vendedor, Contrato, Restam, Coef, Parcela, Troco, Data Pagamento, Código Cobrança, Cód. Fundo, Convênio e Saldo.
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
                  <button
                    onClick={() => { setShowImportModal(false); setImportResult(null); }}
                    className="btn btn-primary"
                    style={{ width: '100%' }}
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
          <div className="card animate-scale-up" style={{ width: '100%', maxWidth: '700px', padding: '0', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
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
              <br /><strong>&quot;{showConfirmDelete.nome_arquivo}&quot;</strong>?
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

