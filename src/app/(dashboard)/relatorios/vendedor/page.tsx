'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import {
  Search,
  Filter,
  Download,
  User,
  CheckCircle2,
  Clock,
  FileText,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  BarChart3,
  Layers,
  AlertCircle,
  Target,
  Eye
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';
import { fetchMetasFromOperacoes } from '@/lib/metasFromOperacoes';
import { getCampaignPeriod } from '@/lib/campanha';

interface ContratoConfronto {
  operacao: string;
  tipo_venda: 'Refin' | 'Nova Venda' | 'Compra';
  cpf: string;
  nome_cliente: string;
  vendedor_original: string;
  vendedor_formatado: string;
  vendedor_codigo: string;
  convenio: string;
  empresa_credora: string;
  empresa_ativacao: string;
  conta_ativacao: string;
  valor_contrato: number;
  parcela_valor: number;
  qtd_parcelas: number;
  soma_parcelas: number;
  saldo_liquido: number;
  vencimento: string;
  vendido: boolean;
  inadimplente: boolean;
  venda_uuid?: string;
  venda_id?: string;
  data_venda?: string;
  status_venda?: string;
  valor_venda?: number;
  liquido_venda?: number;
}

interface ResumoVendedor {
  vendedor: string;
  total_contratos: number;
  vendidos: number;
  pendentes: number;
  perc_total_geral: number;
  perc_concluido: number;
  perc_pendente: number;
  valor_total: number;
  valor_pendente: number;
  saldo_parcelas_pendentes: number;
  valor_vendido: number;
  meta_cadastrada: number;
}

const PAGE_SIZE = 30;

export default function RelatorioVendedorPage() {
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [contratos, setContratos] = useState<ContratoConfronto[]>([]);
  const [novasVendas, setNovasVendas] = useState<ContratoConfronto[]>([]);
  const [tipoOperacao, setTipoOperacao] = useState<'REFIN' | 'NOVO'>('REFIN');
  const [vendedores, setVendedores] = useState<any[]>([]);
  const [userNivel, setUserNivel] = useState<string>('operacional');
  const [vendasCarteiraMap, setVendasCarteiraMap] = useState<Record<string, { qtd: number; valor: number }>>({});
  const [inadimplentesCpfs, setInadimplentesCpfs] = useState<Set<string>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Filters
  const [vendedorFilter, setVendedorFilter] = useState('todos');
  const [lockedVendedor, setLockedVendedor] = useState<string | null>(null);
  const [vendedorNomeSearch, setVendedorNomeSearch] = useState('');
  const [situacaoFilter, setSituacaoFilter] = useState<'pendentes' | 'vendidos' | 'todos'>('pendentes');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  type SortField =
    | 'situacao'
    | 'vendedor'
    | 'operacao'
    | 'tipo_venda'
    | 'cpf'
    | 'nome_cliente'
    | 'inadimplente'
    | 'valor_contrato'
    | 'parcela_valor'
    | 'qtd_parcelas'
    | 'soma_parcelas'
    | 'data_venda';
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setPage(0);
  };

  // Modal Alert
  const [modalAlert, setModalAlert] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type?: 'danger' | 'primary' | 'success';
    confirmText?: string;
  }>({
    isOpen: false,
    title: '',
    message: '',
    type: 'primary',
    confirmText: 'Entendi'
  });

  const parseNumeric = (val: any): number => {
    if (val === undefined || val === null || val === '') return 0;
    if (typeof val === 'number') return val;
    const str = String(val).trim();
    if (str.includes(',')) {
      return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
    }
    return parseFloat(str) || 0;
  };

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

  const carregarConfronto = useCallback(async () => {
    setLoading(true);
    try {
      // 0. Buscar perfil do usuário logado para checar vendedor vinculado
      let userNivel = 'admin';
      let userVendedorVinculado = '';
      let userConta = '';
      let userNome = '';

      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id) {
        const { data: profile } = await supabase
          .from('usuarios')
          .select('nivel, vendedor_vinculado, conta, nome')
          .eq('supabase_user_id', session.user.id)
          .single();

        if (profile) {
          userNivel = profile.nivel || 'operacional';
          setUserNivel(userNivel);
          userVendedorVinculado = profile.vendedor_vinculado || '';
          userConta = profile.conta || '';
          userNome = profile.nome || '';
        }
      }

      // 1. Buscar vendedores
      const { data: vData } = await supabase
        .schema(DB_SCHEMA)
        .from('vendedores')
        .select('id, codigo, nome, meta')
        .order('codigo', { ascending: true });

      const vendList = vData || [];
      setVendedores(vendList);

      const resolveVendedor = (rawVendedor: string) => {
        if (!rawVendedor) return { formatted: 'NÃO INFORMADO', codigo: '' };
        const clean = rawVendedor.trim().toUpperCase();
        const rawCode = clean.includes('-') ? clean.split('-')[0].trim() : clean;
        const found =
          vendList.find((v: any) => {
            const formatted = `${v.codigo} - ${v.nome}`.trim().toUpperCase();
            return (
              formatted === clean ||
              v.codigo.trim().toUpperCase() === rawCode ||
              v.nome.trim().toUpperCase() === clean
            );
          }) ||
          vendList.find((v: any) => clean.includes(v.nome.trim().toUpperCase()));
        if (found) {
          return { formatted: `${found.codigo} - ${found.nome}`, codigo: found.codigo };
        }
        return { formatted: clean, codigo: clean };
      };

      // 2. Buscar todas as metas (derivadas de operacoes + coeficientes), todas as vendas, contas, inadimplentes e campanha
      const [allMetas, allVendas, campRes, contasRes, allInadimplentes] = await Promise.all([
        fetchMetasFromOperacoes(),
        fetchAllRows(
          'vendas',
          'id, venda_id, cpf, codigo_operacao, contrato, operacao, corretor, carteira, valor, abat, status, created_at, empresa_ativacao, empresa_credora, conta_ativacao, grupo, parcela, saldo, clientes(nome)'
        ),
        supabase.schema(DB_SCHEMA).from('campanha_metas').select('data_inicial, data_final').eq('id', 1).maybeSingle(),
        supabase.schema(DB_SCHEMA).from('contas').select('grupo, conta_ativacao, empresa_ativacao, empresa_credora'),
        fetchAllRows('inadimplentes', 'cpf')
      ]);

      const inadSet = new Set<string>();
      (allInadimplentes || []).forEach((item: any) => {
        const rawCpf = String(item.cpf || '').replace(/\D/g, '');
        if (rawCpf) inadSet.add(rawCpf);
      });
      setInadimplentesCpfs(inadSet);

      const contasByGroupAndNum = new Map<string, { empresa_ativacao: string; empresa_credora: string }>();
      const contasByNum = new Map<string, { empresa_ativacao: string; empresa_credora: string }>();
      (contasRes.data || []).forEach((ct: any) => {
        const g = ct.grupo !== undefined && ct.grupo !== null ? String(ct.grupo).trim() : '';
        const cNum = ct.conta_ativacao !== undefined && ct.conta_ativacao !== null ? String(ct.conta_ativacao).trim() : '';
        const empAtiv = ct.empresa_ativacao ? String(ct.empresa_ativacao).trim() : '';
        const empCred = ct.empresa_credora ? String(ct.empresa_credora).trim() : '';
        if (cNum && (empAtiv || empCred)) {
          const info = { empresa_ativacao: empAtiv, empresa_credora: empCred };
          if (g) contasByGroupAndNum.set(`${g}::${cNum}`, info);
          if (!contasByNum.has(cNum)) contasByNum.set(cNum, info);
        }
      });

      const defaultPeriodo = getCampaignPeriod(new Date());
      const startYmd = campRes.data?.data_inicial || defaultPeriodo.startYmd;
      const endYmd = campRes.data?.data_final || defaultPeriodo.endYmd;
      const startTime = new Date(`${startYmd}T00:00:00`).getTime();
      const endTime = new Date(`${endYmd}T23:59:59.999`).getTime();

      const carteiraAgg: Record<string, { qtd: number; valor: number }> = {};
      allVendas.forEach((v: any) => {
        const isPago = v.status && String(v.status).trim().toLowerCase() === 'pago';
        const hasContrato = Boolean(
          (v.contrato && String(v.contrato).trim() !== '') ||
          (v.codigo_operacao && String(v.codigo_operacao).trim() !== '')
        );
        if (!isPago || !hasContrato || !v.carteira) return;

        if (v.created_at) {
          const t = new Date(v.created_at).getTime();
          if (t < startTime || t > endTime) return;
        }

        const cartResolved = resolveVendedor(String(v.carteira));
        const key = cartResolved.formatted;
        if (!carteiraAgg[key]) carteiraAgg[key] = { qtd: 0, valor: 0 };
        carteiraAgg[key].qtd += 1;
        carteiraAgg[key].valor += parseNumeric(v.valor);
      });
      setVendasCarteiraMap(carteiraAgg);

      // 3. Mapear vendas por número de operação/contrato (somente REFIN ou sem tipo definido)
      const vendasMap = new Map<string, any>();
      const novasVendasList: ContratoConfronto[] = [];

      allVendas.forEach((v: any) => {
        const opType = String(v.operacao || '').trim().toUpperCase();
        if (opType === 'NOVO' || opType === 'COMPRA') {
          const isPago = v.status && String(v.status).trim().toLowerCase() === 'pago';
          if (!isPago) return;
          if (v.created_at) {
            const t = new Date(v.created_at).getTime();
            if (t < startTime || t > endTime) return;
          }
          const vendResolved = resolveVendedor(v.carteira || v.corretor || '');
          const contaAtiv = v.conta_ativacao ? String(v.conta_ativacao).trim() : '';
          const grupoRaw = v.grupo !== undefined && v.grupo !== null ? String(v.grupo).trim() : '';
          const contaInfo =
            (grupoRaw && contaAtiv ? contasByGroupAndNum.get(`${grupoRaw}::${contaAtiv}`) : undefined) ||
            (contaAtiv ? contasByNum.get(contaAtiv) : undefined);
          const clienteRel = Array.isArray(v.clientes) ? v.clientes[0] : v.clientes;
          const rawCpf = String(v.cpf || '').replace(/\D/g, '');
          const tipoLabel: 'Nova Venda' | 'Compra' = opType === 'COMPRA' ? 'Compra' : 'Nova Venda';

          novasVendasList.push({
            operacao: '-',
            tipo_venda: tipoLabel,
            cpf: v.cpf || '-',
            nome_cliente: clienteRel?.nome || '-',
            vendedor_original: v.carteira || v.corretor || '-',
            vendedor_formatado: vendResolved.formatted,
            vendedor_codigo: vendResolved.codigo,
            convenio: '-',
            empresa_credora: (v.empresa_credora ? String(v.empresa_credora).trim() : '') || contaInfo?.empresa_credora || '-',
            empresa_ativacao: (v.empresa_ativacao ? String(v.empresa_ativacao).trim() : '') || contaInfo?.empresa_ativacao || '-',
            conta_ativacao: contaAtiv || '-',
            valor_contrato: parseNumeric(v.valor),
            parcela_valor: parseNumeric(v.parcela),
            qtd_parcelas: 0,
            soma_parcelas: parseNumeric(v.saldo),
            saldo_liquido: parseNumeric(v.abat || v.valor),
            vencimento: '',
            vendido: true,
            inadimplente: Boolean(rawCpf && inadSet.has(rawCpf)),
            venda_uuid: v.id || undefined,
            venda_id: v.venda_id || undefined,
            data_venda: v.created_at || undefined,
            status_venda: v.status || undefined,
            valor_venda: parseNumeric(v.valor),
            liquido_venda: parseNumeric(v.abat)
          });
          return;
        }

        const codOp = v.codigo_operacao ? String(v.codigo_operacao).trim() : '';
        const numContrato = v.contrato ? String(v.contrato).trim() : '';
        if (codOp) vendasMap.set(codOp, v);
        if (numContrato && !vendasMap.has(numContrato)) vendasMap.set(numContrato, v);
      });

      novasVendasList.sort((a, b) => {
        const cmpVend = a.vendedor_formatado.localeCompare(b.vendedor_formatado);
        if (cmpVend !== 0) return cmpVend;
        return Number(b.operacao) - Number(a.operacao);
      });

      // 4. Construir lista confrontada (1 registro por operação em metas)
      const resultado: ContratoConfronto[] = [];

      allMetas.forEach((m: any) => {
        if (!m.operacao) return;
        const opKey = String(m.operacao).trim();
        const vendResolved = resolveVendedor(m.vendedor || '');

        const qtdParcelas = Number(m.restam) || 0;
        const somaParcelas = parseNumeric(m.saldo);
        const saldoLiquido = parseNumeric(m.saldo_liquido ?? m.saldo);
        const valorContrato = parseNumeric(m.contrato);
        const parcelaValor = parseNumeric(m.parcela_valor);
        const vendaMatch = vendasMap.get(opKey);

        const contaAtiv =
          m.codigo_cobranca !== null && m.codigo_cobranca !== undefined && String(m.codigo_cobranca).trim() !== ''
            ? String(m.codigo_cobranca).trim()
            : (vendaMatch?.conta_ativacao ? String(vendaMatch.conta_ativacao).trim() : '');
        const grupoRaw = m.grupo ? String(m.grupo).trim() : (vendaMatch?.grupo !== undefined && vendaMatch?.grupo !== null ? String(vendaMatch.grupo).trim() : '');
        const contaInfo =
          (grupoRaw && contaAtiv ? contasByGroupAndNum.get(`${grupoRaw}::${contaAtiv}`) : undefined) ||
          (contaAtiv ? contasByNum.get(contaAtiv) : undefined);
        const empresaAtiv =
          contaInfo?.empresa_ativacao ||
          (vendaMatch?.empresa_ativacao ? String(vendaMatch.empresa_ativacao).trim() : '') ||
          '-';
        const empresaCred =
          contaInfo?.empresa_credora ||
          (vendaMatch?.empresa_credora ? String(vendaMatch.empresa_credora).trim() : '') ||
          '-';

        const rawCpfMeta = String(m.cpf || '').replace(/\D/g, '');
        const isInadimplente = Boolean(rawCpfMeta && inadSet.has(rawCpfMeta));

        resultado.push({
          operacao: opKey,
          tipo_venda: 'Refin',
          cpf: m.cpf || '-',
          nome_cliente: m.nome_cliente || '-',
          vendedor_original: m.vendedor || '-',
          vendedor_formatado: vendResolved.formatted,
          vendedor_codigo: vendResolved.codigo,
          convenio: m.cod_fundo ? String(m.cod_fundo).trim() : (m.convenio ? String(m.convenio).trim() : '-'),
          empresa_credora: empresaCred,
          empresa_ativacao: empresaAtiv,
          conta_ativacao: contaAtiv || '-',
          valor_contrato: valorContrato,
          parcela_valor: parcelaValor,
          qtd_parcelas: qtdParcelas,
          soma_parcelas: somaParcelas,
          saldo_liquido: saldoLiquido,
          vencimento: m.vencimento || '',
          vendido: !!vendaMatch,
          inadimplente: isInadimplente,
          venda_uuid: vendaMatch?.id || undefined,
          venda_id: vendaMatch?.venda_id || undefined,
          data_venda: vendaMatch?.created_at || undefined,
          status_venda: vendaMatch?.status || undefined,
          valor_venda: vendaMatch ? parseNumeric(vendaMatch.valor) : undefined,
          liquido_venda: vendaMatch ? parseNumeric(vendaMatch.abat) : undefined
        });
      });

      // Ordenar por vendedor e depois por operação
      resultado.sort((a, b) => {
        const cmpVend = a.vendedor_formatado.localeCompare(b.vendedor_formatado);
        if (cmpVend !== 0) return cmpVend;
        return Number(b.operacao) - Number(a.operacao);
      });

      // Filtrar pelo vendedor vinculado caso o usuário seja financeiro, vendedor ou operacional
      let resultadoFinal = resultado;
      let novasVendasFinal = novasVendasList;
      if (userNivel === 'financeiro' || userNivel === 'vendedor') {
        if (userVendedorVinculado && userVendedorVinculado.trim() !== '') {
          const codTarget = userVendedorVinculado.trim().toUpperCase();
          const vendObj = vendList.find((v: any) => v.codigo.trim().toUpperCase() === codTarget);
          const formattedTarget = vendObj ? `${vendObj.codigo} - ${vendObj.nome}` : codTarget;
          setLockedVendedor(formattedTarget);
          setVendedorFilter(formattedTarget);
          resultadoFinal = resultado.filter(
            item => item.vendedor_codigo.trim().toUpperCase() === codTarget
          );
          novasVendasFinal = novasVendasList.filter(
            item => item.vendedor_codigo.trim().toUpperCase() === codTarget
          );
        } else {
          setLockedVendedor(null);
          resultadoFinal = [];
          novasVendasFinal = [];
          setModalAlert({
            isOpen: true,
            title: 'Vendedor não vinculado',
            message: 'Falta vincular um vendedor ao seu usuário. Solicite ao administrador que realize o vínculo no cadastro de usuários.',
            type: 'danger'
          });
        }
      } else if (userNivel !== 'admin') {
        if (userVendedorVinculado && userVendedorVinculado.trim() !== '') {
          const codTarget = userVendedorVinculado.trim().toUpperCase();
          const vendObj = vendList.find((v: any) => v.codigo.trim().toUpperCase() === codTarget);
          const formattedTarget = vendObj ? `${vendObj.codigo} - ${vendObj.nome}` : codTarget;
          setLockedVendedor(formattedTarget);
          setVendedorFilter(formattedTarget);
          resultadoFinal = resultado.filter(
            item => item.vendedor_codigo.trim().toUpperCase() === codTarget
          );
          novasVendasFinal = novasVendasList.filter(
            item => item.vendedor_codigo.trim().toUpperCase() === codTarget
          );
        } else {
          setLockedVendedor(null);
        }
      } else {
        setLockedVendedor(null);
      }

      setContratos(resultadoFinal);
      setNovasVendas(novasVendasFinal);
    } catch (err: any) {
      console.error('Erro ao confrontar operações e vendas:', err);
      setModalAlert({
        isOpen: true,
        title: 'Erro ao carregar relatório',
        message: err.message || 'Não foi possível carregar os dados de confronto.'
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    carregarConfronto();
  }, [carregarConfronto]);

  const activeContratos = useMemo(() => {
    return tipoOperacao === 'NOVO' ? novasVendas : contratos;
  }, [tipoOperacao, novasVendas, contratos]);

  const resumoTiposCards = useMemo(() => {
    const elegiveisRefin = contratos.filter(c => !c.inadimplente);
    const refinQtd = elegiveisRefin.length;
    const refinValor = elegiveisRefin.reduce((acc, c) => acc + c.valor_contrato, 0);
    const novoQtd = novasVendas.length;
    const novoValor = novasVendas.reduce((acc, c) => acc + c.valor_contrato, 0);
    return { refinQtd, refinValor, novoQtd, novoValor };
  }, [contratos, novasVendas]);

  // Lista única de vendedores presentes nas operações
  const vendedoresUnicos = useMemo(() => {
    const sets = new Set<string>();
    if (lockedVendedor) sets.add(lockedVendedor);
    activeContratos.forEach(c => {
      if (c.vendedor_formatado) sets.add(c.vendedor_formatado);
    });
    return Array.from(sets).sort((a, b) => a.localeCompare(b));
  }, [activeContratos, lockedVendedor]);

  // Filtragem principal (sem o filtro de situação para calcular os cards de resumo do vendedor selecionado)
  const contratosBaseFiltrados = useMemo(() => {
    return activeContratos.filter(c => {
      if (vendedorFilter !== 'todos' && c.vendedor_formatado !== vendedorFilter) return false;
      if (vendedorNomeSearch.trim() && !c.vendedor_formatado.toLowerCase().includes(vendedorNomeSearch.trim().toLowerCase())) return false;
      if (search.trim()) {
        const term = search.trim().toLowerCase();
        const matchOp = c.operacao.toLowerCase().includes(term);
        const matchCpf = c.cpf.toLowerCase().includes(term) || c.cpf.replace(/\D/g, '').includes(term);
        const matchNome = c.nome_cliente.toLowerCase().includes(term);
        const matchConv = c.convenio.toLowerCase().includes(term);
        if (!matchOp && !matchCpf && !matchNome && !matchConv) return false;
      }
      return true;
    });
  }, [activeContratos, vendedorFilter, vendedorNomeSearch, search]);

  // Totais gerais dos cards (desconsidera CPFs inadimplentes para os valores de meta)
  const kpis = useMemo(() => {
    const elegiveisMeta = contratosBaseFiltrados.filter(c => !c.inadimplente);
    const total = elegiveisMeta.length;
    const vendidos = elegiveisMeta.filter(c => c.vendido).length;
    const pendentes = total - vendidos;
    const percVendido = total > 0 ? (vendidos / total) * 100 : 0;
    const somaVendido = elegiveisMeta
      .filter(c => c.vendido)
      .reduce((acc, c) => acc + c.valor_contrato, 0);
    const somaSaldoPendente = elegiveisMeta
      .filter(c => !c.vendido)
      .reduce((acc, c) => acc + c.soma_parcelas, 0);

    return { total, vendidos, pendentes, percVendido, somaVendido, somaSaldoPendente };
  }, [contratosBaseFiltrados]);

  // Resumo agrupado por Vendedor (desconsidera CPFs inadimplentes para os valores de meta)
  const resumoPorVendedor = useMemo<ResumoVendedor[]>(() => {
    const map = new Map<string, ResumoVendedor>();
    let totalGeralContratos = 0;

    const getMetaCadastrada = (vendedorCod: string, vendedorFormatado: string) => {
      const codUpper = (vendedorCod || '').trim().toUpperCase();
      const fmtUpper = (vendedorFormatado || '').trim().toUpperCase();
      const found = vendedores.find((v: any) => {
        const vCod = String(v.codigo || '').trim().toUpperCase();
        const vFmt = `${v.codigo} - ${v.nome}`.trim().toUpperCase();
        return (codUpper && vCod === codUpper) || vFmt === fmtUpper;
      });
      return found ? (Number(found.meta) || 0) : 0;
    };

    activeContratos.forEach(c => {
      if (c.inadimplente) return;
      totalGeralContratos += 1;
      const key = c.vendedor_formatado;
      if (!map.has(key)) {
        map.set(key, {
          vendedor: key,
          total_contratos: 0,
          vendidos: 0,
          pendentes: 0,
          perc_total_geral: 0,
          perc_concluido: 0,
          perc_pendente: 0,
          valor_total: 0,
          valor_pendente: 0,
          saldo_parcelas_pendentes: 0,
          valor_vendido: 0,
          meta_cadastrada: getMetaCadastrada(c.vendedor_codigo, key)
        });
      }
      const item = map.get(key)!;
      item.total_contratos += 1;
      item.valor_total += c.valor_contrato;
      if (c.vendido) {
        item.vendidos += 1;
        item.valor_vendido += c.valor_contrato;
      } else {
        item.pendentes += 1;
        item.valor_pendente += c.valor_contrato;
        item.saldo_parcelas_pendentes += c.soma_parcelas;
      }
    });

    const list = Array.from(map.values()).map(item => ({
      ...item,
      perc_total_geral: totalGeralContratos > 0 ? (item.total_contratos / totalGeralContratos) * 100 : 0,
      perc_concluido: item.total_contratos > 0 ? (item.vendidos / item.total_contratos) * 100 : 0,
      perc_pendente: item.total_contratos > 0 ? (item.pendentes / item.total_contratos) * 100 : 0
    }));

    const filteredList = vendedorNomeSearch.trim()
      ? list.filter(item => item.vendedor.toLowerCase().includes(vendedorNomeSearch.trim().toLowerCase()))
      : list;

    return filteredList.sort((a, b) => a.vendedor.localeCompare(b.vendedor));
  }, [activeContratos, vendedorNomeSearch, vendedores]);

  // Lista final aplicando o filtro de Situação (Falta Vender / Já Vendidos / Todos) e ordenação
  const contratosExibidos = useMemo(() => {
    const filtered = contratosBaseFiltrados.filter(c => {
      if (situacaoFilter === 'pendentes') {
        if (c.vendido) return false;
        const rawCpf = String(c.cpf || '').replace(/\D/g, '');
        if (rawCpf && inadimplentesCpfs.has(rawCpf)) return false;
        return true;
      }
      if (situacaoFilter === 'vendidos') return c.vendido;
      return true;
    });

    if (!sortField) return filtered;

    const dir = sortDirection === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortField) {
        case 'situacao':
          return ((a.vendido ? 1 : 0) - (b.vendido ? 1 : 0)) * dir;
        case 'vendedor':
          return a.vendedor_formatado.localeCompare(b.vendedor_formatado, 'pt-BR') * dir;
        case 'operacao':
          return (Number(a.operacao) - Number(b.operacao)) * dir;
        case 'tipo_venda':
          return a.tipo_venda.localeCompare(b.tipo_venda, 'pt-BR') * dir;
        case 'cpf':
          return a.cpf.localeCompare(b.cpf) * dir;
        case 'nome_cliente':
          return a.nome_cliente.localeCompare(b.nome_cliente, 'pt-BR') * dir;
        case 'inadimplente':
          return ((a.inadimplente ? 1 : 0) - (b.inadimplente ? 1 : 0)) * dir;
        case 'valor_contrato':
          return (a.valor_contrato - b.valor_contrato) * dir;
        case 'parcela_valor':
          return (a.parcela_valor - b.parcela_valor) * dir;
        case 'qtd_parcelas':
          return (a.qtd_parcelas - b.qtd_parcelas) * dir;
        case 'soma_parcelas':
          return (a.soma_parcelas - b.soma_parcelas) * dir;
        case 'data_venda': {
          const ta = a.data_venda ? new Date(a.data_venda).getTime() : 0;
          const tb = b.data_venda ? new Date(b.data_venda).getTime() : 0;
          return (ta - tb) * dir;
        }
        default:
          return 0;
      }
    });
  }, [contratosBaseFiltrados, situacaoFilter, sortField, sortDirection, inadimplentesCpfs]);

  // Resetar página quando filtros mudam
  useEffect(() => {
    setPage(0);
  }, [vendedorFilter, vendedorNomeSearch, situacaoFilter, search, tipoOperacao]);

  const paginatedContratos = useMemo(() => {
    const start = page * PAGE_SIZE;
    return contratosExibidos.slice(start, start + PAGE_SIZE);
  }, [contratosExibidos, page]);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
    setModalAlert({
      isOpen: true,
      title: 'Copiado',
      message: 'CPF copiado para a área de transferência!',
      type: 'success',
      confirmText: 'OK'
    });
  };

  // Exportação para Excel
  const handleExportExcel = async () => {
    if (contratosExibidos.length === 0) {
      setModalAlert({
        isOpen: true,
        title: 'Atenção',
        message: 'Não há registros nos filtros atuais para exportar.'
      });
      return;
    }

    setExporting(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();

      const thinBorder = {
        top: { style: 'thin' as const, color: { argb: 'FF334155' } },
        left: { style: 'thin' as const, color: { argb: 'FF334155' } },
        bottom: { style: 'thin' as const, color: { argb: 'FF334155' } },
        right: { style: 'thin' as const, color: { argb: 'FF334155' } }
      };

      const applyRowBorders = (row: any) => {
        row.eachCell({ includeEmpty: true }, (cell: any) => {
          cell.border = thinBorder;
        });
      };

      // ABA 1: Resumo por Vendedor (somente para nível Admin)
      if (userNivel.toLowerCase() === 'admin') {
        const wsResumo = workbook.addWorksheet('Resumo por Vendedor');
        wsResumo.columns = [
          { header: 'Vendedor', key: 'vendedor', width: 28 },
          { header: 'Total de Contratos', key: 'total', width: 20 },
          { header: 'Já Vendidos', key: 'vendidos', width: 16 },
          { header: 'Falta Vender (Pendentes)', key: 'pendentes', width: 24 },
          { header: '% Atingido', key: 'perc', width: 15 },
          { header: 'Saldo Parcelas Pendentes (R$)', key: 'saldo_pendente', width: 28 }
        ];

        const headerResumo = wsResumo.getRow(1);
        headerResumo.font = { bold: true };
        headerResumo.alignment = { vertical: 'middle', horizontal: 'center' };
        applyRowBorders(headerResumo);

        resumoPorVendedor.forEach(r => {
          const row = wsResumo.addRow({
            vendedor: r.vendedor,
            total: r.total_contratos,
            vendidos: r.vendidos,
            pendentes: r.pendentes,
            perc: `${r.perc_concluido.toFixed(1).replace('.', ',')}%`,
            saldo_pendente: r.saldo_parcelas_pendentes
          });
          row.getCell(2).alignment = { horizontal: 'center' };
          row.getCell(3).alignment = { horizontal: 'center' };
          row.getCell(4).alignment = { horizontal: 'center' };
          row.getCell(5).alignment = { horizontal: 'center' };
          row.getCell(6).numFmt = '#,##0.00';
          row.getCell(6).alignment = { horizontal: 'center' };
          applyRowBorders(row);
        });
      }

      // ABA 2: Contratos Detalhados (Confronto)
      const abaTitulo =
        situacaoFilter === 'pendentes'
          ? 'Falta Vender'
          : situacaoFilter === 'vendidos'
            ? 'Contratos Vendidos'
            : 'Todos os Contratos';

      const wsDetalhe = workbook.addWorksheet(abaTitulo);
      wsDetalhe.columns = [
        { header: 'Situação', key: 'situacao', width: 18 },
        { header: 'Vendedor', key: 'vendedor', width: 24 },
        { header: 'Contrato', key: 'operacao', width: 16 },
        { header: 'Operação', key: 'tipo_venda', width: 16 },
        { header: 'CPF', key: 'cpf', width: 18 },
        { header: 'Nome do Cliente', key: 'nome_cliente', width: 34 },
        { header: 'Empresa Credora', key: 'empresa_credora', width: 34 },
        { header: 'Valor Contrato (R$)', key: 'valor_contrato', width: 20 },
        { header: 'Valor Parcela (R$)', key: 'parcela_valor', width: 18 },
        { header: 'Restam (Parcelas)', key: 'qtd_parcelas', width: 18 },
        { header: 'Saldo (R$)', key: 'soma_parcelas', width: 20 },
        { header: 'Troco', key: 'troco', width: 20 }
      ];

      const headerDet = wsDetalhe.getRow(1);
      headerDet.font = { bold: true };
      headerDet.alignment = { vertical: 'middle', horizontal: 'center' };
      applyRowBorders(headerDet);

      const contratosOrdenados = [...contratosExibidos].sort((a, b) =>
        (a.nome_cliente || '').localeCompare(b.nome_cliente || '', 'pt-BR')
      );

      contratosOrdenados.forEach((c, idx) => {
        const excelRowNum = idx + 2;
        const saldoParaTroco = situacaoFilter === 'pendentes' ? c.saldo_liquido : c.soma_parcelas;
        const trocoVal = Number((c.valor_contrato - saldoParaTroco).toFixed(2));
        const row = wsDetalhe.addRow({
          situacao: c.vendido ? 'VENDIDO' : 'FALTA VENDER',
          vendedor: c.vendedor_formatado,
          operacao: c.operacao,
          tipo_venda: c.tipo_venda,
          cpf: c.cpf,
          nome_cliente: c.nome_cliente,
          empresa_credora: c.empresa_credora === '-' ? '' : c.empresa_credora,
          valor_contrato: c.valor_contrato,
          parcela_valor: c.parcela_valor,
          qtd_parcelas: c.qtd_parcelas,
          soma_parcelas: saldoParaTroco,
          troco: { formula: `H${excelRowNum}-K${excelRowNum}`, result: trocoVal }
        });

        row.getCell(1).alignment = { horizontal: 'center' };
        row.getCell(2).alignment = { horizontal: 'center' };
        row.getCell(3).alignment = { horizontal: 'center' };
        row.getCell(4).alignment = { horizontal: 'center' };
        row.getCell(5).alignment = { horizontal: 'center' };
        row.getCell(7).alignment = { horizontal: 'center' };
        row.getCell(8).numFmt = '#,##0.00';
        row.getCell(8).alignment = { horizontal: 'center' };
        row.getCell(9).numFmt = '#,##0.00';
        row.getCell(9).alignment = { horizontal: 'center' };
        row.getCell(10).alignment = { horizontal: 'center' };
        row.getCell(11).numFmt = '#,##0.00';
        row.getCell(11).alignment = { horizontal: 'center' };
        row.getCell(12).numFmt = '#,##0.00';
        row.getCell(12).alignment = { horizontal: 'center' };
        applyRowBorders(row);
      });

      // Linha de somatória dos contratos
      const lastDataRow = wsDetalhe.rowCount;
      const totalRow = wsDetalhe.addRow({
        situacao: 'TOTAL',
        vendedor: '',
        operacao: `${contratosOrdenados.length} contrato(s)`,
        tipo_venda: '',
        cpf: '',
        nome_cliente: '',
        empresa_credora: '',
        valor_contrato: lastDataRow >= 2 ? { formula: `SUM(H2:H${lastDataRow})` } : 0,
        parcela_valor: lastDataRow >= 2 ? { formula: `SUM(I2:I${lastDataRow})` } : 0,
        qtd_parcelas: lastDataRow >= 2 ? { formula: `SUM(J2:J${lastDataRow})` } : 0,
        soma_parcelas: lastDataRow >= 2 ? { formula: `SUM(K2:K${lastDataRow})` } : 0,
        troco: lastDataRow >= 2 ? { formula: `SUM(L2:L${lastDataRow})` } : 0
      });
      totalRow.font = { bold: true };
      totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' }
        };
        if (colNumber === 1 || colNumber === 2 || colNumber === 3 || colNumber === 4 || colNumber >= 8) {
          cell.alignment = { horizontal: 'center' };
        }
        if (colNumber === 8 || colNumber === 9 || colNumber === 11 || colNumber === 12) {
          cell.numFmt = '#,##0.00';
        }
      });
      applyRowBorders(totalRow);

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `Confronto_Vendedor_Metas_${dateStr}.xlsx`;

      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err: any) {
      console.error('Erro ao exportar planilha:', err);
      setModalAlert({
        isOpen: true,
        title: 'Erro na Exportação',
        message: 'Não foi possível gerar o arquivo Excel.'
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <ConfirmModal
        isOpen={modalAlert.isOpen}
        title={modalAlert.title}
        message={modalAlert.message}
        confirmType={modalAlert.type || 'primary'}
        onConfirm={() => setModalAlert(prev => ({ ...prev, isOpen: false }))}
        confirmText={modalAlert.confirmText || 'Entendi'}
      />

      <div className="animate-fade-in" style={{ width: '100%', maxWidth: '1400px', margin: '0 auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              Relatório por Vendedor (Metas × Vendas)
            </h2>
            <p style={{ color: 'var(--color-text-muted)', margin: '0.25rem 0 0 0', fontSize: '0.9rem' }}>
              Acompanhe os contratos importados em Metas e identifique o que ainda falta vender por vendedor.
            </p>
          </div>

          <button
            onClick={handleExportExcel}
            disabled={loading || exporting || contratosExibidos.length === 0}
            className="btn btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
          >
            <Download size={18} />
            {exporting ? 'Exportando...' : 'Exportar Excel'}
          </button>
        </div>

        {/* Cards de Separação: Refin vs Nova Venda */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
          <div
            onClick={() => {
              setTipoOperacao('REFIN');
              if (situacaoFilter === 'todos') setSituacaoFilter('pendentes');
            }}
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
            onClick={() => {
              setTipoOperacao('NOVO');
              if (situacaoFilter === 'pendentes') setSituacaoFilter('todos');
            }}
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

        {/* KPI Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
          {tipoOperacao === 'REFIN' && (
            <div
              onClick={() => setSituacaoFilter('todos')}
              className="card"
              style={{
                padding: '1.1rem 1.25rem',
                cursor: 'pointer',
                border: situacaoFilter === 'todos' ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                transition: 'all 0.15s'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--color-text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>
                <span>Total de Contratos</span>
                <Layers size={18} style={{ color: 'var(--color-primary)' }} />
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: 700, marginTop: '0.35rem' }}>
                {loading ? '...' : kpis.total}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
                Contratos únicos na base de metas
              </div>
            </div>
          )}

          <div
            onClick={() => setSituacaoFilter('vendidos')}
            className="card"
            style={{
              padding: '1.1rem 1.25rem',
              cursor: 'pointer',
              border: situacaoFilter === 'vendidos' ? '2px solid var(--color-success)' : '1px solid var(--color-border)',
              transition: 'all 0.15s'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--color-text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>
              <span>Vendidos</span>
              <CheckCircle2 size={18} style={{ color: 'var(--color-success)' }} />
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 700, marginTop: '0.35rem', color: 'var(--color-success)' }}>
              {loading ? '...' : kpis.vendidos}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
              {tipoOperacao === 'NOVO' ? (
                <>Total vendido: <strong>R$ {kpis.somaVendido.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></>
              ) : (
                <>Conversão: <strong>{kpis.percVendido.toFixed(1).replace('.', ',')}%</strong> concluído</>
              )}
            </div>
          </div>

          {tipoOperacao === 'REFIN' && (
            <div
              onClick={() => setSituacaoFilter('pendentes')}
              className="card"
              style={{
                padding: '1.1rem 1.25rem',
                cursor: 'pointer',
                border: situacaoFilter === 'pendentes' ? '2px solid var(--color-warning)' : '1px solid var(--color-border)',
                transition: 'all 0.15s'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--color-text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>
                <span>Pendentes</span>
                <Clock size={18} style={{ color: 'var(--color-warning)' }} />
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: 700, marginTop: '0.35rem', color: 'var(--color-warning)' }}>
                {loading ? '...' : kpis.pendentes}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
                Saldo em parcelas: <strong>R$ {kpis.somaSaldoPendente.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
              </div>
            </div>
          )}
        </div>

        {/* Filtro do Nome do Vendedor (Fora e antes do Quadro de Resumo) */}
        <div className="card" style={{ marginBottom: '1rem', padding: '0.85rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Search size={18} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          <input
            type="text"
            placeholder="Filtrar nome do vendedor..."
            value={vendedorNomeSearch}
            onChange={e => setVendedorNomeSearch(e.target.value)}
            style={{ width: '100%', border: 'none', background: 'transparent', outline: 'none', color: 'var(--color-text-main)', padding: '0.15rem 0' }}
          />
          {vendedorNomeSearch.trim() !== '' && (
            <button
              type="button"
              onClick={() => setVendedorNomeSearch('')}
              className="btn btn-secondary"
              style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem', flexShrink: 0 }}
            >
              Limpar
            </button>
          )}
        </div>

        {/* Vendas / Resumo por Vendedor (Layout com 3 Barras de Progresso igual ao Dashboard) */}
        <div className="card" style={{ marginBottom: '1.5rem', padding: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem', fontSize: '1rem', margin: 0 }}>
                <Target size={18} style={{ color: 'var(--color-primary)' }} /> Vendas por Vendedor (Metas × Vendas)
              </h3>
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem', margin: '0.2rem 0 0 0' }}>
                Acompanhamento de contratos totais, vendas realizadas e contratos pendentes por vendedor. Clique em um vendedor para filtrar a tabela abaixo.
              </p>
            </div>
            {vendedorFilter !== 'todos' && !lockedVendedor && (
              <button
                onClick={() => setVendedorFilter('todos')}
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
              >
                Exibir Todos os Vendedores
              </button>
            )}
          </div>

          {!loading && resumoPorVendedor.length === 0 && (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>
              Nenhum vendedor encontrado com o filtro informado.
            </div>
          )}

          {!loading && resumoPorVendedor.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {resumoPorVendedor.map((r, idx) => {
                const isSelected = vendedorFilter === r.vendedor;
                const percTotal = Math.min(100, Math.max(0, r.perc_total_geral));
                const percVendas = Math.min(100, Math.max(0, r.perc_concluido));
                const percFaltam = Math.min(100, Math.max(0, r.perc_pendente));

                return (
                  <div
                    key={r.vendedor}
                    onClick={() => {
                      if (!lockedVendedor) {
                        setVendedorFilter(isSelected ? 'todos' : r.vendedor);
                      }
                    }}
                    style={{
                      cursor: lockedVendedor ? 'default' : 'pointer',
                      padding: '0.75rem 0.85rem',
                      borderRadius: '8px',
                      borderBottom: idx < resumoPorVendedor.length - 1 && !isSelected ? '1px solid var(--color-border)' : undefined,
                      border: isSelected ? '1.5px solid var(--color-primary)' : undefined,
                      backgroundColor: isSelected ? 'rgba(79, 70, 229, 0.08)' : 'transparent',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                      <div style={{ fontSize: '0.9rem', fontWeight: 700, color: isSelected ? 'var(--color-primary)' : 'var(--color-text-main)' }}>
                        {r.vendedor}
                      </div>
                      {isSelected && (
                        <span
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            padding: '0.15rem 0.55rem',
                            borderRadius: '9999px',
                            backgroundColor: 'rgba(99, 102, 241, 0.16)',
                            border: '1px solid rgba(99, 102, 241, 0.4)',
                            color: 'var(--color-primary)'
                          }}
                        >
                          Filtro ativo
                        </span>
                      )}
                    </div>

                    {tipoOperacao === 'NOVO' ? (
                      (() => {
                        const metaCad = r.meta_cadastrada || 0;
                        const percMeta = metaCad > 0 ? Math.min(100, Math.max(0, (r.valor_vendido / metaCad) * 100)) : 0;
                        const restamValor = Math.max(metaCad - r.valor_vendido, 0);
                        const percRestamMeta = metaCad > 0 ? Math.min(100, Math.max(0, (restamValor / metaCad) * 100)) : 0;
                        return (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.5rem', alignItems: 'start' }}>
                            {/* Barra 1: Vendas Realizadas */}
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                                <span>Vendas (Realizadas): <strong style={{ color: 'var(--color-success)' }}>{r.vendidos}</strong></span>
                                <span>Vendido: <strong style={{ color: 'var(--color-success)' }}>R$ {r.valor_vendido.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                                  <div style={{ width: `${percMeta}%`, height: '100%', backgroundColor: 'var(--color-success)', borderRadius: '3px', transition: 'width 1s ease' }} />
                                </div>
                                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-success)', minWidth: '40px', textAlign: 'right' }}>
                                  {percMeta.toFixed(0)}%
                                </span>
                              </div>
                              <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
                                Participação nas novas vendas: <strong>{r.perc_total_geral.toFixed(1).replace('.', ',')}%</strong>
                              </div>
                            </div>

                            {/* Barra 2: Meta Cadastrada */}
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                                <span>Meta Cadastrada: <strong style={{ color: 'var(--color-text-main)' }}>R$ {metaCad.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                                <span>Restam: <strong style={{ color: restamValor > 0 ? 'var(--color-warning)' : 'var(--color-success)' }}>R$ {restamValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                                  <div style={{ width: `${percRestamMeta}%`, height: '100%', backgroundColor: 'var(--color-warning)', borderRadius: '3px', transition: 'width 1s ease' }} />
                                </div>
                                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-warning)', minWidth: '40px', textAlign: 'right' }}>
                                  {percRestamMeta.toFixed(0)}%
                                </span>
                              </div>
                              <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
                                Atingido da meta: <strong>{metaCad > 0 ? ((r.valor_vendido / metaCad) * 100).toFixed(1).replace('.', ',') : '0,0'}%</strong>
                              </div>
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.5rem', alignItems: 'start' }}>
                        {/* Barra 1: Total */}
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                            <span>Total (Metas): <strong style={{ color: 'var(--color-text-main)' }}>{r.total_contratos}</strong></span>
                            <span>Soma: <strong style={{ color: 'var(--color-text-main)' }}>R$ {r.valor_total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ width: `${percTotal}%`, height: '100%', backgroundColor: 'var(--color-primary)', borderRadius: '3px', transition: 'width 1s ease' }} />
                            </div>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-primary)', minWidth: '40px', textAlign: 'right' }}>
                              {percTotal.toFixed(0)}%
                            </span>
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
                            Participação no total de contratos: <strong>{r.perc_total_geral.toFixed(1).replace('.', ',')}%</strong>
                          </div>
                        </div>

                        {/* Barra 2: Vendas */}
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                            <span>Vendas (Realizadas): <strong style={{ color: 'var(--color-success)' }}>{r.vendidos}</strong></span>
                            <span>Vendido: <strong style={{ color: 'var(--color-success)' }}>R$ {r.valor_vendido.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ width: `${percVendas}%`, height: '100%', backgroundColor: 'var(--color-success)', borderRadius: '3px', transition: 'width 1s ease' }} />
                            </div>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-success)', minWidth: '40px', textAlign: 'right' }}>
                              {percVendas.toFixed(0)}%
                            </span>
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
                            Conversão do vendedor: <strong>{r.perc_concluido.toFixed(1).replace('.', ',')}%</strong>
                          </div>
                        </div>

                        {/* Barra 3: Faltam */}
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                            <span>Faltam (Pendentes): <strong style={{ color: 'var(--color-warning)' }}>{r.pendentes}</strong></span>
                            <span>Restam: <strong style={{ color: 'var(--color-warning)' }}>R$ {r.valor_pendente.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ width: `${percFaltam}%`, height: '100%', backgroundColor: 'var(--color-warning)', borderRadius: '3px', transition: 'width 1s ease' }} />
                            </div>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-warning)', minWidth: '40px', textAlign: 'right' }}>
                              {percFaltam.toFixed(0)}%
                            </span>
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
                            Pendente da carteira: <strong>{r.perc_pendente.toFixed(1).replace('.', ',')}%</strong>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Barra de Filtros da Listagem de Contratos */}
        <div className="card" style={{ marginBottom: '1.25rem', padding: '1rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'end' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem', color: 'var(--color-text-muted)' }}>
                Buscar Cliente / CPF / Contrato
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Search size={16} style={{ position: 'absolute', left: '0.75rem', color: 'var(--color-text-muted)' }} />
                <input
                  type="text"
                  placeholder="CPF, nome ou contrato..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  style={{ width: '100%', paddingLeft: '2.25rem' }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem', color: 'var(--color-text-muted)' }}>
                Vendedor
              </label>
              <select
                value={lockedVendedor || vendedorFilter}
                onChange={e => {
                  if (!lockedVendedor) setVendedorFilter(e.target.value);
                }}
                disabled={Boolean(lockedVendedor)}
                style={{
                  width: '100%',
                  opacity: lockedVendedor ? 0.75 : 1,
                  cursor: lockedVendedor ? 'not-allowed' : 'pointer'
                }}
              >
                {!lockedVendedor && <option value="todos">Todos os Vendedores</option>}
                {vendedoresUnicos.map(v => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem', color: 'var(--color-text-muted)' }}>
                Situação do Contrato
              </label>
              <select
                value={situacaoFilter}
                onChange={e => setSituacaoFilter(e.target.value as any)}
                style={{ width: '100%' }}
              >
                <option value="pendentes">Falta Vender (Pendentes)</option>
                <option value="vendidos">Já Vendidos</option>
                <option value="todos">Todos os Contratos</option>
              </select>
            </div>
          </div>
        </div>

        {/* Tabela de Contratos Confrontados */}
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
              Exibindo <strong>{contratosExibidos.length}</strong> {contratosExibidos.length === 1 ? 'contrato encontrado' : 'contratos encontrados'}
            </div>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
              Cruzando base de metas com as vendas realizadas...
            </div>
          ) : paginatedContratos.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
              Nenhum contrato encontrado para os filtros selecionados.
            </div>
          ) : (
            <>
              <style>{`
                .vendedor-report-table {
                  width: 100%;
                  border-collapse: collapse;
                }
                .vendedor-report-table th,
                .vendedor-report-table td {
                  padding: 0.45rem 0.3rem !important;
                  font-size: 0.74rem !important;
                }
              `}</style>
              <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="table vendedor-report-table">
                  <thead>
                    <tr>
                      <SortableTh label="Situação" field="situacao" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="70px" />
                      <SortableTh label="Vendedor" field="vendedor" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="120px" />
                      <SortableTh label="Contrato" field="operacao" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="70px" />
                      <SortableTh label="Operação" field="tipo_venda" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="80px" />
                      <SortableTh label="CPF" field="cpf" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="115px" />
                      <SortableTh label="Cliente" field="nome_cliente" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="145px" />
                      <SortableTh label="Inadimplente" field="inadimplente" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="80px" />
                      <SortableTh label="Valor Total Contrato" field="valor_contrato" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="right" width="105px" />
                      <SortableTh label="Parcela" field="parcela_valor" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="right" width="75px" />
                      <SortableTh label="Saldo" field="soma_parcelas" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="right" width="80px" />
                      <SortableTh label="Venda" field="data_venda" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="center" width="95px" />
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedContratos.map((item, idx) => (
                      <tr key={item.venda_uuid || `${item.operacao}-${idx}`}>
                        <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                          {item.vendido ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'left',
                                gap: '0.3rem',
                                textTransform: 'capitalize',
                                letterSpacing: '0.03em',
                                color: 'var(--color-success)'
                              }}
                            >
                              Vendido
                            </span>
                          ) : (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'left',
                                gap: '0.3rem',
                                textTransform: 'capitalize',
                                letterSpacing: '0.03em',
                                color: 'var(--color-warning)'
                              }}
                            >
                              Pendente
                            </span>
                          )}
                        </td>
                        <td
                          style={{
                            maxWidth: '130px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                          title={item.vendedor_formatado}
                        >
                          {item.vendedor_formatado}
                        </td>
                        <td style={{ textAlign: 'center', color: 'var(--color-primary)' }}>
                          {item.operacao}
                        </td>
                        <td style={{ textAlign: 'left', whiteSpace: 'nowrap', color: 'var(--color-info, #2563eb)' }}>
                          {item.tipo_venda}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: '0.85rem' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                            <span>{item.cpf}</span>
                            {item.cpf && item.cpf !== '-' && (
                              <button
                                type="button"
                                onClick={() => handleCopy(item.cpf, `cpf-${item.venda_uuid || idx}`)}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  cursor: 'pointer',
                                  padding: '0.15rem',
                                  color: copiedKey === `cpf-${item.venda_uuid || idx}` ? 'var(--color-success)' : 'var(--color-text-muted)',
                                  display: 'inline-flex',
                                  alignItems: 'center'
                                }}
                                title="Copiar CPF"
                              >
                                {copiedKey === `cpf-${item.venda_uuid || idx}` ? <Check size={14} /> : <Copy size={14} />}
                              </button>
                            )}
                          </div>
                        </td>
                        <td
                          style={{
                            maxWidth: '160px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                          title={item.nome_cliente}
                        >
                          {item.nome_cliente}
                        </td>
                        <td
                          style={{
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                            color: item.inadimplente ? 'var(--color-danger)' : 'var(--color-text-muted)'
                          }}
                        >
                          {item.inadimplente ? 'Sim' : 'Não'}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          R$ {item.valor_contrato.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          R$ {item.parcela_valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap', color: item.vendido ? 'var(--color-text-muted)' : 'var(--color-primary)' }}>
                          R$ {item.soma_parcelas.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ textAlign: 'center', fontSize: '0.78rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                          {item.vendido ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}>
                              {item.venda_uuid && (
                                <Link
                                  href={`/vendas/${item.venda_uuid}`}
                                  title="Visualizar Venda"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    color: 'var(--color-primary)',
                                    padding: '2px',
                                    borderRadius: '4px'
                                  }}
                                >
                                  <Eye size={16} />
                                </Link>
                              )}
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Paginação */}
              <Pagination
                page={page}
                totalPages={Math.max(1, Math.ceil(contratosExibidos.length / PAGE_SIZE))}
                onPageChange={setPage}
                showWhenSinglePage={true}
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}

