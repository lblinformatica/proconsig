import { supabase, DB_SCHEMA } from '@/lib/supabaseClient';
import { Coeficiente, getMinParcelasRefinByCoef } from '@/lib/coeficientes';

export interface MetaElegivel {
  id: string;
  operacao: string;
  vencimento: string;
  cpf: string;
  nome_cliente: string;
  vendedor: string;
  contrato: number;
  restam: number;
  coef: number;
  parcela_valor: number;
  troco: number;
  grupo: string;
  codigo_cobranca: string | number | null;
  cod_fundo: string;
  convenio: string;
  saldo: number;
  saldo_liquido: number;
  cpf_valido: boolean;
  cliente_cadastrado: boolean;
  data_importacao: string;
  nome_arquivo: string;
}

function parseNum(val: any): number {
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

async function fetchAllFromTable(table: string, selectCols: string) {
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
}

/**
 * Agrupa registros de `operacoes` por contrato (`operacao`), desconta parcelas já pagas em `baixas`
 * e filtra os elegíveis para Metas/REFIN:
 * - Contratos com `num_parcela = 0` entram automaticamente (restam = 0).
 * - Demais contratos entram se `qtd_parcelas_abertas <= min_parcelas_refin` na tabela `coeficientes`.
 */
export async function fetchMetasFromOperacoes(): Promise<MetaElegivel[]> {
  const [allOps, allBaixas, coefRes] = await Promise.all([
    fetchAllFromTable(
      'operacoes',
      'id, operacao, vencimento, cpf, nome_cliente, vendedor, contrato, num_parcela, coef, parcela_valor, valor, troco, grupo, contacobranca, fundo, convenio, cpf_valido, cliente_cadastrado, data_importacao, nome_arquivo'
    ),
    fetchAllFromTable('baixas', 'cpf, operacao, vencimento'),
    supabase
      .schema(DB_SCHEMA)
      .from('coeficientes')
      .select('*')
      .eq('ativo', true)
  ]);

  const coeficientesList: Coeficiente[] = coefRes.data || [];

  const baixasSet = new Set<string>();
  allBaixas.forEach((b: any) => {
    const rawCpf = String(b.cpf || '').replace(/\D/g, '');
    const op = String(b.operacao || '').trim();
    const mesAno = b.vencimento ? String(b.vencimento).substring(0, 7) : '';
    if (rawCpf && op && mesAno) {
      baixasSet.add(`${rawCpf}::${op}::${mesAno}`);
    }
  });

  const grouped = new Map<string, any[]>();
  allOps.forEach((o: any) => {
    if (!o.operacao) return;
    const key = String(o.operacao).trim();
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(o);
  });

  const result: MetaElegivel[] = [];

  grouped.forEach((parcelas, opKey) => {
    const sorted = [...parcelas].sort((a, b) => {
      const da = a.vencimento ? new Date(a.vencimento).getTime() : 0;
      const db = b.vencimento ? new Date(b.vencimento).getTime() : 0;
      return da - db;
    });

    const hasZeroParcela = sorted.some(p => Number(p.num_parcela) === 0);
    const openParcelas = hasZeroParcela
      ? []
      : sorted.filter(p => {
          const rawCpf = String(p.cpf || '').replace(/\D/g, '');
          const mesAno = p.vencimento ? String(p.vencimento).substring(0, 7) : '';
          if (!rawCpf || !mesAno) return true;
          return !baixasSet.has(`${rawCpf}::${opKey}::${mesAno}`);
        });

    const first = openParcelas[0] || sorted[0];
    const qtdParcelas = hasZeroParcela ? 0 : openParcelas.length;

    const valorContrato = parseNum(first.contrato);
    const parcelaValor = parseNum(first.parcela_valor) || parseNum(first.valor);
    const rawCoef =
      valorContrato > 0 && parcelaValor > 0
        ? parcelaValor / valorContrato
        : parseNum(first.coef);
    const roundedCoef = Math.round(rawCoef * 1000) / 1000;

    let elegivel = false;
    if (hasZeroParcela) {
      elegivel = true;
    } else {
      const minParcelas = getMinParcelasRefinByCoef(roundedCoef, coeficientesList);
      if (minParcelas !== null && minParcelas > 0 && qtdParcelas <= minParcelas) {
        elegivel = true;
      }
    }

    if (!elegivel) return;

    const somaParcelas = hasZeroParcela
      ? 0
      : openParcelas.reduce((acc, p) => acc + parseNum(p.valor), 0);

    const hoje = new Date();
    const saldoLiquido = hasZeroParcela
      ? 0
      : openParcelas.reduce((acc, p) => {
          const val = parseNum(p.valor);
          let dias = 0;
          if (p.vencimento) {
            const venc = new Date(p.vencimento);
            dias = Math.ceil((venc.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));
          }
          const rate = Number(p.grupo) === 2 ? 0.0022 : 0;
          const percDesconto = dias > 0 ? dias * rate : 0;
          const valorDesconto = val * percDesconto;
          return acc + (val - valorDesconto);
        }, 0);

    // Desconsidera contratos cujo saldo devedor seja maior que o valor do contrato
    // (para o Grupo 2, considera o saldo líquido; para os demais, o saldo bruto)
    const saldoParaValidacao = Number(first.grupo) === 2 ? saldoLiquido : somaParcelas;
    if (Math.round(saldoParaValidacao * 100) > Math.round(valorContrato * 100)) {
      return;
    }

    result.push({
      id: String(first.id ?? opKey),
      operacao: opKey,
      vencimento: first.vencimento || '',
      cpf: first.cpf || '',
      nome_cliente: first.nome_cliente || '',
      vendedor: first.vendedor || '',
      contrato: valorContrato,
      restam: qtdParcelas,
      coef: roundedCoef,
      parcela_valor: parcelaValor,
      troco: parseNum(first.troco),
      grupo: first.grupo !== undefined && first.grupo !== null ? String(first.grupo).trim() : '',
      codigo_cobranca: first.contacobranca ?? null,
      cod_fundo: first.fundo ? String(first.fundo) : '',
      convenio: first.convenio ? String(first.convenio) : '',
      saldo: somaParcelas,
      saldo_liquido: Number(saldoLiquido.toFixed(2)),
      cpf_valido: Boolean(first.cpf_valido),
      cliente_cadastrado: Boolean(first.cliente_cadastrado),
      data_importacao: first.data_importacao || '',
      nome_arquivo: first.nome_arquivo || ''
    });
  });

  return result.sort((a, b) => Number(a.operacao) - Number(b.operacao));
}

