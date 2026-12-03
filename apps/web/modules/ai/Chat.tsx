"use client";

import { gsap } from "gsap";
import { ArrowUp, Check, Loader2, MousePointerClick, Sparkles, Square, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatAction, ChatMsg, ChatState } from "@/lib/ai";
import { toast } from "../shell/toast";
import { aprovarAcao, cancelarResposta, enviarMensagem, novaConversa, rejeitarAcao } from "./actions";
import { HeroFx } from "@/modules/shell/HeroFx";

const SUGESTOES = [
  "Como estão as campanhas hoje?",
  "Quais campanhas estão desperdiçando dinheiro?",
  "Qual campanha tem o melhor CPA nos últimos 7 dias?",
  "Qual anúncio devo pausar?",
  "Aumente 20% o orçamento das campanhas com ROAS acima de 4.",
];
const PROVIDERS = [{ v: "auto", l: "Auto" }, { v: "claude", l: "Claude" }, { v: "codex", l: "Codex" }] as const;
const semBlocos = (s: string) => s.replace(/```domus-(action|tela)[\s\S]*?(```|$)/g, "").trim();

export function Chat({ inicial, podeEditar, sugestao, provedores }: {
  inicial: ChatState | null; podeEditar: boolean; sugestao?: string; provedores: { claude: number; codex: number };
}) {
  const router = useRouter();
  const [st, setSt] = useState<ChatState | null>(inicial);
  const [txt, setTxt] = useState(sugestao ?? "");
  const [prov, setProv] = useState(inicial?.conversation.provider_pref ?? "auto");
  const [enviando, start] = useTransition();
  const fim = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const vistos = useRef(new Set<number>());
  const ultimo = useRef("");
  const rodando = st?.conversation.status === "RUNNING" || st?.messages.some((m) => m.status === "STREAMING");

  useEffect(() => setSt(inicial), [inicial]);

  // Polling enquanto a IA responde; ao terminar, atualiza lista de conversas e notificações.
  useEffect(() => {
    if (!st || !rodando) return;
    let vivo = true;
    const t = setInterval(async () => {
      const r = await fetch(`/api/ai/conversations/${st.conversation.id}`, { cache: "no-store" });
      if (!r.ok || !vivo) return;
      const novo = (await r.json()) as ChatState;
      setSt(novo);
      if (novo.conversation.status !== "RUNNING" && !novo.messages.some((m) => m.status === "STREAMING")) router.refresh();
    }, 700);
    return () => { vivo = false; clearInterval(t); };
  }, [st?.conversation.id, rodando, router]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mensagens novas entram com GSAP. A rolagem só mexe quando o conteúdo cresceu e o usuário está perto do fim:
  // antes rolava (smooth) a cada consulta de 700 ms e brigava com quem rolava para cima.
  useLayoutEffect(() => {
    const el = lista.current;
    if (!el) return;
    const novos = Array.from(el.querySelectorAll<HTMLElement>("[data-msg]")).filter((n) => !vistos.current.has(Number(n.dataset.msg)));
    const primeira = vistos.current.size === 0;
    novos.forEach((n) => vistos.current.add(Number(n.dataset.msg)));
    if (novos.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.fromTo(novos.slice(-12), { opacity: 0, y: 16, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.6, ease: "expo.out", stagger: primeira ? 0.06 : 0.05, clearProps: "filter,transform" });
    }
    const box = el.closest<HTMLElement>(".ai-main");
    const last = st?.messages.at(-1);
    const marca = `${st?.messages.length}:${last?.content.length}:${last?.status}`;
    if (!box || marca === ultimo.current) return;
    ultimo.current = marca;
    if (primeira) box.scrollTop = box.scrollHeight;
    else if (box.scrollHeight - box.scrollTop - box.clientHeight < 280) box.scrollTo({ top: box.scrollHeight, behavior: novos.length ? "smooth" : "auto" });
  }, [st]);

  const enviar = () => {
    const t = txt.trim();
    if (!t || enviando) return;
    start(async () => {
      if (!st) {
        const r = await novaConversa({ texto: t, provider: prov });
        if (!r.ok) return toast.err(r.error);
        setTxt("");
        router.push(`/ai/${r.data}`);
        return;
      }
      const otimista: ChatMsg = { id: -Date.now(), role: "user", content: t, status: "DONE", provider: null, meta: {}, created_at: new Date().toISOString() };
      setSt({ ...st, conversation: { ...st.conversation, status: "RUNNING" }, messages: [...st.messages, otimista] });
      setTxt("");
      const r = await enviarMensagem(st.conversation.id, { texto: t, provider: prov });
      if (!r.ok) { toast.err(r.error); setSt(st); setTxt(t); }
    });
  };

  const cancelar = () => st && start(async () => {
    const r = await cancelarResposta(st.conversation.id);
    if (!r.ok) toast.err(r.error);
    router.refresh();
  });

  const semConta = provedores.claude + provedores.codex === 0;

  const ultimaUser = st?.messages.findLast((m) => m.role === "user");
  const espera = ultimaUser ? Math.max(0, Math.round((Date.now() - new Date(ultimaUser.created_at).getTime()) / 1000)) : 0;

  return (
    <div className="chx">
      {st && (
        <header className="chx-topo">
          <div className="chx-topo-in">
            <span className="chx-marca" data-busy={!!rodando} aria-hidden />
            <h1 className="chx-tit" title={st.conversation.title}>{st.conversation.title}</h1>
            <span className="chx-estado" data-on={!!rodando}>{rodando ? "Respondendo" : "Pronta"}</span>
            <span className="chx-topo-n">{st.messages.length} mensagens</span>
          </div>
        </header>
      )}
      <div className="chx-col">
        {!st ? <Vazio onPick={setTxt} /> : (
          <div className="term chx-lista" ref={lista}>
            {st.messages.map((m, i) => {
              const dia = rotuloDia(m.created_at);
              const novoDia = i === 0 || rotuloDia(st.messages[i - 1]!.created_at) !== dia;
              return (
                <Fragment key={m.id}>
                  {novoDia && <div className="chx-dia" suppressHydrationWarning><span>{dia}</span></div>}
                  <Mensagem m={m} acoes={st.actions.filter((a) => a.message_id === m.id)} podeEditar={podeEditar} onDecidiu={() => router.refresh()} />
                </Fragment>
              );
            })}
            {rodando && !st.messages.some((m) => m.status === "STREAMING") && (
              <div className="chx-pensando" suppressHydrationWarning><Sparkles aria-hidden /> Na fila do worker… <span>({espera}s)</span></div>
            )}
            <div ref={fim} style={{ height: 8 }} />
          </div>
        )}

        <div className="chx-base">
          {semConta && <p className="small" style={{ color: "rgb(var(--c-warning))", marginBottom: 8 }}>Nenhuma conta de IA conectada ainda. <Link href="/settings#ia" style={{ textDecoration: "underline" }}>Conectar ou importar em Configurações → Contas de IA</Link></p>}
          <div className="chx-comp" data-busy={!!rodando}>
            <div className="chx-comp-topo">
              <div className="chx-seg" role="radiogroup" aria-label="Modelo">
                {PROVIDERS.map((p) => (
                  <button key={p.v} role="radio" aria-checked={prov === p.v} data-active={prov === p.v} onClick={() => setProv(p.v)}
                    title={p.v === "auto" ? "Usa a próxima conta disponível (Claude ou Codex) e troca sozinho no limite" : `${p.v === "claude" ? provedores.claude : provedores.codex} conta(s) ativa(s)`}>
                    {p.v === "auto" && <Sparkles aria-hidden />}{p.l}
                  </button>
                ))}
              </div>
              <span className="chx-dica">Enter envia · Shift+Enter quebra linha</span>
            </div>
            <textarea
              value={txt} onChange={(e) => setTxt(e.target.value)} disabled={!podeEditar}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }}
              placeholder={podeEditar ? "Pergunte sobre as campanhas…" : "Seu papel é somente leitura"}
              rows={Math.min(8, Math.max(2, txt.split("\n").length))} aria-label="Mensagem para a IA"
            />
            <div className="chx-comp-pe">
              <span className="chx-dica">Mudanças só são aplicadas depois que você aprovar</span>
              {rodando ? (
                <button className="chx-btn" data-stop onClick={cancelar} title="Parar a resposta"><Square aria-hidden fill="currentColor" /> Parar</button>
              ) : (
                <button className="chx-btn" onClick={enviar} disabled={!txt.trim() || enviando || !podeEditar}>
                  {enviando ? <Loader2 className="animate-spin" aria-hidden /> : <ArrowUp aria-hidden />} Enviar
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const hora = (d: string) => new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
function rotuloDia(d: string) {
  const dt = new Date(d), hoje = new Date();
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  if (dt.toDateString() === hoje.toDateString()) return "Hoje";
  if (dt.toDateString() === ontem.toDateString()) return "Ontem";
  return dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: dt.getFullYear() === hoje.getFullYear() ? undefined : "numeric" });
}

export const Mensagem = memo(MensagemBase, (a, b) => a.m.content === b.m.content && a.m.status === b.m.status && a.podeEditar === b.podeEditar && a.nota === b.nota
  && a.acoes.length === b.acoes.length && a.acoes.every((x, i) => x.status === b.acoes[i]!.status && x.error === b.acoes[i]!.error));

function MensagemBase({ m, acoes, podeEditar, onDecidiu, semMeta, nota }: { m: ChatMsg; acoes: ChatAction[]; podeEditar: boolean; onDecidiu: () => void; semMeta?: boolean; nota?: string }) {
  if (m.role === "user") return (
    <div className="term-msg" data-msg={m.id}>
      <div className="term-user">{!semMeta && <div className="chx-quem"><b>Você</b><time suppressHydrationWarning>{hora(m.created_at)}</time></div>}{m.content}</div>
    </div>
  );
  if (m.role === "system") return <div className="term-msg term-sys" data-msg={m.id}>{m.content}</div>;
  const meta = m.meta as { account?: string; model?: string; outputTokens?: number; costUsd?: number | null; durationMs?: number; error?: string; switches?: string[] };
  const corpo = semBlocos(m.content);
  return (
    <div className="term-msg" data-msg={m.id}>
      {meta.switches?.map((s, i) => <div key={i} className="term-sys" style={{ marginBottom: 8 }}>{s}. Continuando em outra conta…</div>)}
      <div className={`term-ai ${m.status === "ERROR" ? "err" : ""}`}>
        <div style={{ minWidth: 0, flex: 1 }}>
          {!semMeta && <div className="chx-quem"><b>{m.provider === "codex" ? "Codex" : m.provider === "claude" ? "Claude" : "IA"}</b><time suppressHydrationWarning>{hora(m.created_at)}</time></div>}
          {corpo ? (
            <div className="md">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{corpo}</ReactMarkdown>
              {m.status === "STREAMING" && <span className="caret" aria-hidden />}
            </div>
          ) : m.status === "STREAMING" ? (
            <span className="subtle" style={{ display: "inline-flex", gap: 10, alignItems: "center" }}><span className="spinner-dots"><i /><i /><i /></span>Pensando…</span>
          ) : null}
          {nota && <div className="ai-nota" role="status"><MousePointerClick size={14} aria-hidden />{nota}</div>}
          {m.status === "ERROR" && <p className="error-text" style={{ marginTop: 6 }}>{meta.error ?? "Falha na resposta"}</p>}
          {acoes.length > 0 && <div className="stack" style={{ gap: 8, marginTop: 12 }}>{acoes.map((a) => <AcaoCard key={a.id} a={a} podeEditar={podeEditar} onDecidiu={onDecidiu} />)}</div>}
          {m.status === "DONE" && !semMeta && (
            <div className="subtle" style={{ fontSize: 11, marginTop: 8 }}>
              {[m.provider, meta.account, meta.model, meta.outputTokens != null && `${meta.outputTokens} tokens`, meta.durationMs != null && `${(meta.durationMs / 1000).toFixed(1)} s`, meta.costUsd != null && `US$ ${meta.costUsd.toFixed(4)}`].filter(Boolean).join(" · ")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const STATUS_ACAO: Record<string, string> = { EXECUTED: "Aprovada e aplicada", REJECTED: "Cancelada", FAILED: "Falhou", EXECUTING: "Aplicando…" };

function AcaoCard({ a, podeEditar, onDecidiu }: { a: ChatAction; podeEditar: boolean; onDecidiu: () => void }) {
  const [pend, start] = useTransition();
  const [status, setStatus] = useState(a.status);
  const ref = useRef<HTMLDivElement>(null);
  const post = a.type === "CRIAR_POST_INSTAGRAM";
  const zap = a.type.startsWith("WHATSAPP_");
  const pronto = a.type === "WHATSAPP_ENVIAR" ? "Mensagem na fila de envio do WhatsApp" : a.type === "WHATSAPP_RASCUNHO" ? "Rascunho deixado na conversa"
    : a.type === "CRIAR_MODELO_MENSAGEM" ? "Modelo criado" : zap ? "Feito na conversa" : null;
  useEffect(() => setStatus(a.status), [a.status]);
  const decidir = (aprovar: boolean) => start(async () => {
    const r = aprovar ? await aprovarAcao(a.id) : await rejeitarAcao(a.id);
    if (!r.ok) { toast.err(r.error); setStatus("FAILED"); }
    else {
      setStatus(aprovar ? "EXECUTED" : "REJECTED");
      toast.ok(!aprovar ? "Proposta cancelada" : post ? "Post aprovado: a arte é gerada e vai para o seu WhatsApp aprovar" : pronto ?? "Mudança aplicada e registrada na auditoria");
      if (aprovar) gsap.fromTo(ref.current, { boxShadow: "0 0 0 0 rgb(168 85 255 / 0.7)" }, { boxShadow: "0 0 0 18px rgb(168 85 255 / 0)", duration: 0.9, ease: "power2.out" });
    }
    onDecidiu();
  });
  return (
    <div ref={ref} className="action-card" data-status={status}>
      <div className="action-card-row">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 650 }}>{a.summary}</div>
          {a.reason && <div className="muted small" style={{ marginTop: 2 }}>{a.reason}</div>}
          {status === "FAILED" && a.error && <div className="error-text" style={{ marginTop: 4 }}>{a.error}</div>}
          {post && status === "EXECUTED" && <Link href="/conteudos" className="small" style={{ display: "inline-block", marginTop: 4, color: "rgb(var(--c-brand))" }}>Acompanhar em Conteúdos →</Link>}
          {(zap || a.type === "CRIAR_MODELO_MENSAGEM") && status === "EXECUTED" && (
            <Link href={a.numero ? `/crm?c=${a.numero}` : "/crm/config"} className="small" style={{ display: "inline-block", marginTop: 4, color: "rgb(var(--c-brand))" }}>{a.numero ? "Abrir a conversa →" : "Ver em Modelos →"}</Link>
          )}
        </div>
        {status === "PENDING_APPROVAL" && podeEditar ? (
          <div className="cluster action-card-btns" style={{ gap: 6, flexWrap: "nowrap" }}>
            <button className="btn btn-ghost btn-xs" onClick={() => decidir(false)} disabled={pend}><X aria-hidden /> Cancelar</button>
            <button className="btn btn-primary btn-xs" onClick={() => decidir(true)} disabled={pend}>{pend ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Aprovar</button>
          </div>
        ) : (
          <span className={`badge ${status === "EXECUTED" ? "badge-brand" : status === "FAILED" ? "badge-error" : status === "PENDING_APPROVAL" ? "badge-warning" : ""}`}>
            {post && status === "EXECUTED" ? "Na fila de produção" : STATUS_ACAO[status] ?? "Aguardando aprovação"}
          </span>
        )}
      </div>
    </div>
  );
}

/** Estado inicial: título com digitação animada percorrendo as perguntas de exemplo da spec. */
function Vazio({ onPick }: { onPick: (t: string) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) { if (el) el.textContent = SUGESTOES[0]!; return; }
    const tl = gsap.timeline({ repeat: -1 });
    for (const s of SUGESTOES) {
      const o = { n: 0 };
      tl.to(o, { n: s.length, duration: s.length * 0.035, ease: "none", onUpdate: () => { el.textContent = s.slice(0, Math.round(o.n)); } })
        .to({}, { duration: 1.6 })
        .to(o, { n: 0, duration: s.length * 0.012, ease: "none", onUpdate: () => { el.textContent = s.slice(0, Math.round(o.n)); } });
    }
    return () => { tl.kill(); };
  }, []);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", paddingBlock: "4vh" }}>
    <div className="ia-vazio">
      <HeroFx />
      <div className="eyebrow" data-enter>AI Analyst</div>
      <h1 data-enter>
        <span className="ia-prompt">❯ </span><span ref={ref} /><span className="caret" aria-hidden />
      </h1>
      <p data-enter>
        A IA lê as métricas do workspace a cada mensagem. Quando sugerir pausar, ativar ou mudar orçamento, a proposta aparece como um cartão e só é aplicada depois que você aprovar.
      </p>
      <div className="cluster" style={{ gap: 8 }} data-enter>
        {SUGESTOES.map((s) => <button key={s} className="chip" onClick={() => onPick(s)}>{s}</button>)}
      </div>
    </div>
    </div>
  );
}
