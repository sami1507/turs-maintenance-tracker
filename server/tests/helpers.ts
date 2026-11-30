import request from 'supertest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { pool, query } from '../src/db.js';
import { dropAll, migrate } from '../src/lib/migrate.js';

export const app = createApp();
export const PASSWORD = 'correct-horse-battery';

/** Fresh schema for a test file. */
export async function freshSchema(): Promise<void> {
  await dropAll();
  await migrate();
}

export async function closeDb(): Promise<void> {
  await pool.end();
}

export interface Fixture {
  supervisor: number;
  techA: number;
  techB: number;
  line: number;
  machineA: number;
  machineB: number;
  machineC: number;
  /** stock 5, min 2 */
  cups: number;
  /** stock 1, min 1 */
  knife: number;
}

let passwordHash: string | undefined;

/** Empty every table and load a small, predictable plant. */
export async function loadFixture(): Promise<Fixture> {
  await query(
    `truncate handover_notes, stock_movements, work_order_events, work_orders, parts,
              machines, lines, sessions, users restart identity cascade`,
  );
  passwordHash ??= await hashPassword(PASSWORD);
  const id = async (sql: string, params: unknown[]) =>
    (await query<{ id: number }>(`${sql} returning id`, params))[0]!.id;
  const user = (email: string, name: string, role: string) =>
    id('insert into users (email, full_name, role, password_hash) values ($1, $2, $3, $4)', [
      email,
      name,
      role,
      passwordHash,
    ]);
  const supervisor = await user('supervisor@turs.demo', 'Lina Haddad', 'supervisor');
  const techA = await user('a@turs.demo', 'Omar Saleh', 'technician');
  const techB = await user('b@turs.demo', 'Yousef Nasser', 'technician');
  const line = await id(
    `insert into lines (code, name_ar, name_en) values ('PKG-A', 'خط التعبئة', 'Packaging line')`,
    [],
  );
  const machine = (code: string, en: string) =>
    id('insert into machines (line_id, code, name_ar, name_en) values ($1, $2, $3, $4)', [
      line,
      code,
      `آلة ${code}`,
      en,
    ]);
  const part = (sku: string, en: string, stock: number, min: number) =>
    id('insert into parts (sku, name_ar, name_en, stock_qty, min_qty) values ($1, $2, $3, $4, $5)', [
      sku,
      `قطعة ${sku}`,
      en,
      stock,
      min,
    ]);
  return {
    supervisor,
    techA,
    techB,
    line,
    machineA: await machine('FW-01', 'Flow wrapper'),
    machineB: await machine('CT-03', 'Cartoner'),
    machineC: await machine('MW-02', 'Multihead weigher'),
    cups: await part('VAC-CUP-30', 'Vacuum cup 30 mm', 5, 2),
    knife: await part('KNF-SEAL-FW', 'Cross-seal knife set', 1, 1),
  };
}

type Agent = ReturnType<typeof request.agent>;

/** A cookie-keeping client that always sends the CSRF header. */
export class Client {
  private constructor(private readonly agent: Agent) {}

  static anonymous(): Client {
    return new Client(request.agent(app));
  }

  static async as(email: string): Promise<Client> {
    const client = Client.anonymous();
    const res = await client.post('/api/auth/login', { email, password: PASSWORD });
    if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
    return client;
  }

  get(url: string) {
    return this.agent.get(url);
  }
  post(url: string, body: unknown = {}) {
    return this.agent
      .post(url)
      .set('X-Turs-Client', 'web')
      .send(body as object);
  }
  patch(url: string, body: unknown = {}) {
    return this.agent
      .patch(url)
      .set('X-Turs-Client', 'web')
      .send(body as object);
  }
}

/** Report a fault and return the new work-order id. */
export async function report(
  client: Client,
  machineId: number,
  overrides: Record<string, unknown> = {},
): Promise<number> {
  const res = await client.post('/api/work-orders', {
    machineId,
    title: 'Carton not picked up by suction',
    priority: 'high',
    stopsLine: true,
    ...overrides,
  });
  if (res.status !== 201) throw new Error(`report failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.workOrder.id as number;
}
