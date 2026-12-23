'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Link from 'next/link';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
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
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';
import { getCampaignPeriod, calcularDiasUteisPeriodo } from '@/lib/campanha';
import { fetchMetasFromOperacoes, MetaElegivel } from '@/lib/metasFromOperacoes';
import { formatOperacaoLabel } from '@/lib/formatters';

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
  const [allMetasElegiveis, setAllMetasElegiveis] = useState<MetaElegivel[]>([]);
  const [inadimplentesCpfs, setInadimplentesCpfs] = useState<Set<string>>(new Set());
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
  const [painelLoading, setPainelLoading] = useState(true);
  const [allVendasPainel, setAllVendasPainel] = useState<any[]>([]);
  const [tipoOperacao, setTipoOperacao] = useState<'REFIN' | 'NOVO'>('REFIN');

  type PainelSortField = 'vendedor' | 'objetivo' | 'vendas' | 'restam' | 'atingido' | 'objetivoDiario';
  const [painelSortField, setPainelSortField] = useState<PainelSortField | null>('vendedor');
  const [painelSortDir, setPainelSortDir] = useState<'asc' | 'desc'>('asc');

  const handlePainelSort = (field: PainelSortField) => {
    if (painelSortField === field) {
      setPainelSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setPainelSortField(field);
      setPainelSortDir(field === 'vendedor' ? 'asc' : 'desc');
    }
  };

  type MetasSortField = 'operacao' | 'vencimento' | 'cpf' | 'tipo_venda' | 'vendedor' | 'cpf_valido' | 'restam' | 'parcela_valor' | 'saldo' | 'data_importacao';
  const [metasSortField, setMetasSortField] = useState<MetasSortField | null>(null);
  const [metasSortDir, setMetasSortDir] = useState<'asc' | 'desc'>('asc');

  const handleMetasSort = (field: MetasSortField) => {
    if (metasSortField === field) {
      setMetasSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setMetasSortField(field);
      setMetasSortDir(field === 'data_importacao' ? 'desc' : 'asc');
    }
    setPage(0);
  };

  // Carregamento inicial unificado (evita múltiplos re-renders e piscadas na tela)
  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      setPainelLoading(true);
      try {
        const [{ data: { session } }, vendedoresRes, elegiveis, campRes, vendasAll, inadimplentesAll] = await Promise.all([
          supabase.auth.getSession(),
          supabase
            .schema(DB_SCHEMA)
            .from('vendedores')
            .select('id, codigo, nome, meta')
            .order('codigo', { ascending: true }),
          fetchMetasFromOperacoes(),
          supabase
            .schema(DB_SCHEMA)
            .from('campanha_metas')
            .select('data_inicial, data_final, dias_uteis')
            .eq('id', 1)
            .maybeSingle(),
          fetchAllRows('vendas', 'id, codigo_operacao, contrato, carteira, corretor, operacao, valor, status, created_at, cpf, empresa_ativacao, empresa_credora, parcela, saldo, clientes(nome)'),
          fetchAllRows('inadimplentes', 'cpf')
        ]);

        if (!active) return;

        let adminFlag = false;
        if (session?.user?.id) {
          const { data: profile } = await supabase
            .from('usuarios')
            .select('nivel')
            .eq('supabase_user_id', session.user.id)
            .single();
          if (profile?.nivel?.toLowerCase() === 'admin') {
            adminFlag = true;
          }
        }
        if (!active) return;

        if (vendedoresRes.data) {
          setVendedoresList(vendedoresRes.data);
          const map: Record<string, string> = {};
          vendedoresRes.data.forEach((v: any) => {
            const formatted = `${v.codigo} - ${v.nome}`;
            map[v.nome.trim().toUpperCase()] = formatted;
            map[formatted.trim().toUpperCase()] = formatted;
            map[v.codigo.trim().toUpperCase()] = formatted;
          });
          setVendedoresMap(map);
        }

        if (campRes.data) {
          if (campRes.data.data_inicial) setCampanhaInicio(campRes.data.data_inicial);
          if (campRes.data.data_final) setCampanhaFim(campRes.data.data_final);
          if (campRes.data.dias_uteis) setDiasUteis(Number(campRes.data.dias_uteis));
          setCampanhaAlterada(false);
        }

        setIsAdmin(adminFlag);
        setAllMetasElegiveis(elegiveis);
        setAllVendasPainel(vendasAll || []);
        const inadSet = new Set<string>();
        (inadimplentesAll || []).forEach((item: any) => {
          const rawCpf = String(item.cpf || '').replace(/\D/g, '');
          if (rawCpf) inadSet.add(rawCpf);
        });
        setInadimplentesCpfs(inadSet);
      } catch (error) {
        console.error('Erro ao carregar dados iniciais de metas:', error);
      } finally {
        if (active) {
          setLoading(false);
          setPainelLoading(false);
        }
      }
    };
    init();
    return () => {
      active = false;
    };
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
  const [filters, setFilters] = useState({
    data_inicio: '',
    data_fim: '',
    validez: 'todos',
    vendedor: 'todos'
  });

  useEffect(() => {
    setPage(0);
  }, [tipoOperacao]);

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

  // Mantido apenas se necessário recarregar manualmente no futuro
  const fetchMetas = useCallback(async () => {
    setLoading(true);
    try {
      const elegiveis = await fetchMetasFromOperacoes();
      setAllMetasElegiveis(elegiveis);
    } catch (error) {
      console.error('Erro ao buscar metas a partir das operações:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  const baseListagemRows = useMemo(() => {
    if (tipoOperacao === 'NOVO') {
      const startTime = campanhaInicio ? new Date(`${campanhaInicio}T00:00:00`).getTime() : 0;
      const endTime = campanhaFim ? new Date(`${campanhaFim}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;

      return allVendasPainel
        .filter((v: any) => {
          const opType = String(v.operacao || '').trim().toUpperCase();
          const isPago = v.status && String(v.status).trim().toLowerCase() === 'pago';
          if ((opType !== 'NOVO' && opType !== 'COMPRA') || !isPago) return false;
          if (v.created_at) {
            const t = new Date(v.created_at).getTime();
            if (t < startTime || t > endTime) return false;
          }
          return true;
        })
        .map((v: any) => {
          const clienteRel = Array.isArray(v.clientes) ? v.clientes[0] : v.clientes;
          const tipoLabel = formatOperacaoLabel(v.operacao);
          return {
            id: v.id,
            operacao: '-',
            vencimento: v.created_at ? String(v.created_at).split('T')[0] : null,
            cpf: v.cpf || '-',
            nome_cliente: clienteRel?.nome || '-',
            tipo_venda: tipoLabel,
            vendedor: v.carteira || v.corretor || '-',
            cpf_valido: validateCPF(v.cpf || ''),
            restam: 0,
            coef: 0,
            contrato: parseNumericValue(v.valor),
            parcela_valor: parseNumericValue(v.parcela),
            troco: 0,
            saldo: parseNumericValue(v.valor),
            data_importacao: v.created_at || new Date().toISOString(),
            detailHref: `/vendas/${v.id}`
          };
        });
    }

    return allMetasElegiveis.map((m: any) => ({
      ...m,
      tipo_venda: 'Refin' as const,
      detailHref: `/operacoes/${m.id}`
    }));
  }, [tipoOperacao, allMetasElegiveis, allVendasPainel, campanhaInicio, campanhaFim]);

  const filteredMetas = useMemo(() => {
    return baseListagemRows.filter((m: any) => {
      if (filters.data_inicio && (!m.vencimento || m.vencimento < filters.data_inicio)) return false;
      if (filters.data_fim && (!m.vencimento || m.vencimento > filters.data_fim)) return false;
      if (filters.validez === 'validos' && !m.cpf_valido) return false;
      if (filters.validez === 'invalidos' && m.cpf_valido) return false;

      if (search) {
        const searchClean = search.trim().toLowerCase();
        if (!(m.cpf || '').toLowerCase().includes(searchClean)) return false;
      }

      if (filters.vendedor !== 'todos') {
        const sellerObj = vendedoresList.find(v => v.id === filters.vendedor);
        if (sellerObj) {
          const vendUpper = (m.vendedor || '').trim().toUpperCase();
          const name = sellerObj.nome.trim().toUpperCase();
          const code = sellerObj.codigo.trim().toUpperCase();
          const formatted = `${code} - ${name}`;
          const vendCode = vendUpper.includes('-') ? vendUpper.split('-')[0].trim() : vendUpper;
          if (vendUpper !== formatted && vendUpper !== name && vendCode !== code) {
            return false;
          }
        }
      }

      return true;
    });
  }, [baseListagemRows, filters, search, vendedoresList]);

  const sortedMetas = useMemo(() => {
    if (!metasSortField) return filteredMetas;
    const list = [...filteredMetas];
    const dir = metasSortDir === 'asc' ? 1 : -1;
    list.sort((a: any, b: any) => {
      switch (metasSortField) {
        case 'operacao':
          return dir * String(a.operacao || '').localeCompare(String(b.operacao || ''), 'pt-BR', { numeric: true });
        case 'vencimento':
          return dir * String(a.vencimento || '').localeCompare(String(b.vencimento || ''));
        case 'cpf':
          return dir * String(a.cpf || '').localeCompare(String(b.cpf || ''));
        case 'tipo_venda':
          return dir * String(a.tipo_venda || '').localeCompare(String(b.tipo_venda || ''), 'pt-BR');
        case 'vendedor':
          return dir * getVendedorDisplay(a.vendedor).localeCompare(getVendedorDisplay(b.vendedor), 'pt-BR');
        case 'cpf_valido':
          return dir * (Number(Boolean(a.cpf_valido)) - Number(Boolean(b.cpf_valido)));
        case 'restam':
          return dir * ((a.restam ?? 0) - (b.restam ?? 0));
        case 'parcela_valor':
          return dir * ((a.parcela_valor || 0) - (b.parcela_valor || 0));
        case 'saldo':
          return dir * ((a.saldo || 0) - (b.saldo || 0));
        case 'data_importacao':
          return dir * String(a.data_importacao || '').localeCompare(String(b.data_importacao || ''));
        default:
          return 0;
      }
    });
    return list;
  }, [filteredMetas, metasSortField, metasSortDir, vendedoresMap]);

  const total = sortedMetas.length;
  const metas = useMemo(() => {
    const from = page * PAGE_SIZE;
    return sortedMetas.slice(from, from + PAGE_SIZE);
  }, [sortedMetas, page]);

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

  const painelRows = useMemo<PainelVendedorRow[]>(() => {
    if (!isAdmin || allMetasElegiveis.length === 0) return [];

    const defaultPer = getCampaignPeriod(new Date());
    const startYmd = campanhaInicio || defaultPer.startYmd;
    const endYmd = campanhaFim || defaultPer.endYmd;
    const startTime = new Date(`${startYmd}T00:00:00`).getTime();
    const endTime = new Date(`${endYmd}T23:59:59.999`).getTime();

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

    if (tipoOperacao === 'NOVO') {
      const startTime = campanhaInicio ? new Date(`${campanhaInicio}T00:00:00`).getTime() : 0;
      const endTime = campanhaFim ? new Date(`${campanhaFim}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;

      vendedoresList.forEach((v: any) => {
        const metaVal = parseNumericValue(v.meta);
        if (metaVal > 0) {
          const label = `${v.codigo} - ${v.nome}`;
          map.set(label, {
            vendedor: label,
            objetivo: metaVal,
            vendas: 0
          });
        }
      });

      allVendasPainel.forEach((v: any) => {
        const opType = String(v.operacao || '').trim().toUpperCase();
        const isPago = v.status && String(v.status).trim().toLowerCase() === 'pago';
        if ((opType !== 'NOVO' && opType !== 'COMPRA') || !isPago) return;
        if (v.created_at) {
          const t = new Date(v.created_at).getTime();
          if (t < startTime || t > endTime) return;
        }
        const vendedorLabel = resolveVendedorLabel(v.carteira || v.corretor || '');
        if (!map.has(vendedorLabel)) {
          map.set(vendedorLabel, {
            vendedor: vendedorLabel,
            objetivo: 0,
            vendas: 0
          });
        }
        const row = map.get(vendedorLabel)!;
        row.vendas += parseNumericValue(v.valor);
      });

      return Array.from(map.values()).sort((a, b) => a.vendedor.localeCompare(b.vendedor, 'pt-BR'));
    }

    // Mapeia vendas pagas por número de operação/contrato para confrontar com as metas elegíveis (REFIN)
    const vendasPorOperacao = new Map<string, any>();
    allVendasPainel.forEach((v: any) => {
      const isPago = v.status && String(v.status).trim().toLowerCase() === 'pago';
      const opType = String(v.operacao || '').trim().toUpperCase();
      if (!isPago || (opType && opType !== 'REFIN')) return;
      const codOp = v.codigo_operacao ? String(v.codigo_operacao).trim() : '';
      const numContrato = v.contrato ? String(v.contrato).trim() : '';
      if (codOp) vendasPorOperacao.set(codOp, v);
      if (numContrato && !vendasPorOperacao.has(numContrato)) vendasPorOperacao.set(numContrato, v);
    });

    allMetasElegiveis.forEach((m: any) => {
      const rawCpf = String(m.cpf || '').replace(/\D/g, '');
      if (rawCpf && inadimplentesCpfs.has(rawCpf)) return;
      const vendedorLabel = resolveVendedorLabel(m.vendedor || '');
      const valorObjetivo = parseNumericValue(m.contrato);
      const opKey = m.operacao ? String(m.operacao).trim() : '';
      const vendaMatch = opKey ? vendasPorOperacao.get(opKey) : undefined;

      if (!map.has(vendedorLabel)) {
        map.set(vendedorLabel, {
          vendedor: vendedorLabel,
          objetivo: 0,
          vendas: 0
        });
      }
      const row = map.get(vendedorLabel)!;
      row.objetivo += valorObjetivo;
      if (vendaMatch) {
        row.vendas += valorObjetivo;
      }
    });

    return Array.from(map.values()).sort((a, b) => a.vendedor.localeCompare(b.vendedor, 'pt-BR'));
  }, [isAdmin, vendedoresList, vendedoresMap, allMetasElegiveis, allVendasPainel, campanhaInicio, campanhaFim, inadimplentesCpfs, tipoOperacao]);

  const resumoTiposCards = useMemo(() => {
    const startTime = campanhaInicio ? new Date(`${campanhaInicio}T00:00:00`).getTime() : 0;
    const endTime = campanhaFim ? new Date(`${campanhaFim}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;

    const elegiveisRefin = allMetasElegiveis.filter((m: any) => {
      const rawCpf = String(m.cpf || '').replace(/\D/g, '');
      return !(rawCpf && inadimplentesCpfs.has(rawCpf));
    });
    const refinQtd = elegiveisRefin.length;
    const refinValor = elegiveisRefin.reduce((acc: number, m: any) => acc + parseNumericValue(m.contrato), 0);

    const vendasNovoPeriodo = allVendasPainel.filter((v: any) => {
      const opType = String(v.operacao || '').trim().toUpperCase();
      const isPago = v.status && String(v.status).trim().toLowerCase() === 'pago';
      if ((opType !== 'NOVO' && opType !== 'COMPRA') || !isPago) return false;
      if (v.created_at) {
        const t = new Date(v.created_at).getTime();
        if (t < startTime || t > endTime) return false;
      }
      return true;
    });
    const novoQtd = vendasNovoPeriodo.length;
    const novoValor = vendasNovoPeriodo.reduce((acc: number, v: any) => acc + parseNumericValue(v.valor), 0);

    return { refinQtd, refinValor, novoQtd, novoValor };
  }, [allMetasElegiveis, allVendasPainel, campanhaInicio, campanhaFim, inadimplentesCpfs]);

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

    const sortedRows = !painelSortField
      ? rows
      : [...rows].sort((a, b) => {
        const dir = painelSortDir === 'asc' ? 1 : -1;
        if (painelSortField === 'vendedor') return dir * a.vendedor.localeCompare(b.vendedor, 'pt-BR');
        return dir * (a[painelSortField] - b[painelSortField]);
      });

    return {
      rows: sortedRows,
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
  }, [painelRows, diasUteis, painelSortField, painelSortDir]);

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

  const handleExport = async () => {
    setLoading(true);
    const allData = filteredMetas;

    const hasAcompanhamento = isAdmin && painelCalculado.rows.length > 0;
    const hasDetalhes = allData.length > 0;

    if (hasDetalhes || hasAcompanhamento) {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const thinBorder = {
        top: { style: 'thin' as const, color: { argb: 'FF334155' } },
        left: { style: 'thin' as const, color: { argb: 'FF334155' } },
        bottom: { style: 'thin' as const, color: { argb: 'FF334155' } },
        right: { style: 'thin' as const, color: { argb: 'FF334155' } }
      };
      const applyRowBorders = (row: any, maxCol?: number) => {
        if (maxCol) {
          for (let col = 1; col <= maxCol; col++) {
            row.getCell(col).border = thinBorder;
          }
        } else {
          row.eachCell({ includeEmpty: true }, (cell: any) => {
            cell.border = thinBorder;
          });
        }
      };

      if (hasAcompanhamento) {
        const formatDateBR = (ymd: string) => {
          if (!ymd) return '-';
          const [y, m, d] = ymd.split('-');
          return `${d}/${m}/${y}`;
        };

        const wsAcomp = workbook.addWorksheet('Acompanhamento de Metas');
        wsAcomp.columns = [
          { width: 26 },
          { width: 24 },
          { width: 18 },
          { width: 18 },
          { width: 16 },
          { width: 22 }
        ];

        // Linha 1: Título mesclado A1:F1 centralizado com borda
        const titleRow = wsAcomp.addRow([
          `Acompanhamento de Metas por Vendedor (${tipoOperacao === 'NOVO' ? 'Nova Venda' : 'Refin'})`
        ]);
        wsAcomp.mergeCells('A1:F1');
        titleRow.height = 24;
        titleRow.font = { bold: true, size: 12 };
        titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
        applyRowBorders(titleRow, 6);

        // Linhas 2 e 3: Espaço em branco
        wsAcomp.addRow([]);
        wsAcomp.addRow([]);

        // Linha 4: Campanha | Período | Dias úteis restantes: (C4:D4) | valor (E4:F4)
        const campRow = wsAcomp.addRow([
          'Campanha',
          `${formatDateBR(campanhaInicio)} a ${formatDateBR(campanhaFim)}`,
          'Dias úteis restantes:',
          '',
          diasUteis,
          ''
        ]);
        wsAcomp.mergeCells('C4:D4');
        wsAcomp.mergeCells('E4:F4');
        campRow.height = 20;
        campRow.getCell(1).font = { bold: true };
        campRow.getCell(3).font = { bold: true };
        for (let col = 1; col <= 6; col++) {
          campRow.getCell(col).alignment = { vertical: 'middle', horizontal: 'center' };
          campRow.getCell(col).border = thinBorder;
        }

        // Linhas 5, 6 e 7: Espaço em branco
        wsAcomp.addRow([]);
        wsAcomp.addRow([]);
        wsAcomp.addRow([]);

        // Linha 8: Cabeçalho da tabela de acompanhamento
        const headerAcomp = wsAcomp.addRow(['Vendedor', 'Objetivo (R$)', 'Vendas (R$)', 'Restam (R$)', 'Atingido (%)', 'Objetivo Diário (R$)']);
        headerAcomp.height = 20;
        headerAcomp.font = { bold: true };
        headerAcomp.alignment = { vertical: 'middle', horizontal: 'center' };
        applyRowBorders(headerAcomp, 6);

        painelCalculado.rows.forEach(r => {
          const row = wsAcomp.addRow([
            r.vendedor,
            Number(r.objetivo.toFixed(2)),
            Number(r.vendas.toFixed(2)),
            Number(r.restam.toFixed(2)),
            Number((r.atingido / 100).toFixed(4)),
            Number(r.objetivoDiario.toFixed(2))
          ]);
          row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
          row.getCell(2).numFmt = '#,##0.00';
          row.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
          row.getCell(3).numFmt = '#,##0.00';
          row.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
          row.getCell(4).numFmt = '#,##0.00';
          row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
          row.getCell(5).numFmt = '0.00%';
          row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
          row.getCell(6).numFmt = '#,##0.00';
          row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
          applyRowBorders(row, 6);
        });

        const totalAcomp = wsAcomp.addRow([
          'TOTAL GERAL',
          Number(painelCalculado.totalObjetivo.toFixed(2)),
          Number(painelCalculado.totalVendas.toFixed(2)),
          Number(painelCalculado.totalRestam.toFixed(2)),
          Number((painelCalculado.percAtingido / 100).toFixed(4)),
          Number(painelCalculado.totalObjetivoDiario.toFixed(2))
        ]);
        totalAcomp.font = { bold: true };
        for (let colNumber = 1; colNumber <= 6; colNumber++) {
          const cell = totalAcomp.getCell(colNumber);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
          if (colNumber === 1) {
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
          } else if (colNumber === 5) {
            cell.numFmt = '0.00%';
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
          } else {
            cell.numFmt = '#,##0.00';
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
          }
          cell.border = thinBorder;
        }

        wsAcomp.addRow([]);
        const resHeader = wsAcomp.addRow(['Resumo da Campanha', 'Valor (R$)', 'Percentual (%)']);
        resHeader.font = { bold: true };
        resHeader.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
        resHeader.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
        resHeader.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
        applyRowBorders(resHeader, 3);

        const resumoItems = [
          ['Restam (Meta 100%)', Number(painelCalculado.totalRestam.toFixed(2)), Number((painelCalculado.percRestam / 100).toFixed(4))],
          ['Meta 70%', Number(painelCalculado.meta70.toFixed(2)), 0.7],
          ['Atingido 70%', Number(painelCalculado.atingido70.toFixed(2)), Number((painelCalculado.percAtingido70 / 100).toFixed(4))],
          ['Restam 70%', Number(painelCalculado.restam70.toFixed(2)), Number((painelCalculado.percRestam70 / 100).toFixed(4))]
        ];
        resumoItems.forEach(item => {
          const rRow = wsAcomp.addRow(item);
          rRow.getCell(1).font = { bold: true };
          rRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
          rRow.getCell(2).numFmt = '#,##0.00';
          rRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
          rRow.getCell(3).numFmt = '0.00%';
          rRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
          applyRowBorders(rRow, 3);
        });
      }

      if (tipoOperacao === 'REFIN' && allData.length > 0) {
        const exportData = allData.map(m => ({
          numero_contrato: m.operacao || '-',
          tipo_operacao: 'Refin',
          cpf: m.cpf,
          nome: m.nome_cliente,
          vendedor: getVendedorDisplay(m.vendedor),
          contrato: Number((Number(m.contrato) || 0).toFixed(2)),
          restam: Number(m.restam ?? 0),
          coef: Number((Number(m.coef) || 0).toFixed(3)),
          parcela: Number((Number(m.parcela_valor) || 0).toFixed(2)),
          troco: Number((Number(m.troco) || 0).toFixed(2))
        }));

        const ws = workbook.addWorksheet('Metas');
        ws.columns = [
          { header: 'Contrato', key: 'numero_contrato', width: 14 },
          { header: 'Operação', key: 'tipo_operacao', width: 16 },
          { header: 'CPF/CNPJ', key: 'cpf', width: 18 },
          { header: 'Nome', key: 'nome', width: 34 },
          { header: 'Vendedor', key: 'vendedor', width: 24 },
          { header: 'Valor Contrato', key: 'contrato', width: 16 },
          { header: 'Restam', key: 'restam', width: 12 },
          { header: 'Coef', key: 'coef', width: 12 },
          { header: 'Parcela', key: 'parcela', width: 16 },
          { header: 'Troco', key: 'troco', width: 16 }
        ];

        const headerRow = ws.getRow(1);
        headerRow.font = { bold: true };
        headerRow.height = 20;
        for (let col = 1; col <= 10; col++) {
          const hCell = headerRow.getCell(col);
          hCell.alignment = { vertical: 'middle', horizontal: 'center' };
          hCell.border = thinBorder;
        }

        exportData.forEach(rowData => {
          const added = ws.addRow(rowData);
          added.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(4).alignment = { vertical: 'middle', horizontal: 'left' };
          added.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(6).numFmt = '#,##0.00';
          added.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(8).numFmt = '0.000';
          added.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(9).numFmt = '#,##0.00';
          added.getCell(9).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(10).numFmt = '#,##0.00';
          added.getCell(10).alignment = { vertical: 'middle', horizontal: 'center' };
          applyRowBorders(added, 10);
        });
      } else if (tipoOperacao === 'NOVO' && allData.length > 0) {
        const wsNovas = workbook.addWorksheet('Novas Vendas');
        wsNovas.columns = [
          { header: 'Contrato', key: 'numero_contrato', width: 14 },
          { header: 'Operação', key: 'tipo_operacao', width: 16 },
          { header: 'CPF/CNPJ', key: 'cpf', width: 18 },
          { header: 'Nome', key: 'nome', width: 34 },
          { header: 'Vendedor', key: 'vendedor', width: 24 },
          { header: 'Valor Contrato', key: 'contrato', width: 16 },
          { header: 'Parcela', key: 'parcela', width: 16 },
          { header: 'Data Venda', key: 'data_venda', width: 16 }
        ];

        const headerRow = wsNovas.getRow(1);
        headerRow.font = { bold: true };
        headerRow.height = 20;
        for (let col = 1; col <= 8; col++) {
          const hCell = headerRow.getCell(col);
          hCell.alignment = { vertical: 'middle', horizontal: 'center' };
          hCell.border = thinBorder;
        }

        allData.forEach((v: any) => {
          const added = wsNovas.addRow({
            numero_contrato: '-',
            tipo_operacao: v.tipo_venda || 'Nova Venda',
            cpf: v.cpf || '-',
            nome: v.nome_cliente || '-',
            vendedor: getVendedorDisplay(v.vendedor || '-'),
            contrato: Number((Number(v.contrato) || 0).toFixed(2)),
            parcela: Number((Number(v.parcela_valor) || 0).toFixed(2)),
            data_venda: v.data_importacao ? new Date(v.data_importacao).toLocaleDateString('pt-BR') : '-'
          });
          added.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(4).alignment = { vertical: 'middle', horizontal: 'left' };
          added.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(6).numFmt = '#,##0.00';
          added.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(7).numFmt = '#,##0.00';
          added.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
          added.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };
          applyRowBorders(added, 8);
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

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <>
      <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', width: '100%', minWidth: 0, maxWidth: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>Metas</h2>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.5rem' }}>Acompanhamento de contratos elegíveis para metas a partir da base de operações.</p>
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
          </div>
        </div>

        {/* Cards de Separação: Refin vs Nova Venda */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
          <div
            onClick={() => setTipoOperacao('REFIN')}
            className="card"
            style={{
              padding: '1.1rem 1.25rem',
              cursor: 'pointer',
              border: tipoOperacao === 'REFIN' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
              backgroundColor: tipoOperacao === 'REFIN' ? 'rgba(249, 115, 22, 0.04)' : undefined,
              transition: 'all 0.15s'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--color-text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>
              <span>Refin</span>
              <Target size={18} style={{ color: 'var(--color-primary)' }} />
            </div>
            <div style={{ fontSize: '1.45rem', fontWeight: 700, marginTop: '0.35rem', color: 'var(--color-text-primary)' }}>
              {loading ? '...' : resumoTiposCards.refinValor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
              {loading ? '...' : `${resumoTiposCards.refinQtd} contrato(s) de refinanciamento`}
            </div>
          </div>

          <div
            onClick={() => setTipoOperacao('NOVO')}
            className="card"
            style={{
              padding: '1.1rem 1.25rem',
              cursor: 'pointer',
              border: tipoOperacao === 'NOVO' ? '2px solid var(--color-success)' : '1px solid var(--color-border)',
              backgroundColor: tipoOperacao === 'NOVO' ? 'rgba(16, 185, 129, 0.04)' : undefined,
              transition: 'all 0.15s'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--color-text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>
              <span>Nova Venda</span>
              <CheckCircle2 size={18} style={{ color: 'var(--color-success)' }} />
            </div>
            <div style={{ fontSize: '1.45rem', fontWeight: 700, marginTop: '0.35rem', color: 'var(--color-success)' }}>
              {loading ? '...' : resumoTiposCards.novoValor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
              {loading ? '...' : `${resumoTiposCards.novoQtd} nova(s) venda(s) realizada(s) no período`}
            </div>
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
                    <style>{`
                      .painel-metas-table {
                        width: 100%;
                        border-collapse: collapse;
                      }
                      .painel-metas-table th,
                      .painel-metas-table td {
                        padding: 0.5rem 0.5rem !important;
                        font-size: 0.78rem !important;
                        white-space: nowrap;
                      }
                    `}</style>
                    <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                      <table className="table painel-metas-table">
                        <thead>
                          <tr>
                            <SortableTh label="Vendedor" field="vendedor" sortField={painelSortField} sortDirection={painelSortDir} onSort={handlePainelSort} align="left" />
                            <SortableTh label="Objetivo" field="objetivo" sortField={painelSortField} sortDirection={painelSortDir} onSort={handlePainelSort} align="right" />
                            <SortableTh label="Vendas" field="vendas" sortField={painelSortField} sortDirection={painelSortDir} onSort={handlePainelSort} align="right" />
                            <SortableTh label="Restam" field="restam" sortField={painelSortField} sortDirection={painelSortDir} onSort={handlePainelSort} align="right" />
                            <SortableTh label="Atingido" field="atingido" sortField={painelSortField} sortDirection={painelSortDir} onSort={handlePainelSort} align="center" width="160px" />
                            <SortableTh label="Objetivo Diário" field="objetivoDiario" sortField={painelSortField} sortDirection={painelSortDir} onSort={handlePainelSort} align="right" />
                          </tr>
                        </thead>
                        <tbody>
                          {painelCalculado.rows.map(r => (
                            <tr key={r.vendedor}>
                              <td style={{ fontWeight: 400 }}>{r.vendedor}</td>
                              <td style={{ textAlign: 'right' }}>
                                {r.objetivo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </td>
                              <td style={{ textAlign: 'right', color: 'var(--color-success)' }}>
                                {r.vendas.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </td>
                              <td style={{ textAlign: 'right', color: r.restam > 0 ? 'var(--color-danger)' : 'var(--color-success)' }}>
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
                                  <span style={{ minWidth: '52px', textAlign: 'right' }}>
                                    {r.atingido.toFixed(2).replace('.', ',')}%
                                  </span>
                                </div>
                              </td>
                              <td style={{ textAlign: 'right' }}>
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
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}>
                                <div style={{ flex: 1, minWidth: '60px' }} />
                                <span style={{ fontWeight: 700, minWidth: '52px', textAlign: 'right' }}>
                                  {painelCalculado.percAtingido.toFixed(2).replace('.', ',')}%
                                </span>
                              </div>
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
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', display: 'block' }}>Operação</label>
              <select
                value={tipoOperacao}
                onChange={e => { setTipoOperacao(e.target.value as 'REFIN' | 'NOVO'); setPage(0); }}
                style={{ width: '100%', padding: '0.5rem' }}
              >
                <option value="REFIN">Refin</option>
                <option value="NOVO">Nova Venda</option>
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

        {/* Table */}
        <div className="card">
          {loading ? (
            <div style={{ textAlign: 'center', padding: '4rem' }}>Carregando metas...</div>
          ) : metas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--color-text-muted)' }}>Nenhuma meta encontrada.</div>
          ) : (
            <>
              <style>{`
                .metas-list-table {
                  width: 100%;
                  table-layout: fixed;
                }
                .metas-list-table th,
                .metas-list-table td {
                  padding: 0.5rem 0.5rem !important;
                  font-size: 0.78rem !important;
                  white-space: nowrap;
                }
              `}</style>
              <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="table metas-list-table">
                  <thead>
                    <tr>
                      <SortableTh label="Contrato" field="operacao" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="7%" />
                      <SortableTh label="Vencimento" field="vencimento" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="9%" />
                      <SortableTh label="CPF" field="cpf" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="14%" />
                      <SortableTh label="Operação" field="tipo_venda" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} align="center" width="8%" />
                      <SortableTh label="Vendedor" field="vendedor" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="13%" />
                      <SortableTh label="Status CPF" field="cpf_valido" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="9%" />
                      <SortableTh label="Restam" field="restam" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} align="center" width="6%" />
                      <SortableTh label="Parcela" field="parcela_valor" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="9%" />
                      <SortableTh label="Saldo" field="saldo" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="9%" />
                      <SortableTh label="Importado em" field="data_importacao" sortField={metasSortField} sortDirection={metasSortDir} onSort={handleMetasSort} width="12%" />
                      <th style={{ width: '5%', textAlign: 'center' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metas.map((m) => (
                      <tr key={m.id}>
                        <td style={{ color: 'var(--color-primary)' }}>{m.operacao}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {m.vencimento
                            ? new Date(m.vencimento + 'T12:00:00').toLocaleDateString('pt-BR')
                            : 'Sem Data'}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.cpf}</span>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(m.cpf);
                                showAlert('Copiado', 'CPF copiado para a área de transferência!', 'success');
                              }}
                              style={{ background: 'transparent', border: 'none', padding: '0.15rem', cursor: 'pointer', color: 'var(--color-text-muted)', display: 'flex', flexShrink: 0 }}
                              title="Copiar CPF"
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </td>
                        <td style={{ textAlign: 'left', whiteSpace: 'nowrap', color: 'var(--color-info, #2563eb)' }}>
                          {m.tipo_venda}
                        </td>
                        <td
                          style={{
                            maxWidth: '150px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                          title={getVendedorDisplay(m.vendedor)}
                        >
                          {getVendedorDisplay(m.vendedor)}
                        </td>
                        <td style={{ color: m.cpf_valido ? 'var(--color-success)' : 'var(--color-danger)' }}>
                          {m.cpf_valido ? 'Válido' : 'Inválido'}
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 600 }}>{m.restam ?? 0}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(m.parcela_valor || 0)}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(m.saldo || 0)}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <Clock size={13} style={{ flexShrink: 0 }} />
                            <span>{new Date(m.data_importacao).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <Link
                            href={m.detailHref}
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
                itemLabel="vendas"
                onPageChange={setPage}
                showWhenSinglePage={total > 0}
                padding="1.5rem 0 0 0"
                marginTop="1.5rem"
              />
            </>
          )}
        </div>
      </div>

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

