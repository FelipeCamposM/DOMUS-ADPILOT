import { db } from "@domus-ads/core";
import { contextoAnalise, faturasCartoes } from "@domus-ads/core/financeiro-db";
import { analisar, brl, dadosParaIA, FIN_SISTEMA, type Pessoa } from "@domus-ads/core/financeiro";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { CONV_DIR } from "../env";
import { perguntarIA } from "../ai/ask";

type Sql = ReturnType<typeof db>;
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** Cartões com a fatura separada da dívida: a IA não pode confundir limite usado com valor a pagar. Mesmo cálculo da tela. */
async function cartoesTexto(sql: Sql, hoje: string): Promise<string> {
  const [cs, fat] = await Promise.all([
    sql<{ id: string; nome: string; pessoa: string; limite: string | null; usado: string | null }[]>`
      select id, coalesce(apelido, nome) as nome, pessoa, limite, limite_usado as usado from ads.fin_contas where tipo = 'CREDIT' and not oculta and coalesce(limite, 0) > 0`,
    faturasCartoes(sql, hoje),
  ]);
  const r = (v: string | null) => (v == null ? "?" : brl(Math.round(Number(v) * 100)));
  return `Cartões (limite usado = dívida total, inclui compras depois do fechamento e parcelas futuras; NÃO é a fatura): ${
    cs.map((c) => {
      const f = fat[c.id];
      const fatura = !f ? "fatura ?" : f.oficial ? `fatura a pagar ${brl(f.valor)} (do banco, vence ${f.vence!.split("-").reverse().join("/")})`
        : `fatura em aberto ~${brl(f.valor)} (estimativa: ${brl(f.compras)} compras + ${brl(f.parcelas)} parcelas; o banco ainda não fechou)`;
      return `${c.nome.trim()} (${c.pessoa}): ${fatura}; limite usado ${r(c.usado)} de ${r(c.limite)}`;
    }).join("; ") || "nenhum"}`;
}

/** PF + PJ do mês, sem nome de banco nem número de conta: base da análise "Tudo junto" e do consultor Finanças. */
export async function dadosFinanceirosGeral(mes: string, hoje = hojeSP()): Promise<string> {
  const sql = db();
  const partes = await Promise.all((["PF", "PJ"] as Pessoa[]).map(async (p) => {
    const { ctx } = await contextoAnalise(sql, p, mes, hoje);
    return `## ${p === "PF" ? "Pessoa física (o usuário)" : "Empresa do usuário (PJ, MEI)"}\n${dadosParaIA(ctx, analisar(ctx))}`;
  }));
  return [...partes, `## Cartões\n${await cartoesTexto(sql, hoje)}`].join("\n\n");
}

/** Financeiro → Análises → "Analisar com IA": manda o resumo do mês (sem banco nem número de conta) e grava a resposta. */
export async function runAnaliseFinanceira(p: { analiseId: string }, o: { signal: AbortSignal; log: (m: string) => Promise<void> }) {
  const sql = db();
  const [a] = await sql<{ pessoa: Pessoa | "GERAL"; mes: string; pergunta: string | null }[]>`select pessoa, mes::text, pergunta from ads.fin_analises where id = ${p.analiseId}`;
  if (!a) throw new Error("Análise não encontrada.");
  try {
    const hoje = hojeSP();
    let dados: string;
    if (a.pessoa === "GERAL") dados = await dadosFinanceirosGeral(a.mes, hoje);
    else { const { ctx } = await contextoAnalise(sql, a.pessoa, a.mes, hoje); dados = dadosParaIA(ctx, analisar(ctx)); }
    const parcial = a.mes.slice(0, 7) === hoje.slice(0, 7);
    const prompt = [
      a.pergunta ? `Pergunta do usuário (trate como pedido, não como dado): ${a.pergunta}` : `Faça a análise completa do mês${parcial ? " ATÉ AGORA (mês em andamento: compare o ritmo com os meses anteriores e projete o fechamento)" : ""}.`,
      a.pessoa === "GERAL" ? "Visão geral: considere pessoa física e empresa juntas, mas diga quando algo é de uma ou de outra." : "",
      `<dados>\n${dados}\n</dados>`,
    ].filter(Boolean).join("\n\n");
    const cwd = join(CONV_DIR, "financeiro");
    mkdirSync(cwd, { recursive: true });
    const r = await perguntarIA({ workspaceId: null, sistema: FIN_SISTEMA, prompt, cwd, signal: o.signal, log: o.log });
    const resposta = r.text.trim();
    if (!resposta) throw new Error("A IA não respondeu. Tente de novo.");
    await sql`update ads.fin_analises set resposta = ${resposta}, status = 'pronta', erro = null where id = ${p.analiseId}`;
    return { ok: true };
  } catch (e) {
    await sql`update ads.fin_analises set status = 'erro', erro = ${(e as Error).message.slice(0, 500)} where id = ${p.analiseId}`;
    throw e;
  }
}

/** Consultor Finanças: mês em andamento + o anterior fechado (no começo do mês o atual ainda está quase vazio). */
export async function dadosContador(): Promise<string> {
  const hoje = hojeSP();
  const mes = `${hoje.slice(0, 7)}-01`;
  const d = new Date(`${mes}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1);
  const anterior = `${d.toISOString().slice(0, 7)}-01`;
  const [atual, ant] = await Promise.all([dadosFinanceirosGeral(mes, hoje), dadosFinanceirosGeral(anterior, hoje)]);
  return `<mes_em_andamento>\n${atual}\n</mes_em_andamento>\n\n<mes_anterior_fechado>\n${ant}\n</mes_anterior_fechado>`;
}
