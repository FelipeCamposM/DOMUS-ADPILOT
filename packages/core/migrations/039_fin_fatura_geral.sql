-- Fatura fechada do cartão vinda da Pluggy (/bills): valor oficial e vencimento.
-- "limite_usado" é a dívida toda (inclui compras depois do fechamento e parcelas futuras), não a fatura.
alter table ads.fin_contas add column if not exists fatura_valor numeric(14, 2);
alter table ads.fin_contas add column if not exists fatura_vence date;

-- Análise com IA de "Tudo junto" (PF + PJ) na Visão geral do Financeiro
alter table ads.fin_analises drop constraint if exists fin_analises_pessoa_check;
alter table ads.fin_analises add constraint fin_analises_pessoa_check check (pessoa in ('PF', 'PJ', 'GERAL'));
