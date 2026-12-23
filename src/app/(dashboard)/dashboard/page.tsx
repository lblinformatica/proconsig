'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import { formatGrupoLabel, formatOperacaoLabel } from '@/lib/formatters';
import { getCampaignPeriod, calcularDiasUteisPeriodo } from '@/lib/campanha';
import { fetchMetasFromOperacoes } from '@/lib/metasFromOperacoes';
import { SortableTh } from '@/components/SortableTh';
import { FileText, Clock, CheckCircle, Users, TrendingUp, ShieldCheck, Database, History, ChevronRight, BarChart3, AlertCircle, Info, Target } from 'lucide-react';

interface Venda {
  id: string;
  cpf: string;
  operacao: string;
  valor: number;
  status: string;
  created_at: string;
  clientes: { nome: string } | null;
  usuarios: { nome: string } | null;
}

export default function DashboardPage() {
  const [metrics, setMetrics] = useState({
    totalVendasValor: 0,
    clientesTotal: 0,
    ticketMedio: 0,
    ticketMedioPorCliente: 0,
    cpfValidoPercent: 0,
    totalOperacoes: 0
  });

  const [recentVendas, setRecentVendas] = useState<Venda[]>([]);
  const [recentImports, setRecentImports] = useState<any[]>([]);
  const [groupDistribution, setGroupDistribution] = useState<{ grupo: string, count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [nivel, setNivel] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [userVendedorVinculado, setUserVendedorVinculado] = useState('');
  const [userConta, setUserConta] = useState('');
  const [userNome, setUserNome] = useState('');
  const [vendedoresProduction, setVendedoresProduction] = useState<any[]>([]);
  const [totalSalesMonth, setTotalSalesMonth] = useState(0);
  const [tipoOperacao, setTipoOperacao] = useState<'REFIN' | 'NOVO'>('REFIN');
  const [rawDashData, setRawDashData] = useState<{
    sellers: any[];
    sales: any[];
    ops: any[];
    clientsCount: number;
    metasCalcBySellerCode: Map<string, { objetivo: number; vendas: number }>;
    diasUteisCampanha: number;
    activeSeller: string;
    currentNivel?: string;
    linkedSeller?: string;
    accountConta?: string;
    accountNome?: string;
  } | null>(null);

  type RecentVendaSortField = 'cliente' | 'cpf' | 'operacao' | 'valor' | 'status';
  const [sortField, setSortField] = useState<RecentVendaSortField | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: RecentVendaSortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'valor' ? 'desc' : 'asc');
    }
  };

  const sortedRecentVendas = !sortField
    ? recentVendas
    : [...recentVendas].sort((a, b) => {
      const dir = sortDirection === 'asc' ? 1 : -1;
      switch (sortField) {
        case 'cliente':
          return dir * (a.clientes?.nome || '').localeCompare(b.clientes?.nome || '', 'pt-BR');
        case 'cpf':
          return dir * (a.cpf || '').localeCompare(b.cpf || '', 'pt-BR');
        case 'operacao':
          return dir * (a.operacao || '').localeCompare(b.operacao || '', 'pt-BR');
        case 'valor':
          return dir * ((a.valor || 0) - (b.valor || 0));
        case 'status':
          return dir * (a.status || '').localeCompare(b.status || '', 'pt-BR');
        default:
          return 0;
      }
    });

  // Filtros conforme imagem
  const [dataInicio, setDataInicio] = useState(() => getCampaignPeriod(new Date()).startYmd);
  const [dataFim, setDataFim] = useState(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  });
  const [selectedVendedor, setSelectedVendedor] = useState('');
  const [sellersList, setSellersList] = useState<{ codigo: string; nome: string; meta?: number; meta_diaria?: number }[]>([]);

  const fetchDashboardData = async (
    start: string,
    end: string,
    sellerCode: string,
    currentNivel?: string,
    linkedSeller?: string,
    accountConta?: string,
    accountNome?: string
  ) => {
    setFiltering(true);
    try {
      const startIso = start ? new Date(`${start}T00:00:00`).toISOString() : null;
      const endIso = end ? new Date(`${end}T23:59:59.999`).toISOString() : null;

      // 1. Vendedores
      const { data: sellersData, error: sellersErr } = await supabase
        .schema(DB_SCHEMA)
        .from('vendedores')
        .select('codigo, nome, meta, meta_diaria')
        .order('codigo');
      if (sellersErr) {
        console.error('Erro ao buscar vendedores:', sellersErr);
      }
      const sellers = sellersData || [];
      setSellersList(sellers);

      // 2. Vendas Query
      let salesQuery = supabase
        .schema(DB_SCHEMA)
        .from('vendas')
        .select('id, cpf, operacao, codigo_operacao, contrato, valor, status, created_at, corretor, carteira, clientes(nome), usuarios!created_by(nome)')
        .order('created_at', { ascending: false });

      if (startIso) salesQuery = salesQuery.gte('created_at', startIso);
      if (endIso) salesQuery = salesQuery.lte('created_at', endIso);

      const activeSeller = sellerCode || (currentNivel !== 'admin' && linkedSeller ? linkedSeller : '');
      if (activeSeller) {
        salesQuery = salesQuery.ilike('carteira', `${activeSeller}%`);
      }

      // 3. Operacoes Query
      let opsQuery = supabase
        .schema(DB_SCHEMA)
        .from('operacoes')
        .select('valor, vendedor, operacao, cpf, data_importacao, cpf_valido, grupo');

      if (startIso) opsQuery = opsQuery.gte('data_importacao', startIso);
      if (endIso) opsQuery = opsQuery.lte('data_importacao', endIso);
      if (activeSeller) {
        opsQuery = opsQuery.ilike('vendedor', `${activeSeller}%`);
      }

      // 4. Clientes, Histórico, Metas e Campanha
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

      const [salesRes, opsRes, historyRes, clientsRes, campanhaRes, allMetasRows, allVendasBaixaRows, allInadimplentesRows] = await Promise.all([
        salesQuery,
        opsQuery,
        supabase.rpc('get_import_history').limit(5),
        supabase.schema(DB_SCHEMA).from('clientes').select('id', { count: 'exact', head: true }),
        supabase.schema(DB_SCHEMA).from('campanha_metas').select('dias_uteis').eq('id', 1).maybeSingle(),
        fetchMetasFromOperacoes(),
        fetchAllRows('vendas', 'codigo_operacao, contrato, valor, status'),
        fetchAllRows('inadimplentes', 'cpf')
      ]);

      const inadSet = new Set<string>();
      (allInadimplentesRows || []).forEach((item: any) => {
        const rawCpf = String(item.cpf || '').replace(/\D/g, '');
        if (rawCpf) inadSet.add(rawCpf);
      });

      const defaultPeriodo = getCampaignPeriod(new Date());
      const diasUteisCampanha = campanhaRes.data?.dias_uteis
        ? Math.max(Number(campanhaRes.data.dias_uteis), 1)
        : Math.max(calcularDiasUteisPeriodo(defaultPeriodo.startYmd, defaultPeriodo.endYmd, true, new Date()), 1);

      const vendasBaixaMap = new Map<string, any>();
      allVendasBaixaRows.forEach((v: any) => {
        if (!v.status || String(v.status).trim().toLowerCase() !== 'pago') return;
        const opType = String(v.operacao || '').trim().toUpperCase();
        if (opType && opType !== 'REFIN') return;
        const codOp = v.codigo_operacao ? String(v.codigo_operacao).trim() : '';
        const numContrato = v.contrato ? String(v.contrato).trim() : '';
        if (codOp) vendasBaixaMap.set(codOp, v);
        if (numContrato && !vendasBaixaMap.has(numContrato)) vendasBaixaMap.set(numContrato, v);
      });

      const metasCalcBySellerCode = new Map<string, { objetivo: number; vendas: number }>();
      allMetasRows.forEach((m: any) => {
        const rawCpf = String(m.cpf || '').replace(/\D/g, '');
        if (rawCpf && inadSet.has(rawCpf)) return;
        const rawVend = (m.vendedor || '').trim().toUpperCase();
        if (!rawVend) return;
        const rawCode = rawVend.includes('-') ? rawVend.split('-')[0].trim() : rawVend;
        const matchedSeller =
          sellers.find((s: any) => {
            const formatted = `${s.codigo} - ${s.nome}`.trim().toUpperCase();
            return (
              formatted === rawVend ||
              s.codigo.trim().toUpperCase() === rawCode ||
              s.nome.trim().toUpperCase() === rawVend
            );
          }) ||
          sellers.find((s: any) => rawVend.includes(s.nome.trim().toUpperCase()));
        if (!matchedSeller) return;
        const codeKey = matchedSeller.codigo.trim().toUpperCase();
        const valorObjetivo = Number(m.contrato) || 0;
        const opKey = m.operacao ? String(m.operacao).trim() : '';
        const vendaMatch = opKey ? vendasBaixaMap.get(opKey) : undefined;
        const valorVenda = vendaMatch ? valorObjetivo : 0;

        if (!metasCalcBySellerCode.has(codeKey)) {
          metasCalcBySellerCode.set(codeKey, { objetivo: 0, vendas: 0 });
        }
        const entry = metasCalcBySellerCode.get(codeKey)!;
        entry.objetivo += valorObjetivo;
        entry.vendas += valorVenda;
      });

      const sales = salesRes.data || [];
      let ops = opsRes.data || [];

      // Fallback para operações caso o range de data_importacao não coincida com datas de vendas
      if (ops.length === 0) {
        let fallbackOps = supabase
          .schema(DB_SCHEMA)
          .from('operacoes')
          .select('valor, vendedor, operacao, cpf, data_importacao, cpf_valido, grupo');
        if (activeSeller) fallbackOps = fallbackOps.ilike('vendedor', `${activeSeller}%`);
        const { data: fbData } = await fallbackOps;
        if (fbData && fbData.length > 0) {
          ops = fbData;
        }
      }

      setRecentImports(historyRes.data || []);

      // Totais e métricas
      const totalVendasValor = sales.reduce((sum, item) => sum + (Number(item.valor) || 0), 0);
      const totalOpsCount = ops.length;
      const totalOpsVal = ops.reduce((sum, item) => sum + (Number(item.valor) || 0), 0);
      const ticketMedio = totalOpsCount > 0 ? totalOpsVal / totalOpsCount : 0;

      const distinctCpfs = new Set(ops.map(o => o.cpf).filter(Boolean));
      const ticketMedioPorCliente = distinctCpfs.size > 0 ? totalOpsVal / distinctCpfs.size : 0;

      const validCpfsCount = ops.filter(o => o.cpf_valido).length;
      const cpfValidoPercent = totalOpsCount > 0 ? (validCpfsCount / totalOpsCount) * 100 : 100;

      const groupMap: { [k: string]: number } = {};
      ops.forEach(o => {
        const g = o.grupo !== null && o.grupo !== undefined ? String(o.grupo) : '0';
        groupMap[g] = (groupMap[g] || 0) + 1;
      });
      const groupDist = Object.keys(groupMap).sort().map(g => ({ grupo: g, count: groupMap[g] }));

      const clientesTotal = activeSeller
        ? (new Set(sales.map(s => s.cpf).filter(Boolean))).size
        : (clientsRes.count || 0);

      setMetrics({
        totalVendasValor,
        clientesTotal,
        ticketMedio,
        ticketMedioPorCliente,
        cpfValidoPercent,
        totalOperacoes: totalOpsCount
      });

      setGroupDistribution(groupDist);
      setRecentVendas(sales.slice(0, 10) as any[]);
      setTotalSalesMonth(totalVendasValor);
      setRawDashData({
        sellers,
        sales,
        ops,
        clientsCount: clientsRes.count || 0,
        metasCalcBySellerCode,
        diasUteisCampanha,
        activeSeller,
        currentNivel,
        linkedSeller,
        accountConta,
        accountNome
      });
    } catch (err) {
      console.error('Erro ao atualizar dashboard:', err);
    } finally {
      setFiltering(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!rawDashData) return;
    const {
      sellers,
      sales,
      ops,
      clientsCount,
      metasCalcBySellerCode,
      diasUteisCampanha,
      activeSeller,
      currentNivel,
      linkedSeller,
      accountConta,
      accountNome
    } = rawDashData;

    const todayDateString = new Date().toLocaleDateString('pt-BR');
    const isNovaOp = (op: any) => {
      const t = String(op || '').trim().toUpperCase();
      return t === 'NOVO' || t === 'COMPRA';
    };
    const filteredSalesByType = sales.filter(s => {
      if (tipoOperacao === 'NOVO') return isNovaOp(s.operacao);
      return !isNovaOp(s.operacao);
    });
    const totalValorTipo = filteredSalesByType.reduce((sum, item) => sum + (Number(item.valor) || 0), 0);
    const totalValorPagoTipo = filteredSalesByType
      .filter(s => s.status && String(s.status).trim().toLowerCase() === 'pago')
      .reduce((sum, item) => sum + (Number(item.valor) || 0), 0);

    const distinctCpfsSales = new Set(filteredSalesByType.map(s => s.cpf).filter(Boolean));
    if (tipoOperacao === 'NOVO') {
      const totalOpsCount = filteredSalesByType.length;
      const ticketMedio = totalOpsCount > 0 ? totalValorTipo / totalOpsCount : 0;
      const ticketMedioPorCliente = distinctCpfsSales.size > 0 ? totalValorTipo / distinctCpfsSales.size : 0;
      setMetrics({
        totalVendasValor: totalValorTipo,
        clientesTotal: distinctCpfsSales.size,
        ticketMedio,
        ticketMedioPorCliente,
        cpfValidoPercent: 100,
        totalOperacoes: totalOpsCount
      });
    } else {
      const totalOpsCount = ops.length;
      const totalOpsVal = ops.reduce((sum, item) => sum + (Number(item.valor) || 0), 0);
      const ticketMedio = totalOpsCount > 0 ? totalOpsVal / totalOpsCount : 0;
      const distinctCpfsOps = new Set(ops.map(o => o.cpf).filter(Boolean));
      const ticketMedioPorCliente = distinctCpfsOps.size > 0 ? totalOpsVal / distinctCpfsOps.size : 0;
      const validCpfsCount = ops.filter(o => o.cpf_valido).length;
      const cpfValidoPercent = totalOpsCount > 0 ? (validCpfsCount / totalOpsCount) * 100 : 100;
      setMetrics({
        totalVendasValor: totalValorTipo,
        clientesTotal: activeSeller ? distinctCpfsSales.size : clientsCount,
        ticketMedio,
        ticketMedioPorCliente,
        cpfValidoPercent,
        totalOperacoes: totalOpsCount
      });
    }

    setRecentVendas(filteredSalesByType.slice(0, 10) as any[]);
    setTotalSalesMonth(totalValorTipo);

    const computedProd = sellers
      .filter(seller => !activeSeller || seller.codigo.toUpperCase() === activeSeller.toUpperCase())
      .map(seller => {
        const sSalesAll = filteredSalesByType.filter(s => {
          if (!s.carteira) return false;
          return s.carteira.split('-')[0].trim().toUpperCase() === seller.codigo.toUpperCase();
        });
        const sSalesPagasComContrato = sSalesAll.filter(s => {
          const isPago = s.status && String(s.status).trim().toLowerCase() === 'pago';
          const hasContrato = Boolean(
            (s.contrato && String(s.contrato).trim() !== '') ||
            (s.codigo_operacao && String(s.codigo_operacao).trim() !== '')
          );
          return isPago && (tipoOperacao === 'NOVO' || hasContrato);
        });
        const totalVendido = sSalesPagasComContrato.reduce((sum, item) => sum + (Number(item.valor) || 0), 0);

        const todaySales = sSalesPagasComContrato.filter(s => {
          return new Date(s.created_at).toLocaleDateString('pt-BR') === todayDateString;
        });
        const totalVendidoHoje = todaySales.reduce((sum, item) => sum + (Number(item.valor) || 0), 0);

        const sOps = ops.filter(o => {
          if (!o.vendedor) return false;
          return o.vendedor.split('-')[0].trim().toUpperCase() === seller.codigo.toUpperCase();
        });
        const totalOperacoes = sOps.reduce((sum, item) => sum + (Number(item.valor) || 0), 0);

        const metasStats = metasCalcBySellerCode.get(seller.codigo.trim().toUpperCase()) || { objetivo: 0, vendas: 0 };
        const metaCalculada = metasStats.objetivo;
        const restamMetas = metasStats.objetivo - metasStats.vendas;
        const metaDiariaCalculada = restamMetas > 0 ? restamMetas / diasUteisCampanha : 0;

        const metaCadastrada = seller.meta || 0;
        const meta = tipoOperacao === 'NOVO' ? metaCadastrada : metaCalculada;
        const isMetaCadastrada = tipoOperacao === 'NOVO';
        const atingidoPercent = meta > 0 ? (totalVendido / meta) * 100 : 0;
        const totalPercent = totalValorPagoTipo > 0 ? (totalVendido / totalValorPagoTipo) * 100 : 0;
        const restamNovo = Math.max(metaCadastrada - totalVendido, 0);
        const metaDiariaCadastrada = seller.meta_diaria || 0;
        const metaDiaria = tipoOperacao === 'NOVO'
          ? (metaDiariaCadastrada > 0 ? metaDiariaCadastrada : (restamNovo > 0 ? restamNovo / diasUteisCampanha : 0))
          : metaDiariaCalculada;
        const atingidoDiarioPercent = metaDiaria > 0 ? (totalVendidoHoje / metaDiaria) * 100 : 0;

        return {
          codigo: seller.codigo,
          nome: seller.nome,
          meta,
          metaCadastrada: isMetaCadastrada ? metaCadastrada : 0,
          isMetaCadastrada,
          totalVendido,
          totalOperacoes,
          atingidoPercent,
          totalPercent,
          metaDiaria,
          totalVendidoHoje,
          atingidoDiarioPercent
        };
      })
      .sort((a, b) => b.totalVendido - a.totalVendido)
      .map((item, idx) => ({ ...item, ranking: idx + 1 }));

    let finalProd = computedProd;
    if (currentNivel !== 'admin') {
      if (linkedSeller) {
        finalProd = computedProd.filter(item =>
          item.codigo.trim().toUpperCase() === linkedSeller.trim().toUpperCase()
        );
      } else if (currentNivel === 'vendedor') {
        finalProd = computedProd.filter(item =>
          item.codigo.toUpperCase() === (accountConta || '').toUpperCase() ||
          item.nome.toUpperCase() === (accountNome || '').toUpperCase()
        );
      }
    }

    setVendedoresProduction(finalProd);
  }, [rawDashData, tipoOperacao]);

  useEffect(() => {
    const fetchAll = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const [{ data: profile }, { data: campData }] = await Promise.all([
        supabase
          .from('usuarios')
          .select('nivel, id, conta, nome, vendedor_vinculado')
          .eq('supabase_user_id', session.user.id)
          .single(),
        supabase
          .schema(DB_SCHEMA)
          .from('campanha_metas')
          .select('data_inicial')
          .eq('id', 1)
          .maybeSingle()
      ]);

      const initialStart = campData?.data_inicial || dataInicio;
      if (campData?.data_inicial) {
        setDataInicio(campData.data_inicial);
      }

      const userNivel = profile?.nivel ?? '';
      const uid = profile?.id ?? null;
      const uConta = profile?.conta ?? '';
      const uNome = profile?.nome ?? '';
      const uVendedorVinculado = profile?.vendedor_vinculado ?? '';

      setNivel(userNivel);
      setUserId(uid);
      setUserConta(uConta);
      setUserNome(uNome);
      setUserVendedorVinculado(uVendedorVinculado);

      let initialSeller = '';
      if (userNivel !== 'admin' && uVendedorVinculado) {
        initialSeller = uVendedorVinculado;
        setSelectedVendedor(uVendedorVinculado);
      }

      await fetchDashboardData(initialStart, dataFim, initialSeller, userNivel, uVendedorVinculado, uConta, uNome);
    };

    fetchAll();
  }, []);

  const handleFilter = () => {
    fetchDashboardData(dataInicio, dataFim, selectedVendedor, nivel, userVendedorVinculado, userConta, userNome);
  };

  const renderFilterCard = () => (
    <div style={{
      backgroundColor: 'var(--color-bg-surface)',
      border: '1px solid var(--color-border)',
      borderRadius: '12px',
      padding: '0.65rem 1rem',
      display: 'flex',
      alignItems: 'flex-end',
      gap: '0.75rem',
      flexWrap: 'wrap',
      boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
    }}>
      {/* Data Inicial */}
      <div>
        <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 600, color: 'var(--color-text-main)', marginBottom: '0.25rem' }}>
          Data Início
        </label>
        <input
          type="date"
          value={dataInicio}
          onChange={e => setDataInicio(e.target.value)}
          style={{
            padding: '0.45rem 0.65rem',
            borderRadius: '8px',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-bg-body)',
            color: 'var(--color-text-main)',
            fontSize: '0.825rem',
            outline: 'none',
            fontFamily: 'inherit'
          }}
        />
      </div>

      {/* Data Final */}
      <div>
        <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 600, color: 'var(--color-text-main)', marginBottom: '0.25rem' }}>
          Data Fim
        </label>
        <input
          type="date"
          value={dataFim}
          onChange={e => setDataFim(e.target.value)}
          style={{
            padding: '0.45rem 0.65rem',
            borderRadius: '8px',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-bg-body)',
            color: 'var(--color-text-main)',
            fontSize: '0.825rem',
            outline: 'none',
            fontFamily: 'inherit'
          }}
        />
      </div>

      {/* Vendedor */}
      <div>
        <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 600, color: 'var(--color-text-main)', marginBottom: '0.25rem' }}>
          Vendedor
        </label>
        <select
          value={selectedVendedor}
          disabled={Boolean(userVendedorVinculado && nivel !== 'admin')}
          onChange={e => setSelectedVendedor(e.target.value)}
          style={{
            padding: '0.45rem 0.75rem',
            borderRadius: '8px',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-bg-body)',
            color: 'var(--color-text-main)',
            fontSize: '0.825rem',
            outline: 'none',
            fontFamily: 'inherit',
            minWidth: '190px'
          }}
        >
          <option value="">Todos os vendedores</option>
          {sellersList.map(s => (
            <option key={s.codigo} value={s.codigo}>
              {s.codigo} - {s.nome}
            </option>
          ))}
        </select>
      </div>

      {/* Botão Filtrar */}
      <button
        onClick={handleFilter}
        disabled={filtering}
        className="btn btn-primary"
        style={{
          padding: '0.48rem 1.25rem',
          borderRadius: '8px',
          fontWeight: 600,
          fontSize: '0.85rem',
          cursor: filtering ? 'not-allowed' : 'pointer',
          opacity: filtering ? 0.7 : 1,
          height: '36px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        {filtering ? 'Filtrando...' : 'Filtrar'}
      </button>
    </div>
  );

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '200px', color: 'var(--color-text-muted)' }}>
      Carregando métricas...
    </div>
  );

  const cards = [
    {
      label: 'Volume De Vendas',
      value: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(metrics.totalVendasValor),
      color: 'var(--color-primary)',
      icon: <TrendingUp size={22} />,
      desc: 'Total líquido acumulado'
    },
    {
      label: 'Ticket Médio (Operação)',
      value: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(metrics.ticketMedio),
      color: 'var(--color-success)',
      icon: <BarChart3 size={22} />,
      desc: 'Por operação importada'
    },
    {
      label: 'Ticket Médio (CPF)',
      value: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(metrics.ticketMedioPorCliente),
      color: 'var(--color-warning)',
      icon: <TrendingUp size={22} />,
      desc: 'Média por CPF único'
    },
    {
      label: 'Clientes Na Base',
      value: new Intl.NumberFormat('pt-BR').format(metrics.clientesTotal),
      color: 'var(--color-info)',
      icon: <Users size={22} />,
      desc: 'Total de clientes cadastrados'
    }
  ];

  const renderTipoOperacaoCards = () => {
    const sales = rawDashData?.sales || [];
    const isNovaOp = (op: any) => {
      const t = String(op || '').trim().toUpperCase();
      return t === 'NOVO' || t === 'COMPRA';
    };
    const refinSales = sales.filter(s => {
      const isPago = s.status && String(s.status).trim().toLowerCase() === 'pago';
      return !isNovaOp(s.operacao) && isPago;
    });
    const novoSales = sales.filter(s => {
      const isPago = s.status && String(s.status).trim().toLowerCase() === 'pago';
      return isNovaOp(s.operacao) && isPago;
    });
    const refinValor = refinSales.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);
    const novoValor = novoSales.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);

    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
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
          <div style={{ fontSize: '1.45rem', fontWeight: 700, marginTop: '0.35rem', color: 'var(--color-text-main)' }}>
            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(refinValor)}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
            {refinSales.length} venda(s) de refinanciamento (Meta calculada)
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
            <CheckCircle size={18} style={{ color: 'var(--color-success)' }} />
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, marginTop: '0.35rem', color: 'var(--color-success)' }}>
            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(novoValor)}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.2rem' }}>
            {novoSales.length} nova(s) venda(s) no período (Meta cadastrada)
          </div>
        </div>
      </div>
    );
  };

  if (nivel !== 'admin') {
    const formatBrl = (val: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

    return (
      <div style={{ maxWidth: '1400px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 700 }}>Dashboard</h2>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.25rem' }}>Visão geral da operação e metas.</p>
          </div>
          {renderFilterCard()}
        </div>

        {renderTipoOperacaoCards()}

        <div className="card">
          <h3 style={{ fontSize: '1.1rem', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Target size={18} color="var(--color-primary)" /> Produção por Vendedor ({tipoOperacao === 'NOVO' ? 'Nova Venda' : 'Refin'})
          </h3>
          <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem', marginBottom: '1.5rem' }}>
            Acompanhamento de vendas, metas e operações importadas do período selecionado.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {vendedoresProduction.map((item, idx) => (
              <div key={idx} style={{ paddingBottom: '0.75rem', borderBottom: idx < vendedoresProduction.length - 1 ? '1px solid var(--color-border)' : 'none', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                  <span>{item.ranking || idx + 1}º - {item.codigo} - {item.nome}</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', flexWrap: 'wrap' }}>
                  {/* Meta Mensal */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                      <span>Mensal (Vendas): <strong>{formatBrl(item.totalVendido)}</strong></span>
                      <span>
                        Meta: {item.isMetaCadastrada ? (
                          <span style={{ color: 'var(--color-warning)', fontWeight: 600 }}>Cadastrada</span>
                        ) : (
                          <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>Dinâmica</span>
                        )} ({formatBrl(item.meta)})
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                        <div style={{
                          height: '100%',
                          width: `${Math.min(item.atingidoPercent, 100)}%`,
                          backgroundColor: item.atingidoPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)',
                          borderRadius: '3px',
                          transition: 'width 1s ease'
                        }} />
                      </div>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: item.atingidoPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)', minWidth: '35px', textAlign: 'right' }}>
                        {item.atingidoPercent.toFixed(0)}%
                      </span>
                    </div>
                  </div>

                  {/* Meta Diária */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                      <span>Hoje: <strong>{formatBrl(item.totalVendidoHoje)}</strong></span>
                      <span>
                        Meta Diária: {item.metaDiaria > 0 ? (
                          <strong style={{ color: 'var(--color-text-main)' }}>{formatBrl(item.metaDiaria)}</strong>
                        ) : (
                          <span style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>Não cadastrada</span>
                        )}
                      </span>
                    </div>
                    {item.metaDiaria > 0 ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                          <div style={{
                            height: '100%',
                            width: `${Math.min(item.atingidoDiarioPercent, 100)}%`,
                            backgroundColor: item.atingidoDiarioPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)',
                            borderRadius: '3px',
                            transition: 'width 1s ease'
                          }} />
                        </div>
                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: item.atingidoDiarioPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)', minWidth: '35px', textAlign: 'right' }}>
                          {item.atingidoDiarioPercent.toFixed(0)}%
                        </span>
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', height: '14px', display: 'flex', alignItems: 'center' }}>
                        -
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.1rem' }}>
                  <span>Participação no período: <strong>{item.totalPercent.toFixed(1)}%</strong></span>
                  <span>Total Operações: <strong>{formatBrl(item.totalOperacoes)}</strong></span>
                </div>
              </div>
            ))}
            {vendedoresProduction.length === 0 && (
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Nenhum vendedor vinculado encontrado ou sem produção no período.</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '2rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 700 }}>Dashboard</h2>
          <p style={{ color: 'var(--color-text-muted)', marginTop: '0.25rem' }}>Visão geral da operação e inteligência de dados.</p>
        </div>
        {renderFilterCard()}
      </div>

      {renderTipoOperacaoCards()}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '2.5rem' }}>
        {cards.map((card, i) => (
          <div key={i} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', position: 'relative', overflow: 'hidden', padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ width: '42px', height: '42px', borderRadius: '12px', backgroundColor: `${card.color}15`, color: card.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {card.icon}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem', fontWeight: 600, textTransform: 'capitalize', letterSpacing: '0.05em' }}>{card.label}</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--color-text-main)', letterSpacing: '-0.02em' }}>{card.value}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                <Info size={12} /> {card.desc}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', marginBottom: '2.5rem' }}>
        {/* Produção por Vendedor */}
        <div className="card">
          <h3 style={{ fontSize: '1.1rem', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Target size={18} color="var(--color-primary)" /> Produção por Vendedor ({tipoOperacao === 'NOVO' ? 'Nova Venda' : 'Refin'})
          </h3>
          <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem', marginBottom: '1.5rem' }}>
            Acompanhamento de vendas, metas e operações importadas do período selecionado.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {vendedoresProduction.map((item, idx) => {
              const formatBrl = (val: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
              return (
                <div key={idx} style={{ paddingBottom: '0.75rem', borderBottom: idx < vendedoresProduction.length - 1 ? '1px solid var(--color-border)' : 'none', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                    <span>{idx + 1}º - {item.codigo} - {item.nome}</span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', flexWrap: 'wrap' }}>
                    {/* Meta Mensal */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                        <span>Mensal (Vendas): <strong>{formatBrl(item.totalVendido)}</strong></span>
                        <span>
                          Meta: {item.isMetaCadastrada ? (
                            <span style={{ color: 'var(--color-warning)', fontWeight: 600 }}>Cadastrada</span>
                          ) : (
                            <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>Dinâmica</span>
                          )} ({formatBrl(item.meta)})
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                          <div style={{
                            height: '100%',
                            width: `${Math.min(item.atingidoPercent, 100)}%`,
                            backgroundColor: item.atingidoPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)',
                            borderRadius: '3px',
                            transition: 'width 1s ease'
                          }} />
                        </div>
                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: item.atingidoPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)', minWidth: '35px', textAlign: 'right' }}>
                          {item.atingidoPercent.toFixed(0)}%
                        </span>
                      </div>
                    </div>

                    {/* Meta Diária */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.2rem' }}>
                        <span>Hoje: <strong>{formatBrl(item.totalVendidoHoje)}</strong></span>
                        <span>
                          Meta Diária: {item.metaDiaria > 0 ? (
                            <strong style={{ color: 'var(--color-text-main)' }}>{formatBrl(item.metaDiaria)}</strong>
                          ) : (
                            <span style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>Não cadastrada</span>
                          )}
                        </span>
                      </div>
                      {item.metaDiaria > 0 ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <div style={{ flex: 1, height: '6px', backgroundColor: 'var(--color-bg-body)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{
                              height: '100%',
                              width: `${Math.min(item.atingidoDiarioPercent, 100)}%`,
                              backgroundColor: item.atingidoDiarioPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)',
                              borderRadius: '3px',
                              transition: 'width 1s ease'
                            }} />
                          </div>
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: item.atingidoDiarioPercent >= 100 ? 'var(--color-success)' : 'var(--color-primary)', minWidth: '35px', textAlign: 'right' }}>
                            {item.atingidoDiarioPercent.toFixed(0)}%
                          </span>
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', height: '14px', display: 'flex', alignItems: 'center' }}>
                          -
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.1rem' }}>
                    <span>Participação no período: <strong>{item.totalPercent.toFixed(1)}%</strong></span>
                    <span>Total Operações: <strong>{formatBrl(item.totalOperacoes)}</strong></span>
                  </div>
                </div>
              );
            })}
            {vendedoresProduction.length === 0 && (
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Nenhum vendedor cadastrado ou com produção no período.</p>
            )}
          </div>
        </div>

        {/* Últimas Importações */}
        <div className="card">
          <h3 style={{ fontSize: '1.1rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <History size={18} color="var(--color-primary)" /> Últimas Importações
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {recentImports.length === 0 ? (
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Nenhum histórico encontrado.</p>
            ) : (
              recentImports.map((imp, i) => (
                <div key={i} style={{ padding: '0.75rem', backgroundColor: 'var(--color-bg-body)', borderRadius: '8px', borderLeft: '3px solid var(--color-primary)' }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{imp.nome_arquivo}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.5rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                    <span>{new Date(imp.data_importacao).toLocaleDateString('pt-BR')}</span>
                    <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>{imp.total_registros} Registros</span>
                  </div>
                </div>
              ))
            )}
            <Link href="/operacoes" className="btn btn-secondary" style={{ marginTop: '0.5rem', fontSize: '0.85rem', width: '100%', justifyContent: 'center' }}>
              Gerenciar Operações
            </Link>
          </div>
        </div>

        {/* Distribuição por Grupo (Gráfico CSS) */}
        <div className="card">
          <h3 style={{ fontSize: '1.1rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Database size={18} color="var(--color-primary)" /> Distribuição por Grupo
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {groupDistribution.map((item, idx) => {
              const percent = metrics.totalOperacoes > 0 ? (item.count / metrics.totalOperacoes) * 100 : 0;
              return (
                <div key={idx}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '0.5rem' }}>
                    <span style={{ fontWeight: 600 }}>{formatGrupoLabel(item.grupo)}</span>
                    <span style={{ color: 'var(--color-text-muted)' }}>{item.count} registros ({percent.toFixed(1)}%)</span>
                  </div>
                  <div style={{ height: '8px', backgroundColor: 'var(--color-bg-body)', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${percent}%`, backgroundColor: 'var(--color-primary)', borderRadius: '4px', transition: 'width 1s ease' }} />
                  </div>
                </div>
              );
            })}
            {groupDistribution.length === 0 && <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Nenhuma operação importada para análise.</p>}
          </div>
        </div>

        {/* Qualidade da Base */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 style={{ fontSize: '1rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShieldCheck size={18} color={metrics.cpfValidoPercent > 90 ? 'var(--color-success)' : 'var(--color-warning)'} /> Qualidade da Base
            </h3>
            <span style={{ fontSize: '1.25rem', fontWeight: 800, color: metrics.cpfValidoPercent > 90 ? 'var(--color-success)' : 'var(--color-warning)' }}>
              {metrics.cpfValidoPercent.toFixed(1)}%
            </span>
          </div>
          <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: 0 }}>
            Percentual de CPFs válidos em relação ao total de operações importadas na base.
          </p>
        </div>

        {/* Dica de Qualidade */}
        {metrics.cpfValidoPercent < 95 && (
          <div className="card" style={{ backgroundColor: 'var(--color-warning-bg)', borderColor: 'var(--color-warning)', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
            <AlertCircle size={20} color="var(--color-warning)" />
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--color-warning)' }}>Atenção na Base</div>
              <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: '0.25rem', lineHeight: '1.4' }}>
                Detectamos muitos CPFs inválidos. Recomendamos revisar as últimas importações para garantir a integridade dos dados.
              </p>
            </div>
          </div>
        )}

        {/* Últimas Vendas */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
            <h3 style={{ fontSize: '1.1rem', margin: 0 }}>Últimas Vendas</h3>
            <Link href="/vendas" style={{ fontSize: '0.85rem', color: 'var(--color-primary)', textDecoration: 'none', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              Ver todas <ChevronRight size={16} />
            </Link>
          </div>
          {recentVendas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-muted)' }}>Nenhuma venda encontrada no período.</div>
          ) : (
            <>
              <style>{`
                .dashboard-vendas-table {
                  width: 100%;
                  border-collapse: collapse;
                }
                .dashboard-vendas-table th,
                .dashboard-vendas-table td {
                  padding: 0.5rem 0.5rem !important;
                  font-size: 0.78rem !important;
                }
              `}</style>
              <div className="table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="table dashboard-vendas-table">
                  <thead>
                    <tr>
                      <SortableTh label="Cliente" field="cliente" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="260px" />
                      <SortableTh label="CPF" field="cpf" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="135px" />
                      <SortableTh label="Operação" field="operacao" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} width="110px" />
                      <SortableTh label="Valor" field="valor" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="right" width="120px" />
                      <SortableTh label="Status" field="status" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} align="left" width="110px" />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRecentVendas.map((v) => (
                      <tr key={v.id}>
                        <td
                          style={{
                            fontWeight: 500,
                            maxWidth: '260px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                          title={v.clientes?.nome || 'N/A'}
                        >
                          {v.clientes?.nome || 'N/A'}
                        </td>
                        <td style={{ color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                          {v.cpf}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', color: 'var(--color-info, #2563eb)' }}>{formatOperacaoLabel(v.operacao)}</td>
                        <td style={{ fontWeight: 600, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v.valor || 0)}
                        </td>
                        <td
                          style={{
                            textAlign: 'left',
                            whiteSpace: 'nowrap',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            color:
                              v.status?.toLowerCase() === 'aprovado' || v.status?.toLowerCase() === 'pago' || v.status?.toLowerCase() === 'paga'
                                ? 'var(--color-success)'
                                : v.status?.toLowerCase() === 'rejeitado'
                                  ? 'var(--color-danger)'
                                  : 'var(--color-warning)'
                          }}
                        >
                          {v.status}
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
    </div>
  );
}
