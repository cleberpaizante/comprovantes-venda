"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";

type Product = { id: string; name: string; price: number; unit: string };
type Item = { name: string; unit: string; price: number; quantity: number; total: number };
type Sale = { id: string; sale_number: number; created_at: string; company: string; buyer: string; total: number; received: number; change_amount: number; payment: string; items: Item[] };
type Cart = { product: Product; quantity: string };
type Data = { products: Product[]; company: string; sales: Sale[] };

const money = (value: number) => (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const quantityText = (value: number) => (value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const saleCode = (value: number) => String(value).padStart(9, "0");
function Barcode({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (ref.current) JsBarcode(ref.current, value, { format: "CODE128", width: 1.6, height: 45, fontSize: 13, margin: 0 });
  }, [value]);
  return <svg ref={ref} aria-label={`Código da venda ${value}`} />;
}
function parseDecimal(value: string, digits: number): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!new RegExp(`^\\d+(?:\\.\\d{1,${digits}})?$`).test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const result = Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0"));
  return Number.isSafeInteger(result) ? result : null;
}

export default function Home() {
  const [data, setData] = useState<Data>({ products: [], company: "", sales: [] });
  const [tab, setTab] = useState("Venda");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [cart, setCart] = useState<Cart[]>([]);
  const [payment, setPayment] = useState("Dinheiro");
  const [buyer, setBuyer] = useState("");
  const [received, setReceived] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [company, setCompany] = useState("");
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [deletingSale, setDeletingSale] = useState<Sale | null>(null);
  const [adminPassword, setAdminPassword] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível carregar os dados.");
    setData(result);
    setCompany(result.company);
    return result as Data;
  }, []);
  useEffect(() => {
    Promise.resolve().then(load).catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
  }, [load]);

  async function send(payload: object) {
    const response = await fetch("/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível salvar.");
    return result as { id?: string };
  }
  async function perform(task: () => Promise<void>) {
    setError(""); setNotice(""); setBusy(true);
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : "Erro inesperado."); }
    finally { setBusy(false); }
  }
  const quantities = cart.map((line) => parseDecimal(line.quantity, 3));
  const total = cart.reduce((sum, line, index) => sum + Math.round(line.product.price * (quantities[index] ?? 0) / 1000), 0);
  const paid = parseDecimal(received, 2);
  const change = paid === null ? 0 : Math.max(0, paid - total);
  const historyQuery = historySearch.trim().toLocaleLowerCase("pt-BR");
  const filteredSales = data.sales.filter((sale) =>
    [saleCode(sale.sale_number), sale.company, sale.buyer, sale.payment, new Date(sale.created_at).toLocaleString("pt-BR"), ...sale.items.map((item) => item.name)]
      .some((value) => value.toLocaleLowerCase("pt-BR").includes(historyQuery))
  );

  function addProduct(product: Product) {
    setCart((previous) => {
      const existing = previous.find((item) => item.product.id === product.id);
      if (existing) {
        const q = parseDecimal(existing.quantity, 3);
        if (q === null || q <= 0) { setError("Corrija a quantidade antes de adicionar mais unidades."); return previous; }
        return previous.map((item) => item.product.id === product.id ? { ...item, quantity: String((q + 1000) / 1000) } : item);
      }
      return [...previous, { product, quantity: "1" }];
    });
  }
  function print(sale: Sale) {
    setReceipt(sale);
    setTimeout(() => window.print(), 100);
  }
  async function finishSale() {
    await perform(async () => {
      if (!cart.length || quantities.some((q) => q === null || q <= 0)) throw new Error("Adicione produtos e informe quantidades válidas.");
      if (!buyer.trim()) throw new Error("Informe o nome do comprador.");
      if (paid === null || paid < total) throw new Error("Informe um valor recebido igual ou maior que o total.");
      const result = await send({ action: "sale", buyer, payment, received: paid, items: cart.map((line, i) => ({ id: line.product.id, price: line.product.price, quantity: quantities[i] })) });
      setCart([]); setReceived(""); setBuyer("");
      const fresh = await load();
      const sale = fresh.sales.find((item) => item.id === result.id);
      if (sale) setReceipt(sale);
      setNotice("Venda registrada. Confira o comprovante e imprima quando desejar.");
    });
  }
  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    await perform(async () => {
      const cents = parseDecimal(price, 2);
      if (cents === null) throw new Error("Informe um preço válido com até duas casas decimais.");
      await send({ action: "product", id: editing, name, price: cents, unit });
      setName(""); setPrice(""); setUnit(""); setEditing(null);
      await load(); setNotice("Produto salvo.");
    });
  }

  return <>
    <div className="screen">
      <header><div><span className="eyebrow">GESTÃO SIMPLES</span><h1>Comprovante de Venda</h1><p>Vendas rápidas, sem emissão fiscal.</p></div><span className="badge">SEM VALOR FISCAL</span></header>
      <nav>{["Venda", "Produtos", "Histórico", "Configurações"].map((item) => <button key={item} className={tab === item ? "active" : ""} onClick={() => { setTab(item); setError(""); setNotice(""); }}>{item}</button>)}</nav>
      {error && <div className="alert error" role="alert">{error}</div>}
      {notice && <div className="alert success" role="status">{notice}</div>}
      {loading ? <p>Carregando...</p> : <>
        {tab === "Venda" && <div className="columns">
          <section className="card"><h2>Produtos</h2><p>Pesquise e adicione à venda.</p><input aria-label="Pesquisar produtos" placeholder="Pesquisar produto..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="list">{data.products.filter((p) => p.name.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR"))).map((p) => <div className="product" key={p.id}><div><strong>{p.name}</strong><small>{money(p.price)}{p.unit ? ` / ${p.unit}` : ""}</small></div><button className="secondary" onClick={() => addProduct(p)}>+ Adicionar</button></div>)}
              {!data.products.length && <p>Nenhum produto cadastrado.</p>}</div>
          </section>
          <section className="card"><h2>Venda atual</h2>{!cart.length && <p>Adicione produtos para começar.</p>}
            {cart.map((line, index) => <div className="cart-item" key={line.product.id}><div><strong>{line.product.name}</strong><small>{money(line.product.price)}{line.product.unit ? ` / ${line.product.unit}` : ""}</small></div><label>Qtd.<input aria-label={`Quantidade de ${line.product.name}`} inputMode="decimal" value={line.quantity} onChange={(e) => setCart(cart.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))} /></label><strong>{money(Math.round(line.product.price * (quantities[index] ?? 0) / 1000))}</strong><button className="link danger" onClick={() => setCart(cart.filter((_, i) => i !== index))}>Remover</button></div>)}
            <div className="totals"><div><span>Subtotal</span><strong>{money(total)}</strong></div><div className="grand"><span>Total</span><strong>{money(total)}</strong></div></div>
            <label>Nome do comprador <span aria-hidden="true">*</span><input required maxLength={120} value={buyer} onChange={(e) => setBuyer(e.target.value)} placeholder="Nome do comprador" /></label>
            <label>Forma de pagamento<select value={payment} onChange={(e) => setPayment(e.target.value)}><option>Dinheiro</option><option>Pix</option><option>Cartão de crédito</option><option>Cartão de débito</option></select></label>
            <label>Valor recebido (R$)<input inputMode="decimal" placeholder="0,00" value={received} onChange={(e) => setReceived(e.target.value)} /></label>
            <div className="change"><span>Troco</span><strong>{money(change)}</strong></div>
            <button className="primary full" disabled={busy || !cart.length} onClick={finishSale}>Concluir venda</button>
            {receipt && <button className="secondary full" onClick={() => print(receipt)}>Imprimir último comprovante</button>}
          </section>
        </div>}
        {tab === "Produtos" && <div className="columns"><section className="card"><h2>{editing ? "Editar produto" : "Novo produto"}</h2><form onSubmit={saveProduct}><label>Nome<input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label><label>Preço de venda (R$)<input required inputMode="decimal" placeholder="0,00" value={price} onChange={(e) => setPrice(e.target.value)} /></label><label>Unidade (opcional)<input maxLength={12} placeholder="UN, KG, MT, CX..." value={unit} onChange={(e) => setUnit(e.target.value)} /></label><button className="primary" disabled={busy}>Salvar produto</button>{editing && <button type="button" className="link" onClick={() => { setEditing(null); setName(""); setPrice(""); setUnit(""); }}>Cancelar edição</button>}</form></section>
          <section className="card"><h2>Produtos cadastrados</h2>{data.products.map((p) => <div className="product" key={p.id}><div><strong>{p.name}</strong><small>{money(p.price)} {p.unit && `/ ${p.unit}`}</small></div><div><button className="link" onClick={() => { setEditing(p.id); setName(p.name); setPrice((p.price / 100).toFixed(2).replace(".", ",")); setUnit(p.unit); }}>Editar</button><button className="link danger" onClick={() => { if (window.confirm(`Excluir ${p.name}? As vendas anteriores serão preservadas.`)) void perform(async () => { await send({ action: "delete", id: p.id }); setCart((items) => items.filter((item) => item.product.id !== p.id)); await load(); setNotice("Produto excluído."); }); }}>Excluir</button></div></div>)}</section></div>}
        {tab === "Histórico" && <section className="card"><h2>Histórico de vendas</h2><p>Os comprovantes mantêm os dados originais.</p><input aria-label="Buscar no histórico" placeholder="Buscar por código, comprador, produto, pagamento, empresa ou data..." value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} />{!data.sales.length && <p>Nenhuma venda registrada.</p>}{data.sales.length > 0 && !filteredSales.length && <p>Nenhuma venda encontrada.</p>}{filteredSales.map((sale) => <div className="history-sale" key={sale.id}><div className="product"><div><strong>{saleCode(sale.sale_number)} · {money(sale.total)} · {sale.payment}</strong><small>{sale.buyer && <>{sale.buyer} · </>}{new Date(sale.created_at).toLocaleString("pt-BR")} · {sale.items.length} {sale.items.length === 1 ? "item" : "itens"}</small></div><div className="history-actions"><button className="secondary" onClick={() => print(sale)}>Reimprimir</button><button className="link danger" onClick={() => { setError(""); setAdminPassword(""); setDeletingSale(sale); }}>Excluir</button></div></div><details className="sale-details"><summary>Ver detalhes</summary><div className="sale-details-content"><p><strong>Empresa:</strong> {sale.company}<br /><strong>Comprador:</strong> {sale.buyer || "Não informado"}<br /><strong>Data:</strong> {new Date(sale.created_at).toLocaleString("pt-BR")}<br /><strong>Pagamento:</strong> {sale.payment}</p><strong>Produtos</strong><ul>{sale.items.map((item, index) => <li key={index}><strong>{item.name}</strong><br /><strong>Quantidade:</strong> {quantityText(item.quantity)}<br /><strong>Unidade cadastrada:</strong> {item.unit || "UN"}<br /><strong>Preço por unidade:</strong> {money(item.price)}<br /><strong>Total do produto:</strong> {money(item.total)}</li>)}</ul><p><strong>Total:</strong> {money(sale.total)}<br /><strong>Recebido:</strong> {money(sale.received)}<br /><strong>Troco:</strong> {money(sale.change_amount)}</p></div></details></div>)}</section>}
        {tab === "Configurações" && <section className="card narrow"><h2>Empresa</h2><p>Este nome aparecerá nos novos comprovantes.</p><form onSubmit={(e) => { e.preventDefault(); void perform(async () => { await send({ action: "company", name: company }); await load(); setNotice("Nome da empresa salvo."); }); }}><label>Nome da empresa<input required maxLength={120} value={company} onChange={(e) => setCompany(e.target.value)} /></label><button className="primary" disabled={busy}>Salvar configuração</button></form></section>}
      </>}
      {deletingSale && <div className="modal-backdrop"><section className="card modal" role="dialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">Excluir venda {saleCode(deletingSale.sale_number)}?</h2><p>Esta ação é permanente. O número do comprovante não será reutilizado.</p><form onSubmit={(e) => { e.preventDefault(); void perform(async () => { await send({ action: "delete-sale", id: deletingSale.id, password: adminPassword }); if (receipt?.id === deletingSale.id) setReceipt(null); setDeletingSale(null); setAdminPassword(""); await load(); setNotice("Venda excluída."); }); }}><label>Senha do administrador<input type="password" required autoComplete="current-password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} /></label>{error && <div className="alert error" role="alert">{error}</div>}<button className="primary" disabled={busy}>Confirmar exclusão</button><button type="button" className="link" disabled={busy} onClick={() => { setDeletingSale(null); setAdminPassword(""); setError(""); }}>Cancelar</button></form></section></div>}
    </div>
    {receipt && <article className="receipt"><h2>{receipt.company}</h2><p className="center">SEM VALOR FISCAL</p><p>DATA: {new Date(receipt.created_at).toLocaleString("pt-BR")}{receipt.buyer && <><br />COMPRADOR: {receipt.buyer}</>}</p><div className="rule">DESCRIÇÃO PROD.<br />PREÇO &nbsp; QUANT. &nbsp; IMPORTE</div>{receipt.items.map((item, i) => <div className="receipt-item" key={i}><div>{item.name}</div><div>{money(item.price)} / {item.unit || "UN"} &nbsp; {quantityText(item.quantity)} {item.unit} <span>{money(item.total)}</span></div></div>)}<p>ART: {String(receipt.items.length).padStart(3, "0")}</p><div className="receipt-total">TOTAL: <span>{money(receipt.total)}</span></div><p>Pagamento: {receipt.payment}<br />Recebido: {money(receipt.received)}<br />Troco: {money(receipt.change_amount)}</p><div className="barcode"><Barcode value={saleCode(receipt.sale_number)} /></div><p className="center">Obrigado pela sua compra!</p><p className="center">SEM VALOR FISCAL</p></article>}
  </>;
}
