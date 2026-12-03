"use client";

import { nomeMes, type Insight } from "@domus-ads/core/financeiro";
import { ArrowUp, CircleAlert, CircleCheck, History, Info, Sparkles, Trash2, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Analise } from "./Abas";
import { analisarComIA, removerAnalise } from "./actions";

const SUGESTOES = [
  "Quanto da minha renda já está comprometida?",
  "Onde eu corto R$ 500 por mês?",
  "Quanto posso tirar da empresa com segurança?",
  "Monte um orçamento para o próximo mês",
];
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const rotuloMes = (mes: string) => `${nomeMes(mes).replace(/^./, (c) => c.toUpperCase())}/${mes.slice(2, 4)}`;

/** Análise com IA da visão "Tudo junto" (PF + PJ): botão grande para o mês até agora, pergunta livre e as respostas. */
export function ContadorIA({ mes, atual, analises, iaPronta }: { mes: string; atual: boolean; analises: Analise[]; iaPronta: boolean }) {
  const router = useRouter();
  const [pergunta, setPergunta] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [indo, start] = useTransition();
  const gerando = analises.some((a) => a.status === "gerando");
  const [ultima, ...anteriores] = analises;
  const nome = nomeMes(mes);

  // enquanto a IA escreve, a página se atualiza sozinha
  useEffect(() => {
    if (!gerando) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [gerando, router]);

  const pedir = (p?: string) => start(async () => {
    const r = await analisarComIA({ pessoa: "GERAL", mes, pergunta: p?.trim() || undefined });
    setErro(r.ok ? null : r.error);
    if (r.ok) { setPergunta(""); router.refresh(); }
  });
  const bloqueado = indo || gerando || !iaPronta;

  return (
    <section className="fia" data-gerando={gerando || undefined}>
      <div className="fia-fundo" aria-hidden><i /><i /><i /></div>
      <div className="fia-topo">
        <span className="fia-orbe" aria-hidden><Sparkles /></span>
        <div style={{ minWidth: 0 }}>
          <span className="fia-eyebrow">Seu contador com IA · PF + PJ</span>
          <h2>{atual ? <>Como está <em>{nome}</em> até agora?</> : <>Como foi <em>{nome}</em>?</>}</h2>
          <p>{atual
            ? "A IA lê seus bancos e cartões do mês em andamento, compara com os meses anteriores, projeta o fechamento e diz onde agir."
            : "A IA lê seus bancos e cartões do mês, compara com os anteriores e diz o que deu certo, o que pesou e o que fazer."}</p>
        </div>
      </div>

      <div className="fia-acoes">
        <button className="fia-btn" disabled={bloqueado} onClick={() => pedir()}>
          <Sparkles aria-hidden />{gerando ? "Analisando…" : atual ? `Analisar ${nome} até agora` : `Analisar ${nome}`}
        </button>
        <form className="fia-pergunta" onSubmit={(e) => { e.preventDefault(); if (pergunta.trim()) pedir(pergunta); }}>
          <input value={pergunta} onChange={(e) => setPergunta(e.target.value)} maxLength={1000} placeholder="Ou pergunte algo específico ao contador…" aria-label="Pergunta para a IA" disabled={!iaPronta} />
          <button type="submit" aria-label="Perguntar" disabled={bloqueado || !pergunta.trim()}><ArrowUp aria-hidden /></button>
        </form>
      </div>
      <div className="fia-sug">{SUGESTOES.map((s) => <button key={s} onClick={() => setPergunta(s)} disabled={!iaPronta}>{s}</button>)}</div>
      {!iaPronta && <p className="fia-nota">Conecte uma conta de IA em Configurações → Contas de IA para usar.</p>}
      {erro && <p className="fia-erro" role="alert"><X aria-hidden />{erro}</p>}

      {ultima && <Resposta a={ultima} destaque onApagar={() => start(async () => { await removerAnalise(ultima.id); router.refresh(); })} />}

      {anteriores.length > 0 && (
        <details className="fia-hist">
          <summary><History aria-hidden /> Análises anteriores ({anteriores.length})</summary>
          {anteriores.map((a) => <Resposta key={a.id} a={a} onApagar={() => start(async () => { await removerAnalise(a.id); router.refresh(); })} />)}
        </details>
      )}
    </section>
  );
}

function Resposta({ a, destaque, onApagar }: { a: Analise; destaque?: boolean; onApagar: () => void }) {
  return (
    <article className="fia-resp" data-destaque={destaque || undefined} data-status={a.status}>
      <header>
        <span><b>{rotuloMes(a.mes)}</b>{a.pergunta ? <> · “{a.pergunta}”</> : " · análise completa"}</span>
        <span className="fia-resp-dir">
          <small suppressHydrationWarning>{quando(a.created_at)}</small>
          <button onClick={onApagar} aria-label="Apagar análise" title="Apagar"><Trash2 aria-hidden /></button>
        </span>
      </header>
      {a.status === "gerando" && (
        <div className="fia-lendo">
          <span className="fia-scan" aria-hidden />
          <span className="fia-lendo-txt"><Sparkles aria-hidden /> A IA está lendo seus números…</span>
          <span className="fia-linhas" aria-hidden><i /><i /><i /></span>
        </div>
      )}
      {a.status === "erro" && <p className="fia-erro"><X aria-hidden />{a.erro}</p>}
      {a.resposta && <div className="md fia-md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{a.resposta}</ReactMarkdown></div>}
    </article>
  );
}

const NIVEL = {
  alerta: { I: TriangleAlert, rot: "Alerta" },
  atencao: { I: CircleAlert, rot: "Atenção" },
  info: { I: Info, rot: "Informação" },
  bom: { I: CircleCheck, rot: "Bom sinal" },
} as const;

/** "O que chama atenção": achados calculados pelo código, em cartões coloridos pelo nível. */
export function Atencao({ itens, mes }: { itens: Insight[]; mes: string }) {
  const conta = (n: Insight["nivel"]) => itens.filter((i) => i.nivel === n).length;
  return (
    <section className="fat">
      <header className="fat-cab">
        <div>
          <h3>O que chama atenção</h3>
          <span>{mes} · calculado direto das contas, sem IA</span>
        </div>
        <div className="fat-cont">
          {(["alerta", "atencao", "bom"] as const).map((n) => conta(n) > 0 && <span key={n} data-nivel={n}>{conta(n)} {NIVEL[n].rot.toLowerCase()}{conta(n) > 1 && n !== "atencao" ? "s" : ""}</span>)}
        </div>
      </header>
      {!itens.length ? (
        <div className="fat-vazio"><CircleCheck aria-hidden /> Nada fora do normal neste mês.</div>
      ) : (
        <ul className="fat-grade">
          {itens.map((i) => {
            const { I, rot } = NIVEL[i.nivel];
            return (
              <li key={i.id} data-nivel={i.nivel}>
                <span className="fat-ic"><I aria-hidden /></span>
                <div>
                  <em>{rot}</em>
                  <b>{i.titulo}</b>
                  <p>{i.texto}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
