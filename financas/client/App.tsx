import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MutableRefObject, type ReactNode } from "react";
import { lerValor } from "../server/parser.ts"; // a mesma leitura do servidor
import { api, brl, Unauthorized, type Ingested, type Kind, type Meta, type Summary, type Tx } from "./api.ts";

const TZ = "America/Sao_Paulo";
const thisMonth = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()).slice(0, 7);
const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthLabel = (m: string, short = false) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("pt-BR", short ? { month: "short" } : { month: "long", year: "numeric" });
};
const dayLabel = (iso: string, year = false) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "short", year: year ? "numeric" : undefined });
const KIND_LABEL: Record<Kind, string> = { expense: "Saída", income: "Entrada", transfer: "Investimento" };
const signed = (t: Pick<Tx, "kind" | "amount_cents">) =>
  `${t.kind === "income" ? "+" : t.kind === "expense" ? "−" : ""}${brl(t.amount_cents)}`;

type Tab = "resumo" | "lancamentos" | "automacao";
type Sheet = { mode: "new" } | { mode: "edit"; tx: Tx } | { mode: "paste" } | null;
/** O que a janela aberta tem a perder: texto digitado ou um envio em andamento. */
type Guarda = MutableRefObject<{ mudou: boolean; enviando: boolean }>;

export function App() {
  const [auth, setAuth] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  // Só o servidor diz que a sessão acabou; sem resposta dele, não peça a senha.
  const check = useCallback(() => {
    setError("");
    api<{ authenticated: boolean }>("/me").then((r) => setAuth(r.authenticated), (err) => setError((err as Error).message || "Algo deu errado"));
  }, []);
  useEffect(check, [check]);
  if (error) return <div className="center"><p className="error" role="alert">{error}</p><button className="secondary retry" onClick={check}>Tentar de novo</button></div>;
  if (auth === null) return (
    <div className="app">
      <header><span className="icon" /><h1>{monthLabel(thisMonth())}</h1><span className="icon" /></header>
      <main><ResumoVazio /></main>
    </div>
  );
  if (!auth) return <Login onDone={() => setAuth(true)} />;
  return <Main onLogout={() => setAuth(false)} />;
}

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { await api("/login", { method: "POST", body: { password } }); onDone(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <form className="center login" onSubmit={submit}>
      <img src="/icon.svg" alt="" width={72} height={72} />
      <h1>Finanças</h1>
      <input type="password" autoComplete="current-password" placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy || !password}>{busy ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}

function Main({ onLogout }: { onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>("resumo");
  const [month, setMonth] = useState(thisMonth);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [txs, setTxs] = useState<Tx[] | null>(null);
  const [review, setReview] = useState(false); // lista de pendências de todos os meses
  const [meta, setMeta] = useState<Meta | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [error, setError] = useState("");
  const [metaError, setMetaError] = useState("");
  const guarda: Guarda = useRef({ mudou: false, enviando: false });
  const origem = useRef<HTMLElement | null>(null);
  const aberta = useRef(false); // há uma janela aberta
  aberta.current = sheet !== null;
  const expirou = useRef(false);

  const pedido = useRef(0); // só vale a resposta do último pedido
  const load = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const [s, t] = await Promise.all([api<Summary>(`/summary?month=${month}`), api<Tx[]>(review ? "/transactions?review=1" : `/transactions?month=${month}`)]);
      if (n !== pedido.current) return;
      setSummary(s); setTxs(t); setError("");
    } catch (err) {
      if (n !== pedido.current) return;
      // Com a janela aberta, sair agora apagaria o que está sendo digitado: ela mesma pede a senha.
      if (err instanceof Unauthorized && aberta.current) expirou.current = true;
      else if (err instanceof Unauthorized) onLogout(); else setError((err as Error).message);
    }
  }, [month, review, onLogout]);

  useEffect(() => { load(); }, [load]);
  const loadMeta = useCallback(() => {
    setMetaError("");
    api<Meta>("/meta").then(setMeta, (err) => { if (err instanceof Unauthorized) expirou.current = true; setMetaError((err as Error).message || "Não consegui carregar."); });
  }, []);
  // Se as contas e categorias falharam ao abrir, tenta de novo quando alguém precisa delas.
  const needsMeta = sheet !== null || tab === "automacao";
  useEffect(() => { if (!meta) loadMeta(); }, [meta, needsMeta, loadMeta]);

  const open = (s: Sheet) => {
    origem.current = document.activeElement as HTMLElement | null;
    guarda.current = { mudou: false, enviando: false };
    setSheet(s);
  };
  const close = () => {
    if (guarda.current.enviando) return;
    if (guarda.current.mudou && !confirm("Fechar e perder o que você digitou?")) return;
    setSheet(null);
    if (expirou.current) { expirou.current = false; aberta.current = false; load(); }
  };
  useEffect(() => {
    if (!sheet) { origem.current?.focus(); return; }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet]);
  // Lançamentos chegam pelo Atalho com o app fechado: recarrega ao voltar para ele.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  /** Confirmar uma revisão sem mudar nada: tira o ⚠ na hora; se o servidor falhar, devolve e avisa. */
  const confirmTx = async (tx: Tx) => {
    const mark = (needs_review: boolean) => {
      setTxs((l) => l && l.map((t) => (t.id === tx.id ? { ...t, needs_review } : t)));
      setSummary((s) => s && { ...s, needsReview: Math.max(0, s.needsReview + (needs_review ? 1 : -1)) });
    };
    mark(false); setSheet(null); setError("");
    try { await api(`/transactions/${tx.id}`, { method: "PATCH", body: { needs_review: false } }); }
    catch (err) {
      mark(true);
      if (err instanceof Unauthorized) onLogout(); else setError(`“${tx.description}” continua para revisar. ${(err as Error).message}`);
    }
  };
  const goReview = (on: boolean) => { if (on !== review) { setTxs(null); setError(""); setReview(on); } };
  const goMonth = (m: string) => { goReview(false); setSummary(null); setTxs(null); setError(""); setMonth(m); };

  return (
    <div className="app">
      <header>
        <button className="icon" aria-label="Mês anterior" onClick={() => goMonth(shiftMonth(month, -1))}>‹</button>
        <h1>{review && tab === "lancamentos" ? "Para revisar" : monthLabel(month)}</h1>
        <button className="icon" aria-label="Próximo mês" disabled={month >= thisMonth()} onClick={() => goMonth(shiftMonth(month, 1))}>›</button>
      </header>

      <main>
        {error && <div className="copy"><p className="error" role="alert">{error}</p><button onClick={load}>Tentar de novo</button></div>}
        {tab === "resumo" && (summary ? <Resumo s={summary} onReview={() => { goReview(true); setTab("lancamentos"); }} /> : !error && <ResumoVazio />)}
        {tab === "lancamentos" && (txs ? <Lancamentos txs={txs} allMonths={review} onMonth={() => goReview(false)} monthName={monthLabel(month)} onOpen={(tx) => open({ mode: "edit", tx })} /> : !error && <ListaVazia />)}
        {tab === "automacao" && <Automacao token={meta?.ingestToken ?? ""} tokenError={metaError} onRetry={loadMeta} onPaste={() => open({ mode: "paste" })} onLogout={async () => { await api("/logout", { method: "POST" }); onLogout(); }} />}
      </main>

      <button className="fab" aria-label="Novo lançamento" onClick={() => open({ mode: "new" })}>+</button>
      <nav>
        {([["resumo", "Resumo"], ["lancamentos", "Lançamentos"], ["automacao", "Automação"]] as [Tab, string][]).map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => { goReview(false); setTab(id); }}>{label}</button>
        ))}
      </nav>

      {sheet && (
        <div className="backdrop" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="sheet" role="dialog" aria-modal="true">
            {sheet.mode === "paste"
              ? <PasteForm guarda={guarda} onClose={close} onSaved={load} />
              : !meta
              ? <MetaWait error={metaError} onRetry={loadMeta} onClose={close} />
              : <TxForm guarda={guarda} meta={meta} tx={sheet.mode === "edit" ? sheet.tx : null} onClose={close} onConfirm={confirmTx} onSaved={() => { setSheet(null); load(); loadMeta(); }} />}
          </div>
        </div>
      )}
    </div>
  );
}

/** A janela já abre no toque; o formulário entra quando as contas e categorias chegarem. */
function MetaWait({ error, onRetry, onClose }: { error: string; onRetry: () => void; onClose: () => void }) {
  return (
    <>
      <div className="sheet-head"><h2>Lançamento</h2><button type="button" className="icon" aria-label="Fechar" autoFocus onClick={onClose}>✕</button></div>
      {error
        ? <><p className="error" role="alert">Não consegui carregar as contas e categorias. {error}</p><div className="actions"><button className="primary" onClick={onRetry}>Tentar de novo</button></div></>
        : <p className="muted" role="status">Carregando…</p>}
    </>
  );
}

const Bloco = ({ ch }: { ch: number }) => <span className="bloco" style={{ width: `${ch}ch` }}>&nbsp;</span>;

/** Mesmas caixas do resumo, sem os números: a página não pula quando eles chegam. */
function ResumoVazio() {
  return (
    <>
      <section className="tiles" role="status" aria-label="Carregando o mês">
        <div className="tile wide"><span className="label">Saldo do mês</span><strong className="hero"><Bloco ch={9} /></strong></div>
        <div className="tile"><span className="label">Entradas</span><strong><Bloco ch={9} /></strong></div>
        <div className="tile"><span className="label">Saídas</span><strong><Bloco ch={9} /></strong></div>
      </section>
      <section className="card" aria-hidden="true">
        <h2>Gastos por categoria</h2>
        <ul className="bars">{[12, 9, 11, 8].map((ch) => <li key={ch}><div className="bar-head"><Bloco ch={ch} /><Bloco ch={8} /></div><div className="track" /></li>)}</ul>
      </section>
      <section className="card" aria-hidden="true">
        <h2>Últimos 6 meses</h2>
        <div className="legend"><span><i className="sw in" />Entradas</span><span><i className="sw out" />Saídas</span></div>
        <div className="cols" />
      </section>
    </>
  );
}

function ListaVazia() {
  return (
    <section className="card list" role="status" aria-label="Carregando os lançamentos">
      <h2><Bloco ch={14} /></h2>
      {[16, 12, 18, 10, 14].map((ch) => (
        <div className="tx" key={ch}>
          <span className="tx-main"><span className="tx-desc"><Bloco ch={ch} /></span><span className="tx-sub"><Bloco ch={20} /></span></span>
          <Bloco ch={8} />
        </div>
      ))}
    </section>
  );
}

function Resumo({ s, onReview }: { s: Summary; onReview: () => void }) {
  const balance = s.income - s.expense;
  const maxCat = Math.max(1, ...s.categories.map((c) => c.total));
  const maxHist = Math.max(1, ...s.history.flatMap((h) => [h.income, h.expense]));
  return (
    <>
      <section className="tiles">
        <div className="tile wide">
          <span className="label">Saldo do mês</span>
          <strong className="hero">{balance < 0 ? "−" : ""}{brl(Math.abs(balance))}</strong>
        </div>
        <div className="tile"><span className="label">Entradas</span><strong>{brl(s.income)}</strong></div>
        <div className="tile"><span className="label">Saídas</span><strong>{brl(s.expense)}</strong></div>
        {s.invested > 0 && <div className="tile wide row"><span className="label">Movimentado em investimentos</span><strong>{brl(s.invested)}</strong></div>}
      </section>

      {s.needsReview > 0 && (
        <button className="notice" onClick={onReview}>
          <span>⚠ {s.needsReview} {s.needsReview === 1 ? "lançamento precisa" : "lançamentos precisam"} de revisão</span><span>›</span>
        </button>
      )}

      <section className="card">
        <h2>Gastos por categoria</h2>
        {s.categories.length === 0 && <p className="muted">Nenhum gasto neste mês.</p>}
        <ul className="bars">
          {s.categories.map((c) => (
            <li key={c.category} title={`${c.category}: ${brl(c.total)} em ${c.count} lançamento(s)`}>
              <div className="bar-head"><span>{c.category}</span><span className="num">{brl(c.total)}</span></div>
              <div className="track"><div className="fill" style={{ width: `${Math.max(1.5, (c.total / maxCat) * 100)}%` }} /></div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Últimos 6 meses</h2>
        <div className="legend"><span><i className="sw in" />Entradas</span><span><i className="sw out" />Saídas</span></div>
        <div className="cols" role="img" aria-label="Entradas e saídas dos últimos 6 meses; valores na tabela abaixo">
          {s.history.map((h) => (
            <div className="col" key={h.month}>
              <div className="pair">
                <div className="colbar in" style={{ height: `${(h.income / maxHist) * 100}%` }} title={`${monthLabel(h.month)} · Entradas: ${brl(h.income)}`} />
                <div className="colbar out" style={{ height: `${(h.expense / maxHist) * 100}%` }} title={`${monthLabel(h.month)} · Saídas: ${brl(h.expense)}`} />
              </div>
              <span className="tick">{monthLabel(h.month, true).replace(".", "")}</span>
            </div>
          ))}
        </div>
        <details>
          <summary>Ver em tabela</summary>
          <table>
            <thead><tr><th>Mês</th><th>Entradas</th><th>Saídas</th></tr></thead>
            <tbody>{s.history.map((h) => <tr key={h.month}><td>{monthLabel(h.month)}</td><td className="num">{brl(h.income)}</td><td className="num">{brl(h.expense)}</td></tr>)}</tbody>
          </table>
        </details>
      </section>

      {s.accounts.length > 0 && (
        <section className="card">
          <h2>Por conta</h2>
          <table>
            <thead><tr><th>Conta</th><th>Entradas</th><th>Saídas</th></tr></thead>
            <tbody>{s.accounts.map((a) => <tr key={a.account}><td>{a.account}</td><td className="num">{brl(a.income)}</td><td className="num">{brl(a.expense)}</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </>
  );
}

interface LancamentosProps { txs: Tx[]; allMonths: boolean; monthName: string; onMonth: () => void; onOpen: (t: Tx) => void }
function Lancamentos({ txs, allMonths, monthName, onMonth, onOpen }: LancamentosProps) {
  const [checked, setOnlyReview] = useState(false);
  const onlyReview = checked || allMonths;
  const reviewCount = txs.filter((t) => t.needs_review).length;
  const groups = useMemo(() => {
    const map = new Map<string, Tx[]>();
    for (const t of txs) {
      if (onlyReview && !t.needs_review) continue;
      const k = dayLabel(t.occurred_at, allMonths);
      map.set(k, [...(map.get(k) ?? []), t]);
    }
    return [...map];
  }, [txs, onlyReview, allMonths]);

  return (
    <>
      {allMonths && <div className="copy"><p className="muted">{reviewCount ? `${reviewCount} para revisar, de todos os meses.` : "Tudo revisado."}</p><button onClick={onMonth}>Ver {monthName}</button></div>}
      {!allMonths && reviewCount > 0 && (
        <label className="check"><input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} /> Só os que precisam de revisão ({reviewCount})</label>
      )}
      {!allMonths && groups.length === 0 && <p className="muted">Nenhum lançamento neste mês. Toque em + para adicionar ou configure a aba Automação.</p>}
      {groups.map(([day, items]) => (
        <section className="card list" key={day}>
          <h2>{day}</h2>
          {items.map((t) => (
            <button className="tx" key={t.id} onClick={() => onOpen(t)}>
              <span className="tx-main">
                <span className="tx-desc">{t.needs_review && <span className="flag" title="Precisa de revisão">⚠ </span>}{t.description}</span>
                <span className="tx-sub">{t.category} · {t.account}</span>
              </span>
              <span className={`num amount ${t.kind}`}>{signed(t)}</span>
            </button>
          ))}
        </section>
      ))}
    </>
  );
}

/** Com `msgId`, guarda o lugar do aviso logo abaixo do campo; o campo aponta para ele com aria-describedby. */
function Field({ label, children, msgId, error, note }: { label: string; children: ReactNode; msgId?: string; error?: string; note?: string }) {
  const field = <label className="field"><span>{label}</span>{children}</label>;
  if (!msgId) return field;
  return <div>{field}<p id={msgId} className={error ? "error" : "muted"} aria-live="polite">{error || note}</p></div>;
}

/** O que dizer do valor digitado: ou o erro, ou exatamente o que vai ser gravado. */
function lerCampoValor(texto: string): { error?: string; note?: string } {
  const v = lerValor(texto);
  if (!v?.cents) return { error: "Digite um valor maior que zero, como 25,90." };
  if (v.duvida) return { error: `Não dá para ter certeza do valor “${texto.trim()}”. Escreva como 1500 ou 1500,00.` };
  return { note: `Será gravado ${brl(v.cents)}` };
}

/** Sessão vencida no meio de um formulário: entra de novo ali mesmo, sem perder o que foi digitado. */
function Relogin({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("Sua sessão terminou. Entre de novo para salvar; o que você digitou continua aqui.");
  const [busy, setBusy] = useState(false);
  const enter = async () => {
    if (busy || !password) return;
    setBusy(true);
    try { await api("/login", { method: "POST", body: { password } }); onDone(); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <div className="copy">
      <p className="error label" role="alert">{error}</p>
      <input type="password" autoComplete="current-password" aria-label="Senha" placeholder="Senha" value={password} autoFocus onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enter(); } }} />
      <button type="button" disabled={busy || !password} aria-busy={busy} onClick={enter}>{busy ? "Entrando…" : "Entrar"}</button>
    </div>
  );
}

function TxForm({ guarda, meta, tx, onClose, onConfirm, onSaved }: { guarda: Guarda; onConfirm: (tx: Tx) => void; meta: Meta; tx: Tx | null; onClose: () => void; onSaved: () => void }) {
  const toLocal = (iso?: string) => {
    const d = iso ? new Date(iso) : new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const [kind, setKind] = useState<Kind>(tx?.kind ?? "expense");
  const [amount, setAmount] = useState(tx ? (tx.amount_cents / 100).toFixed(2).replace(".", ",") : "");
  const [description, setDescription] = useState(tx?.description ?? "");
  const [category, setCategory] = useState(tx?.category ?? "Outros");
  const [account, setAccount] = useState(tx?.account ?? meta.lastAccount ?? meta.accounts[0]);
  const [when, setWhen] = useState(toLocal(tx?.occurred_at));
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  // Conferir ao sair do campo, menos quando a saída é o toque num botão: o aviso empurraria o botão sob o dedo.
  const pressing = useRef(false);
  const leave = (field: string) => () => { if (!pressing.current && document.hasFocus()) setSeen((s) => ({ ...s, [field]: true })); };
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "salvar" | "excluir">("");
  const [expired, setExpired] = useState(false);
  const now = JSON.stringify([kind, amount, description, category, account, when]);
  const [start] = useState(now);
  guarda.current = { mudou: now !== start, enviando: !!busy };

  const base = kind === "expense" ? meta.expenseCategories : kind === "income" ? meta.incomeCategories : ["Investimentos"];
  const categories = base.includes(category) ? base : [category, ...base];
  const pickKind = (k: Kind) => {
    setKind(k);
    const list = k === "expense" ? meta.expenseCategories : k === "income" ? meta.incomeCategories : ["Investimentos"];
    if (!list.includes(category)) setCategory(k === "transfer" ? "Investimentos" : k === "income" ? "Recebimentos" : "Outros");
  };

  const run = async (what: "salvar" | "excluir", fn: () => Promise<unknown>) => {
    setBusy(what); setError("");
    try { await fn(); onSaved(); } catch (err) { if (err instanceof Unauthorized) setExpired(true); else setError((err as Error).message); setBusy(""); }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const bad = lerCampoValor(amount).error ? "valor" : !description.trim() ? "descricao" : Number.isNaN(Date.parse(when)) ? "quando" : "";
    if (bad) { setSeen({ amount: true, description: true, when: true }); document.getElementById(bad)?.focus(); return; }
    if (tx?.needs_review && now === start) { if (!busy) onConfirm(tx); return; } // nada mudou: só confirmar
    const body = { kind, amount, description, category, account, occurred_at: new Date(when).toISOString() };
    if (!busy) run("salvar", () => api(tx ? `/transactions/${tx.id}` : "/transactions", { method: tx ? "PATCH" : "POST", body }));
  };

  const amountMsg = seen.amount ? lerCampoValor(amount) : {};
  const descMsg = seen.description && !description.trim() ? "Escreva uma descrição, como Padaria." : "";
  const whenMsg = seen.when && Number.isNaN(Date.parse(when)) ? "Coloque a data e a hora, como 08/01/2027 14:30." : "";

  return (
    <form onSubmit={save} noValidate onPointerDown={(e) => { pressing.current = !!(e.target as HTMLElement).closest("button"); }} onPointerUp={() => { pressing.current = false; }} onKeyDown={() => { pressing.current = false; }}>
      <div className="sheet-head"><h2>{tx ? "Editar lançamento" : "Novo lançamento"}</h2><button type="button" className="icon" aria-label="Fechar" disabled={!!busy} onClick={onClose}>✕</button></div>
      <div className="segmented" role="group" aria-label="Tipo">
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
          <button type="button" key={k} className={kind === k ? "active" : ""} aria-pressed={kind === k} onClick={() => pickKind(k)}>{KIND_LABEL[k]}</button>
        ))}
      </div>
      <Field label="Valor (R$)" msgId="valor-msg" {...amountMsg}><input id="valor" aria-describedby="valor-msg" aria-invalid={!!amountMsg.error} inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} onBlur={leave("amount")} required autoFocus={!tx} /></Field>
      <Field label="Descrição" msgId="descricao-msg" error={descMsg}><input id="descricao" aria-describedby="descricao-msg" aria-invalid={!!descMsg} value={description} maxLength={80} onChange={(e) => setDescription(e.target.value)} onBlur={leave("description")} required /></Field>
      <div className="two">
        <Field label="Categoria"><select value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Conta"><select value={account} onChange={(e) => setAccount(e.target.value)}>{[...new Set([account, ...meta.accounts])].map((a) => <option key={a}>{a}</option>)}</select></Field>
      </div>
      <Field label="Data e hora" msgId="quando-msg" error={whenMsg}><input id="quando" aria-describedby="quando-msg" aria-invalid={!!whenMsg} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} onBlur={leave("when")} required /></Field>
      {tx?.raw_text && <p className="raw"><span className="label">Notificação original</span>{tx.raw_text}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {expired && <Relogin onDone={() => { setExpired(false); setError(""); }} />}
      <div className="actions">
        {tx && <button type="button" className="danger" disabled={!!busy} aria-busy={busy === "excluir"} onClick={() => { if (confirm("Excluir este lançamento?")) run("excluir", () => api(`/transactions/${tx.id}`, { method: "DELETE" })); }}>{busy === "excluir" ? "Excluindo…" : "Excluir"}</button>}
        <button className="primary" disabled={!!busy} aria-busy={busy === "salvar"}>{busy === "salvar" ? "Salvando…" : tx?.needs_review ? "Confirmar" : "Salvar"}</button>
      </div>
    </form>
  );
}

function ingestedLabel({ created, duplicates, review = 0 }: Ingested): string {
  const parts = [created ? `${created} ${created === 1 ? "lançamento registrado" : "lançamentos registrados"}` : "Nenhum lançamento novo"];
  if (duplicates) parts.push(`${duplicates} já ${duplicates === 1 ? "existia" : "existiam"}`);
  if (review) parts.push(`${review} para revisar`);
  return `${parts.join(", ")}.`;
}

function PasteForm({ guarda, onClose, onSaved }: { guarda: Guarda; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const [result, setResult] = useState<Ingested | null>(null);
  guarda.current = { mudou: !!text.trim() && !result, enviando: busy };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try { setResult(await api<Ingested>("/ingest", { method: "POST", body: { text } })); setBusy(false); onSaved(); }
    catch (err) { if (err instanceof Unauthorized) setExpired(true); else setError((err as Error).message); setBusy(false); }
  };
  if (result) return (
    <>
      <div className="sheet-head"><h2>Colar notificação</h2><button type="button" className="icon" aria-label="Fechar" onClick={onClose}>✕</button></div>
      <div role="status">
        <p>{ingestedLabel(result)}</p>
        {result.created > 0 && <p className="raw">{result.message.split("\n").map((l, i) => <span className="label" key={i}>{l}</span>)}</p>}
      </div>
      <div className="actions"><button className="primary" autoFocus onClick={onClose}>Pronto</button></div>
    </>
  );
  return (
    <form onSubmit={submit}>
      <div className="sheet-head"><h2>Colar notificação</h2><button type="button" className="icon" aria-label="Fechar" disabled={busy} onClick={onClose}>✕</button></div>
      <Field label="Texto da notificação do banco (uma ou várias)">
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Compra aprovada\nCompra de R$ 25,90 APROVADA em PADARIA…"} required autoFocus />
      </Field>
      {error && <p className="error" role="alert">{error}</p>}
      {expired && <Relogin onDone={() => setExpired(false)} />}
      <div className="actions"><button className="primary" disabled={busy || !text.trim()} aria-busy={busy}>{busy ? "Registrando…" : "Registrar"}</button></div>
    </form>
  );
}

function Copy({ value, label, secret = false }: { value: string; label: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setFailed(false); setDone(true); setTimeout(() => setDone(false), 1500); }
    catch { setFailed(true); }
  };
  return (
    <div className="copy">
      <span className="label">{label}</span>
      <code>{shown ? value : <span aria-label="escondida">••••••••••••</span>}</code>
      <span>
        {secret && <button aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? "Esconder" : "Mostrar"}</button>}
        <button onClick={copy}>{done ? "Copiado ✓" : "Copiar"}</button>
      </span>
      {failed && <p className="error" role="alert">Não consegui copiar. {shown ? "Selecione" : "Toque em Mostrar, selecione"} o texto e copie à mão.</p>}
    </div>
  );
}

function Automacao({ token, tokenError, onRetry, onPaste, onLogout }: { token: string; tokenError: string; onRetry: () => void; onPaste: () => void; onLogout: () => Promise<void> }) {
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState("");
  const leave = async () => {
    setLeaving(true); setLeaveError("");
    try { await onLogout(); } catch { setLeaveError("Não consegui sair. Tente de novo."); setLeaving(false); }
  };
  const url = `${location.origin}/api/ingest`;
  return (
    <>
      <section className="card">
        <h2>Como os lançamentos chegam sozinhos</h2>
        <p>O iPhone não deixa nenhum app ler as notificações de outro. O caminho é o app <b>Atalhos</b>, da Apple, enviar cada movimentação para este endereço:</p>
        <Copy label="Endereço (URL)" value={url} />
        {token ? <Copy secret label="Token (cabeçalho Authorization)" value={`Bearer ${token}`} />
          : tokenError ? <><p className="error" role="alert">Não consegui carregar a chave de acesso. {tokenError}</p><button className="secondary" onClick={onRetry}>Tentar de novo</button></>
          : <p className="muted" role="status">Carregando a chave de acesso…</p>}
      </section>

      <section className="card">
        <details open>
          <summary><h2>1 · Compras com Apple Pay — 100% automático</h2></summary>
          <ol>
            <li>Atalhos → <b>Automação</b> → <b>+</b> → <b>Transação</b>.</li>
            <li>Marque seus cartões (Nubank, Mercado Pago, XP) e escolha <b>Executar imediatamente</b>.</li>
            <li>Adicione a ação <b>Obter conteúdo do URL</b>: cole o endereço acima, método <b>POST</b>.</li>
            <li>Em Cabeçalhos, crie <code>Authorization</code> com o token acima.</li>
            <li>Corpo da requisição <b>JSON</b> com três campos de texto, usando as variáveis da “Entrada do atalho”: <code>merchant</code> = Estabelecimento, <code>amount</code> = Valor, <code>card</code> = Cartão ou Passe.</li>
          </ol>
        </details>
      </section>

      <section className="card">
        <details>
          <summary><h2>2 · Pix e avisos por SMS ou e-mail — automático</h2></summary>
          <ol>
            <li>Atalhos → Automação → <b>+</b> → <b>Mensagem</b> (ou <b>E-mail</b>).</li>
            <li>Filtre por “A mensagem contém” <code>R$</code> (ou pelo remetente do banco) e escolha <b>Executar imediatamente</b>.</li>
            <li>Mesma ação <b>Obter conteúdo do URL</b>, com corpo JSON: <code>text</code> = conteúdo da mensagem e, se quiser, <code>app</code> = nome do banco.</li>
          </ol>
        </details>
      </section>

      <section className="card">
        <details>
          <summary><h2>3 · Notificações push (Pix no Nubank etc.) — um toque</h2></summary>
          <p>Crie um atalho “Registrar notificações” com as ações <b>Fazer captura de tela</b> → <b>Extrair texto da imagem</b> → <b>Obter conteúdo do URL</b> (corpo JSON com <code>text</code> = texto extraído). Ative em Ajustes → Acessibilidade → Toque → <b>Tocar atrás</b>. Com a central de notificações aberta, dois toques atrás do iPhone registram tudo o que estiver na tela; repetidos são ignorados.</p>
        </details>
        <button className="secondary" onClick={onPaste}>Colar texto de uma notificação agora</button>
      </section>

      <section className="card">
        <details>
          <summary><h2>Instalar como app</h2></summary>
          <p>No Safari: botão <b>Compartilhar</b> → <b>Adicionar à Tela de Início</b>.</p>
        </details>
        <button className="secondary" disabled={leaving} aria-busy={leaving} onClick={leave}>{leaving ? "Saindo…" : "Sair"}</button>
        {leaveError && <p className="error" role="alert">{leaveError}</p>}
      </section>
    </>
  );
}
