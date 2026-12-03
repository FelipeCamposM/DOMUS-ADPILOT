import { db } from "@domus-ads/core";
import { conexoes, contas, transacoes } from "@domus-ads/core/financeiro-db";
import { geral, somarMeses } from "@domus-ads/core/financeiro";
import { Geral } from "@/modules/financeiro/Geral";
import type { Analise } from "@/modules/financeiro/Abas";
import { ABAS_GERAL, type AbaGeral } from "@/modules/financeiro/lista-abas";

export const metadata = { title: "Financeiro · Tudo junto" };

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()); // AAAA-MM-DD

/** Todas as contas PF + PJ juntas: saldos, dívida dos cartões, saídas, entradas e análises (admin da plataforma já checado no layout). */
export default async function GeralPage({ searchParams }: { searchParams: Promise<{ mes?: string; aba?: string }> }) {
  const sp = await searchParams;
  const hoje = hojeSP();
  const mesHoje = `${hoje.slice(0, 7)}-01`;
  const mes = /^\d{4}-\d{2}$/.test(sp.mes ?? "") && sp.mes! >= "2000-01" && `${sp.mes}-01` <= mesHoje ? `${sp.mes}-01` : mesHoje;
  const desde = somarMeses(mes, -11);
  const sql = db();
  const [pf, pj, cts, cons, analises, ia, faturas] = await Promise.all([
    transacoes(sql, "PF", desde), transacoes(sql, "PJ", desde), contas(sql), conexoes(sql),
    sql<Analise[]>`select id, mes::text, pergunta, resposta, status, erro, created_at::text from ads.fin_analises where pessoa = 'GERAL' order by created_at desc limit 10`,
    sql`select 1 from ads.ai_accounts where status = 'ACTIVE' limit 1`,
    // fatura fechada (Pluggy /bills) + o que já entrou no ciclo em aberto (compras sem fatura depois da última fatura fechada)
    sql<{ id: string; fatura: string | null; vence: string | null; aberta: string | null }[]>`
      select c.id, c.fatura_valor as fatura, c.fatura_vence::text as vence,
        (select sum(case when t.tipo = 'debito' then t.valor else -t.valor end) from ads.fin_transacoes t
          where t.conta_id = c.id and t.fatura_id is null and t.natureza in ('gasto', 'estorno')
            and t.data > coalesce((select max(x.data) from ads.fin_transacoes x where x.conta_id = c.id and x.fatura_id is not null), '1900-01-01')) as aberta
      from ads.fin_contas c where c.tipo = 'CREDIT'`,
  ]);
  const cent = (v: string | null) => (v == null ? null : Math.round(Number(v) * 100));
  const fat = new Map(faturas.map((f) => [f.id, f]));
  const visiveis = cts.filter((c) => !c.oculta);
  const g = geral(visiveis.map((c) => ({ ...c, nome: c.apelido || c.banco || c.nome })), [...pf, ...pj], mes, hoje);
  const aba = ABAS_GERAL.some(([v]) => v === sp.aba) ? (sp.aba as AbaGeral) : "saldos";
  return (
    <Geral key={mes} abaInicial={aba} d={{
      mes, mesHoje, hoje, g,
      contas: visiveis.map((c) => ({ id: c.id, tipo: c.tipo, pessoa: c.pessoa, nome: c.apelido || c.banco || c.nome, detalhe: `${c.nome}${c.numero ? ` · ${c.numero}` : ""}`,
        banco: c.banco ?? "", cor: c.banco_cor, logo: c.banco_logo, saldo: c.saldo, limite: c.limite, usado: c.limite_usado,
        fecha: c.dia_fechamento, vence: c.dia_vencimento, final: c.numero?.slice(-4) ?? null, bandeira: c.bandeira,
        fatura: cent(fat.get(c.id)?.fatura ?? null), faturaVence: fat.get(c.id)?.vence ?? null, aberta: cent(fat.get(c.id)?.aberta ?? null) })),
      analises, iaPronta: ia.length > 0,
      ultimaSync: cons.map((c) => c.ultima_sync).filter(Boolean).sort().at(-1) ?? null,
    }} />
  );
}
