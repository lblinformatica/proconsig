export interface Coeficiente {
  id: string;
  prazo: number;
  coef_min: number;
  coef_max: number;
  min_parcelas_refin?: number | null;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
}

/**
 * Retorna o coeficiente ativo correspondente ao valor informado.
 */
export function findCoeficienteMatch(coef: number, coeficientes: Coeficiente[]): Coeficiente | undefined {
  if (!coef || isNaN(coef) || !Array.isArray(coeficientes)) return undefined;
  const rounded = Math.round(coef * 1000) / 1000;
  return coeficientes.find(c => {
    if (c.ativo === false) return false;
    const min = Number(c.coef_min);
    const max = Number(c.coef_max);
    return rounded >= min && rounded <= max;
  });
}

/**
 * Retorna o prazo correspondente com base na tabela de coeficientes dinâmicos do banco de dados.
 * @param coef Coeficiente calculado (numérico, ex: 0.380)
 * @param coeficientes Lista de coeficientes ativos vinda do Supabase
 */
export function getPrazoByCoef(coef: number, coeficientes: Coeficiente[]): number | string {
  const match = findCoeficienteMatch(coef, coeficientes);
  return match ? match.prazo : '';
}

/**
 * Retorna o mínimo de parcelas refinanciáveis para o intervalo de coeficiente informado.
 */
export function getMinParcelasRefinByCoef(coef: number, coeficientes: Coeficiente[]): number | null {
  const match = findCoeficienteMatch(coef, coeficientes);
  if (!match || match.min_parcelas_refin === undefined || match.min_parcelas_refin === null) {
    return null;
  }
  return Number(match.min_parcelas_refin);
}
