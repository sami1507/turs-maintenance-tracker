/** Typed client for the Turs API. All paths are same-origin (`/api/...`). */

export type Role = 'technician' | 'supervisor';
export type Priority = 'low' | 'medium' | 'high' | 'critical';
export type Status = 'open' | 'in_progress' | 'done';
export type Shift = 'morning' | 'afternoon' | 'night';
export type Criticality = 'low' | 'medium' | 'high';
export type Unit = 'pcs' | 'm' | 'set' | 'l' | 'kg';
export type Category =
  'mechanical' | 'electrical' | 'pneumatic' | 'sensor' | 'control' | 'material' | 'operator' | 'other';
export const CATEGORIES: Category[] = [
  'mechanical',
  'electrical',
  'pneumatic',
  'sensor',
  'control',
  'material',
  'operator',
  'other',
];
export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'critical'];
export const SHIFTS: Shift[] = ['morning', 'afternoon', 'night'];
export const UNITS: Unit[] = ['pcs', 'set', 'm', 'kg', 'l'];

export interface User {
  id: number;
  email: string;
  fullName: string;
  role: Role;
}
export interface Meta {
  demoMode: boolean;
  timeZone: string;
}
export interface Named {
  nameAr: string;
  nameEn: string;
}
export interface ActiveStop {
  workOrderId: number;
  title: string;
  since: string;
  priority: Priority;
  status: Status;
  assigneeName: string | null;
}
export interface Machine extends Named {
  id: number;
  code: string;
  criticality: Criticality;
  isActive: boolean;
  openOrders: number;
  activeStop: ActiveStop | null;
}
export interface Line extends Named {
  id: number;
  code: string;
  machines: Machine[];
}
export interface WorkOrder {
  id: number;
  title: string;
  description: string | null;
  priority: Priority;
  status: Status;
  stopsLine: boolean;
  category: Category | null;
  rootCause: string | null;
  resolution: string | null;
  reportedAt: string;
  startedAt: string | null;
  resolvedAt: string | null;
  downtimeMinutes: number | null;
  machine: Named & { id: number; code: string; lineCode: string };
  reporter: { id: number; fullName: string };
  assignee: { id: number; fullName: string } | null;
}
export interface TimelineEvent {
  id: number;
  kind: 'reported' | 'claimed' | 'assigned' | 'note' | 'part_used' | 'resolved';
  note: string | null;
  meta: { sku?: string; qty?: number; unit?: Unit; assigneeName?: string };
  createdAt: string;
  userName: string;
}
export interface PartUsed extends Named {
  partId: number;
  sku: string;
  unit: Unit;
  qty: number;
}
export interface WorkOrderDetail {
  workOrder: WorkOrder;
  events: TimelineEvent[];
  partsUsed: PartUsed[];
}
export interface Part extends Named {
  id: number;
  sku: string;
  unit: Unit;
  stockQty: number;
  minQty: number;
  location: string | null;
  isLow: boolean;
  updatedAt: string;
}
export interface Movement {
  id: number;
  reason: 'initial' | 'restock' | 'adjust' | 'consume';
  delta: number;
  balanceAfter: number;
  note: string | null;
  createdAt: string;
  userName: string;
  workOrder: { id: number; title: string } | null;
}
export interface Insights {
  range: { days: number; from: string; to: string; timeZone: string };
  kpis: {
    downtimeMinutes: number;
    stops: number;
    mttrMinutes: number | null;
    openOrders: number;
    machinesDown: number;
    lowStockParts: number;
  };
  byMachine: (Named & {
    machineId: number;
    code: string;
    minutes: number;
    stops: number;
    cumulativePct: number;
  })[];
  byCategory: { category: Category | 'unresolved'; minutes: number; stops: number }[];
  daily: { day: string; minutes: number }[];
}
export interface HandoverOrder {
  id: number;
  title: string;
  priority: Priority;
  status: Status;
  stopsLine: boolean;
  reportedAt: string;
  resolvedAt: string | null;
  category: Category | null;
  machine: Named & { code: string };
  assigneeName: string | null;
}
export interface Handover {
  shiftDate: string;
  shift: Shift;
  isCurrent: boolean;
  hasStarted: boolean;
  window: { from: string; to: string; timeZone: string };
  summary: { downtimeMinutes: number; reported: number; resolved: number; carriedOver: number };
  reported: HandoverOrder[];
  resolved: HandoverOrder[];
  carriedOver: HandoverOrder[];
  partsUsed: (Named & { sku: string; unit: Unit; qty: number; isLow: boolean })[];
  notes: { id: number; note: string; createdAt: string; userName: string }[];
}

/** An error answer from the API, or a network failure (`code: 'network'`). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
  /** Per-field validation messages, when the server sent any. */
  get fields(): Record<string, string> {
    return (this.details.fields as Record<string, string> | undefined) ?? {};
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-Turs-Client': 'web' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Could not reach the server.');
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const { code, message, ...details } = ((data as { error?: Record<string, unknown> } | null)?.error ??
      {}) as { code?: string; message?: string };
    throw new ApiError(res.status, code ?? 'internal', message ?? res.statusText, details);
  }
  return data as T;
}

const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '' && value !== false) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
};

export interface OrderFilters {
  status: 'active' | 'done' | 'all';
  mine: boolean;
  q: string;
}

export const api = {
  meta: () => request<Meta>('GET', '/meta'),
  me: () => request<{ user: User }>('GET', '/auth/me').then((r) => r.user),
  login: (email: string, password: string) =>
    request<{ user: User }>('POST', '/auth/login', { email, password }).then((r) => r.user),
  demoLogin: (role: Role) => request<{ user: User }>('POST', '/auth/demo', { role }).then((r) => r.user),
  logout: () => request<void>('POST', '/auth/logout'),

  floor: (all = false) => request<{ lines: Line[] }>('GET', `/floor${qs({ all })}`).then((r) => r.lines),
  users: () =>
    request<{ users: Pick<User, 'id' | 'fullName' | 'role'>[] }>('GET', '/users').then((r) => r.users),
  createMachine: (body: {
    lineId: number;
    code: string;
    nameAr: string;
    nameEn: string;
    criticality: Criticality;
  }) => request<{ id: number }>('POST', '/machines', body),
  updateMachine: (
    id: number,
    body: Partial<{ nameAr: string; nameEn: string; criticality: Criticality; isActive: boolean }>,
  ) => request<{ id: number }>('PATCH', `/machines/${id}`, body),

  workOrders: (f: OrderFilters) =>
    request<{ workOrders: WorkOrder[] }>(
      'GET',
      `/work-orders${qs({ status: f.status, mine: f.mine, q: f.q })}`,
    ).then((r) => r.workOrders),
  workOrder: (id: number) => request<WorkOrderDetail>('GET', `/work-orders/${id}`),
  reportFault: (body: {
    machineId: number;
    title: string;
    description: string;
    priority: Priority;
    stopsLine: boolean;
  }) => request<WorkOrderDetail>('POST', '/work-orders', body),
  claim: (id: number) => request<WorkOrderDetail>('POST', `/work-orders/${id}/claim`),
  assign: (id: number, userId: number) =>
    request<WorkOrderDetail>('POST', `/work-orders/${id}/assign`, { userId }),
  addNote: (id: number, note: string) =>
    request<WorkOrderDetail>('POST', `/work-orders/${id}/notes`, { note }),
  consumePart: (id: number, partId: number, qty: number) =>
    request<WorkOrderDetail>('POST', `/work-orders/${id}/parts`, { partId, qty }),
  resolve: (id: number, body: { category: Category; rootCause: string; resolution: string }) =>
    request<WorkOrderDetail>('POST', `/work-orders/${id}/resolve`, body),

  parts: (f: { q?: string; low?: boolean } = {}) =>
    request<{ parts: Part[] }>('GET', `/parts${qs(f)}`).then((r) => r.parts),
  createPart: (body: {
    sku: string;
    nameAr: string;
    nameEn: string;
    unit: Unit;
    minQty: number;
    initialQty: number;
    location: string;
  }) => request<{ part: Part }>('POST', '/parts', body),
  moveStock: (id: number, body: { reason: 'restock' | 'adjust'; delta: number; note: string }) =>
    request<{ part: Part }>('POST', `/parts/${id}/stock`, body),
  movements: (id: number) => request<{ part: Part; movements: Movement[] }>('GET', `/parts/${id}/movements`),

  insights: (days: number) => request<Insights>('GET', `/insights${qs({ days })}`),
  handover: (date?: string, shift?: Shift) => request<Handover>('GET', `/handover${qs({ date, shift })}`),
  addHandoverNote: (body: { note: string; date: string; shift: Shift }) =>
    request<{ id: number }>('POST', '/handover/notes', body),
};
