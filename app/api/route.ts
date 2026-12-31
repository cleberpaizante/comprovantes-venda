import { createClient } from "@libsql/client";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

function db() {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("Configure TURSO_DATABASE_URL antes de utilizar o sistema.");
  if (!url.startsWith("file:") && !process.env.TURSO_AUTH_TOKEN) {
    throw new Error("Configure TURSO_AUTH_TOKEN antes de utilizar o sistema.");
  }
  return createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
}

async function setup(client: ReturnType<typeof db>) {
  await client.batch([
    "CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, unit TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS sales (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, company TEXT NOT NULL, total INTEGER NOT NULL, received INTEGER NOT NULL, change_amount INTEGER NOT NULL, payment TEXT NOT NULL, buyer TEXT NOT NULL DEFAULT '', sale_number INTEGER)",
    "CREATE TABLE IF NOT EXISTS sale_items (sale_id TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL, price INTEGER NOT NULL, quantity INTEGER NOT NULL, total INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS delete_auth (id INTEGER PRIMARY KEY CHECK(id=1), attempts INTEGER NOT NULL, locked_until INTEGER NOT NULL)",
  ], "write");
  for (const [name, definition] of [["buyer", "TEXT NOT NULL DEFAULT ''"], ["sale_number", "INTEGER"]]) {
    const columns = await client.execute("PRAGMA table_info(sales)");
    if (columns.rows.some((column) => column.name === name)) continue;
    try {
      await client.execute(`ALTER TABLE sales ADD COLUMN ${name} ${definition}`);
    } catch (error) {
      const currentColumns = await client.execute("PRAGMA table_info(sales)");
      if (!currentColumns.rows.some((column) => column.name === name)) throw error;
    }
  }
  const transaction = await client.transaction("write");
  try {
    await transaction.execute("CREATE TABLE IF NOT EXISTS sale_sequence (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL)");
    await transaction.execute("INSERT OR IGNORE INTO sale_sequence (id, value) SELECT 1, COALESCE(MAX(sale_number), 0) FROM sales");
    const unnumbered = await transaction.execute("SELECT id FROM sales WHERE sale_number IS NULL ORDER BY created_at, id");
    for (const sale of unnumbered.rows) {
      const next = await transaction.execute("UPDATE sale_sequence SET value=value+1 WHERE id=1 AND value < 999999999 RETURNING value");
      if (!next.rows.length) throw new Error("Limite de numeração das vendas atingido.");
      await transaction.execute({ sql: "UPDATE sales SET sale_number=? WHERE id=?", args: [Number(next.rows[0].value), String(sale.id)] });
    }
    await transaction.execute("CREATE UNIQUE INDEX IF NOT EXISTS sales_number_unique ON sales(sale_number)");
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  } finally { transaction.close(); }
}

function fail(error: unknown) {
  console.error(error);
  return Response.json({ error: error instanceof Error ? error.message : "Erro interno." }, { status: 500 });
}

export async function GET() {
  try {
    const client = db();
    await setup(client);
    const [products, settings, sales, items] = await client.batch([
      "SELECT * FROM products ORDER BY name COLLATE NOCASE",
      "SELECT value FROM settings WHERE key = 'company'",
      "SELECT * FROM sales ORDER BY created_at DESC",
      "SELECT * FROM sale_items ORDER BY rowid",
    ], "read");
    const itemsBySale = new Map<string, typeof items.rows>();
    for (const item of items.rows) {
      const id = String(item.sale_id);
      const group = itemsBySale.get(id) ?? [];
      group.push(item);
      itemsBySale.set(id, group);
    }
    return Response.json({
      products: products.rows,
      company: settings.rows[0]?.value ?? "",
      sales: sales.rows.map((sale) => ({ ...sale, items: itemsBySale.get(String(sale.id)) ?? [] })),
    });
  } catch (error) { return fail(error); }
}

export async function POST(request: Request) {
  try {
    const data = await request.json();
    const client = db();
    await setup(client);
    if (data.action === "product") {
      const name = typeof data.name === "string" ? data.name.trim() : "";
      const unit = typeof data.unit === "string" ? data.unit.trim().toUpperCase() : "";
      if (!name || name.length > 120 || unit.length > 12 || !Number.isSafeInteger(data.price) || data.price < 0 || data.price > 100000000) {
        return Response.json({ error: "Confira nome, unidade e preço do produto." }, { status: 400 });
      }
      if (data.id) {
        const result = await client.execute({ sql: "UPDATE products SET name=?, price=?, unit=? WHERE id=?", args: [name, data.price, unit, data.id] });
        if (!result.rowsAffected) return Response.json({ error: "Produto não encontrado." }, { status: 404 });
      } else {
        await client.execute({ sql: "INSERT INTO products VALUES (?, ?, ?, ?)", args: [randomUUID(), name, data.price, unit] });
      }
    } else if (data.action === "delete") {
      if (typeof data.id !== "string") return Response.json({ error: "Produto inválido." }, { status: 400 });
      await client.execute({ sql: "DELETE FROM products WHERE id=?", args: [data.id] });
    } else if (data.action === "delete-sale") {
      const password = process.env.ADMIN_DELETE_PASSWORD;
      if (!password || password.length < 8) return Response.json({ error: "Configure uma senha de administrador com pelo menos 8 caracteres no servidor." }, { status: 503 });
      if (typeof data.id !== "string" || typeof data.password !== "string" || data.password.length > 256) return Response.json({ error: "Dados inválidos." }, { status: 400 });
      const transaction = await client.transaction("write");
      try {
        await transaction.execute("INSERT OR IGNORE INTO delete_auth VALUES (1, 0, 0)");
        const state = await transaction.execute("SELECT attempts, locked_until FROM delete_auth WHERE id=1");
        const now = Date.now();
        if (Number(state.rows[0].locked_until) > now) {
          await transaction.commit();
          return Response.json({ error: "Muitas tentativas. Aguarde 15 minutos e tente novamente." }, { status: 429 });
        }
        const provided = createHash("sha256").update(data.password).digest();
        const expected = createHash("sha256").update(password).digest();
        if (!timingSafeEqual(provided, expected)) {
          const attempts = Number(state.rows[0].locked_until) ? 1 : Number(state.rows[0].attempts) + 1;
          await transaction.execute({ sql: "UPDATE delete_auth SET attempts=?, locked_until=? WHERE id=1", args: [attempts, attempts >= 5 ? now + 15 * 60 * 1000 : 0] });
          await transaction.commit();
          return Response.json({ error: "Senha de administrador incorreta." }, { status: 403 });
        }
        await transaction.execute("UPDATE delete_auth SET attempts=0, locked_until=0 WHERE id=1");
        const sale = await transaction.execute({ sql: "SELECT id FROM sales WHERE id=?", args: [data.id] });
        if (!sale.rows.length) {
          await transaction.commit();
          return Response.json({ error: "Venda não encontrada." }, { status: 404 });
        }
        await transaction.execute({ sql: "DELETE FROM sale_items WHERE sale_id=?", args: [data.id] });
        await transaction.execute({ sql: "DELETE FROM sales WHERE id=?", args: [data.id] });
        await transaction.commit();
        return Response.json({ ok: true });
      } catch (error) {
        await transaction.rollback();
        throw error;
      } finally { transaction.close(); }
    } else if (data.action === "company") {
      const name = typeof data.name === "string" ? data.name.trim() : "";
      if (!name || name.length > 120) return Response.json({ error: "Informe o nome da empresa (até 120 caracteres)." }, { status: 400 });
      await client.execute({ sql: "INSERT INTO settings (key,value) VALUES ('company',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", args: [name] });
    } else if (data.action === "sale") {
      const buyer = typeof data.buyer === "string" ? data.buyer.trim() : "";
      if (!buyer || buyer.length > 120) {
        return Response.json({ error: "Informe o nome do comprador (até 120 caracteres)." }, { status: 400 });
      }
      if (!Array.isArray(data.items) || !data.items.length || data.items.length > 100 || !["Dinheiro", "Pix", "Cartão", "Cartão de crédito", "Cartão de débito"].includes(data.payment) || !Number.isSafeInteger(data.received) || data.received < 0 || data.received > 1000000000) {
        return Response.json({ error: "Dados da venda inválidos." }, { status: 400 });
      }
      const ids = new Set<string>();
      for (const item of data.items) {
        if (typeof item.id !== "string" || ids.has(item.id) || !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > 100000000) {
          return Response.json({ error: "Quantidade ou produto inválido." }, { status: 400 });
        }
        ids.add(item.id);
      }
      const transaction = await client.transaction("write");
      try {
        const setting = await transaction.execute("SELECT value FROM settings WHERE key='company'");
        const company = String(setting.rows[0]?.value ?? "").trim();
        if (!company) throw new Error("Configure o nome da empresa antes de concluir a venda.");
        const lines: { name: string; unit: string; price: number; quantity: number; total: number }[] = [];
        for (const item of data.items) {
          const result = await transaction.execute({ sql: "SELECT name, unit, price FROM products WHERE id=?", args: [item.id] });
          if (!result.rows.length) throw new Error("Um produto foi removido. Atualize o carrinho.");
          const row = result.rows[0];
          const price = Number(row.price);
          if (price !== item.price) throw new Error("O preço de um produto mudou. Atualize o carrinho antes de concluir.");
          lines.push({ name: String(row.name), unit: String(row.unit), price, quantity: item.quantity, total: Math.round(price * item.quantity / 1000) });
        }
        const total = lines.reduce((sum, item) => sum + item.total, 0);
        if (data.received < total) throw new Error("O valor recebido é menor que o total.");
        const id = randomUUID();
        const next = await transaction.execute("UPDATE sale_sequence SET value=value+1 WHERE id=1 AND value < 999999999 RETURNING value");
        if (!next.rows.length) throw new Error("Limite de numeração das vendas atingido.");
        await transaction.execute({ sql: "INSERT INTO sales (id, created_at, company, total, received, change_amount, payment, buyer, sale_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", args: [id, new Date().toISOString(), company, total, data.received, data.received - total, data.payment, buyer, Number(next.rows[0].value)] });
        for (const line of lines) {
          await transaction.execute({ sql: "INSERT INTO sale_items VALUES (?, ?, ?, ?, ?, ?)", args: [id, line.name, line.unit, line.price, line.quantity, line.total] });
        }
        await transaction.commit();
        return Response.json({ ok: true, id });
      } catch (error) {
        await transaction.rollback();
        throw error;
      } finally { transaction.close(); }
    } else {
      return Response.json({ error: "Operação inválida." }, { status: 400 });
    }
    return Response.json({ ok: true });
  } catch (error) { return fail(error); }
}
