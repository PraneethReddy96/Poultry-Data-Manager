import type {
  AnalyticsResponse,
  DailyLog,
  DailyRatesResponse,
  EggStockResponse,
  Farm,
  FeedBatch,
  FeedBatchesResponse,
  FeedCategory,
  FeedItem,
  FeedStockResponse,
  MedicineLog,
  PhotoEntityType,
  PhotoKind,
  PhotoMeta,
  SalesResponse,
  Shed,
  TodayBoardItem,
  User,
  VaccineSchedule,
} from './types';

const TOKEN_STORAGE_KEY = 'ba_session_token';
let unauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function getSessionToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

const AUTH_EXEMPT_401_PATHS = [
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/auth/change-password',
];

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getSessionToken();
  const res = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    if (res.status === 401 && !AUTH_EXEMPT_401_PATHS.some((p) => url.startsWith(p))) {
      setSessionToken(null);
      if (unauthorizedHandler) unauthorizedHandler();
    }
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      payload?: unknown;
    };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export const api = {
  // Auth
  login: async (email: string, password: string) => {
    const res = await request<{ user: User; token?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.token) setSessionToken(res.token);
    return { user: res.user };
  },
  logout: async () => {
    try {
      return await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      setSessionToken(null);
    }
  },
  me: () => request<{ user: User; today: string }>('/api/auth/me'),
  changePassword: (current_password: string, new_password: string) =>
    request<{ ok: boolean; user: User }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password, new_password }),
    }),

  // Farms (multi-farm)
  getFarms: (includeInactive = false) =>
    request<{ farms: Farm[] }>(`/api/farms?includeInactive=${includeInactive}`),
  createFarm: (payload: { name: string; code: string; location?: string; notes?: string }) =>
    request<{ farm: Farm }>('/api/farms', { method: 'POST', body: JSON.stringify(payload) }),
  updateFarm: (id: number, payload: { name?: string; code?: string; location?: string; notes?: string; active?: boolean }) =>
    request<{ farm: Farm }>(`/api/farms/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteFarm: (id: number) =>
    request<{ deleted: boolean }>(`/api/farms/${id}`, { method: 'DELETE' }),

  // Sheds
  getSheds: (includeArchived = false, farmId?: string) => {
    const q = new URLSearchParams({ includeArchived: String(includeArchived) });
    if (farmId && farmId !== 'all') q.set('farmId', farmId);
    return request<{ sheds: Shed[] }>(`/api/sheds?${q.toString()}`);
  },
  createShed: (payload: Record<string, unknown>) =>
    request<{ shed: Shed }>('/api/sheds', { method: 'POST', body: JSON.stringify(payload) }),
  updateShed: (id: number, payload: Record<string, unknown>) =>
    request<{ shed: Shed }>(`/api/sheds/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteShed: (id: number, force = false) =>
    request<{ deleted?: boolean; archived?: boolean; message?: string }>(
      `/api/sheds/${id}${force ? '?force=true' : ''}`,
      { method: 'DELETE' }
    ),
  setShedAge: (id: number, age_days: number, clear_cull = true) =>
    request<{ shed: Shed }>(`/api/sheds/${id}/set-age`, {
      method: 'POST',
      body: JSON.stringify({ age_days, clear_cull }),
    }),
  setShedCulled: (id: number, payload: { clear?: boolean; culled_date?: string }) =>
    request<{ shed: Shed }>(`/api/sheds/${id}/cull`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Daily Logs
  getLogs: (params: { farmId?: string; shedId?: string; from?: string; to?: string; status?: string; mine?: boolean; limit?: number } = {}) => {
    const q = new URLSearchParams();
    if (params.farmId && params.farmId !== 'all') q.set('farmId', params.farmId);
    if (params.shedId && params.shedId !== 'all') q.set('shedId', params.shedId);
    if (params.from) q.set('from', params.from);
    if (params.to) q.set('to', params.to);
    if (params.status && params.status !== 'all') q.set('status', params.status);
    if (params.mine) q.set('mine', 'true');
    if (params.limit) q.set('limit', String(params.limit));
    return request<{ logs: DailyLog[] }>(`/api/logs?${q.toString()}`);
  },
  getTodayStatus: (date?: string) =>
    request<{ date: string; items: TodayBoardItem[] }>(
      `/api/logs/today-status${date ? `?date=${encodeURIComponent(date)}` : ''}`
    ),
  createLog: (payload: Record<string, unknown>) =>
    request<{ log: DailyLog }>('/api/logs', { method: 'POST', body: JSON.stringify(payload) }),
  updateLog: (id: number, payload: Record<string, unknown>) =>
    request<{ log: DailyLog }>(`/api/logs/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteLog: (id: number) =>
    request<{ deleted: boolean }>(`/api/logs/${id}`, { method: 'DELETE' }),
  reviewLog: (id: number, status: 'approved' | 'flagged' | 'pending', review_note = '') =>
    request<{ log: DailyLog }>(`/api/logs/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ status, review_note }),
    }),
  getExportCsvUrl: (params: { farmId?: string; shedId?: string; from?: string; to?: string; status?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.farmId && params.farmId !== 'all') q.set('farmId', params.farmId);
    if (params.shedId && params.shedId !== 'all') q.set('shedId', params.shedId);
    if (params.from) q.set('from', params.from);
    if (params.to) q.set('to', params.to);
    if (params.status && params.status !== 'all') q.set('status', params.status);
    return `/api/logs/export.csv?${q.toString()}`;
  },

  // Vaccines
  getVaccines: (params: { farmId?: string; shedId?: string; filter?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.farmId && params.farmId !== 'all') q.set('farmId', params.farmId);
    if (params.shedId && params.shedId !== 'all') q.set('shedId', params.shedId);
    if (params.filter && params.filter !== 'all') q.set('filter', params.filter);
    return request<{ vaccines: VaccineSchedule[]; today: string }>(`/api/vaccines?${q.toString()}`);
  },
  createVaccine: (payload: Record<string, unknown>) =>
    request<{ vaccines: VaccineSchedule[] }>('/api/vaccines', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateVaccine: (id: number, payload: Record<string, unknown>) =>
    request<{ vaccine: VaccineSchedule }>(`/api/vaccines/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  completeVaccine: (id: number, completed_date?: string) =>
    request<{ vaccine: VaccineSchedule }>(`/api/vaccines/${id}/complete`, {
      method: 'POST',
      body: JSON.stringify({ completed_date }),
    }),
  deleteVaccine: (id: number) =>
    request<{ deleted: boolean }>(`/api/vaccines/${id}`, { method: 'DELETE' }),

  // Analytics
  getAnalytics: (params: { from: string; to: string; shedId?: string; farmId?: string }) => {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.farmId && params.farmId !== 'all') q.set('farmId', params.farmId);
    if (params.shedId && params.shedId !== 'all') q.set('shedId', params.shedId);
    return request<AnalyticsResponse>(`/api/analytics?${q.toString()}`);
  },

  // Users (hierarchical)
  getUsers: () => request<{ users: User[] }>('/api/users'),
  createUser: (payload: Record<string, unknown>) =>
    request<{ user: User; temporaryPassword?: string }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (id: number, payload: Record<string, unknown>) =>
    request<{ user: User; temporaryPassword?: string }>(`/api/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Egg Stock
  getEggStock: (farmId?: string) =>
    request<EggStockResponse>(
      `/api/egg-stock${farmId && farmId !== 'all' ? `?farmId=${encodeURIComponent(farmId)}` : ''}`
    ),

  // Feed Catalog (Categories & Subcategories)
  getFeedCatalog: (includeInactive = false) =>
    request<{ categories: FeedCategory[] }>(`/api/feed-catalog?includeInactive=${includeInactive}`),
  createFeedCategory: (name: string) =>
    request<{ category: FeedCategory }>('/api/feed-categories', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteFeedCategory: (id: number) =>
    request<{ deleted?: boolean; archived?: boolean }>(`/api/feed-categories/${id}`, {
      method: 'DELETE',
    }),
  createFeedItem: (category_id: number, name: string) =>
    request<{ item: FeedItem }>('/api/feed-items', {
      method: 'POST',
      body: JSON.stringify({ category_id, name }),
    }),
  deleteFeedItem: (id: number) =>
    request<{ deleted?: boolean; archived?: boolean }>(`/api/feed-items/${id}`, {
      method: 'DELETE',
    }),

  // Feed & Stock
  getFeedStock: (farmId?: string) =>
    request<FeedStockResponse>(
      `/api/feed-stock${farmId && farmId !== 'all' ? `?farmId=${encodeURIComponent(farmId)}` : ''}`
    ),
  getMyFeedLoads: () =>
    request<{
      loads: Array<{
        id: number;
        txn_date: string;
        feed_type: string;
        item_name: string;
        category_name: string;
        quantity_kg: number;
        supplier: string;
        notes: string;
        photo_count: number;
      }>;
    }>('/api/feed-loads/mine'),
  addFeedStock: (payload: Record<string, unknown>) =>
    request<{ transaction: unknown }>('/api/feed-stock', { method: 'POST', body: JSON.stringify(payload) }),
  updateFeedStock: (id: number, payload: Record<string, unknown>) =>
    request<{ transaction: unknown }>(`/api/feed-stock/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteFeedStock: (id: number) =>
    request<{ deleted: boolean }>(`/api/feed-stock/${id}`, { method: 'DELETE' }),

  // Feed Batch Mixing
  getFeedBatches: (farmId?: string) =>
    request<FeedBatchesResponse>(
      `/api/feed-batches${farmId && farmId !== 'all' ? `?farmId=${encodeURIComponent(farmId)}` : ''}`
    ),
  createFeedBatch: (payload: {
    batch_date: string;
    batch_name?: string;
    farm_id?: number;
    items: { feed_item_id: number; quantity_kg: number }[];
    notes?: string;
  }) => request<{ batch: FeedBatch; summary: FeedBatchesResponse['summary'] }>('/api/feed-batches', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  updateFeedBatch: (
    id: number,
    payload: {
      batch_date: string;
      batch_name?: string;
      items: { feed_item_id: number; quantity_kg: number }[];
      notes?: string;
    }
  ) =>
    request<{ batch: FeedBatch; summary: FeedBatchesResponse['summary'] }>(`/api/feed-batches/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteFeedBatch: (id: number) =>
    request<{ deleted: boolean }>(`/api/feed-batches/${id}`, { method: 'DELETE' }),

  // Sales Register
  getSales: (farmId?: string) =>
    request<SalesResponse>(
      `/api/sales${farmId && farmId !== 'all' ? `?farmId=${encodeURIComponent(farmId)}` : ''}`
    ),
  createSale: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/sales', { method: 'POST', body: JSON.stringify(payload) }),
  updateSale: (id: number, payload: Record<string, unknown>) =>
    request<{
      ok: boolean;
      id: number;
      edited_at: string;
      edited_by: number;
      edited_by_name: string;
      edit_count: number;
    }>(`/api/sales/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  updateSaleStatus: (id: number, payment_status: 'paid' | 'pending') =>
    request<{ ok: boolean }>(`/api/sales/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ payment_status }),
    }),
  deleteSale: (id: number) =>
    request<{ deleted: boolean }>(`/api/sales/${id}`, { method: 'DELETE' }),

  // Medicine Register
  getMedicines: (shedId?: string, farmId?: string) => {
    const q = new URLSearchParams();
    if (farmId && farmId !== 'all') q.set('farmId', farmId);
    if (shedId && shedId !== 'all') q.set('shedId', shedId);
    const qs = q.toString();
    return request<{ medicines: MedicineLog[]; total_cost: number }>(`/api/medicines${qs ? `?${qs}` : ''}`);
  },
  createMedicine: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/medicines', { method: 'POST', body: JSON.stringify(payload) }),
  updateMedicine: (id: number, payload: Record<string, unknown>) =>
    request<{ ok: boolean; id: number }>(`/api/medicines/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteMedicine: (id: number) =>
    request<{ deleted: boolean }>(`/api/medicines/${id}`, { method: 'DELETE' }),

  deleteUser: (id: number) =>
    request<{ deleted: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),

  // Photos
  uploadPhoto: (payload: {
    entity_type: PhotoEntityType;
    entity_id: number;
    photo_kind: PhotoKind;
    data_url: string;
    original_name?: string;
    caption?: string;
  }) => request<{ photo: PhotoMeta }>('/api/photos', { method: 'POST', body: JSON.stringify(payload) }),
  deletePhoto: (id: number) =>
    request<{ deleted: boolean }>(`/api/photos/${id}`, { method: 'DELETE' }),

  getBackupJsonUrl: () => '/api/backup.json',

  // Daily Rates & Profit (Owner)
  getDailyRates: (params: { from: string; to: string; shedId?: string; farmId?: string }) => {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.farmId && params.farmId !== 'all') q.set('farmId', params.farmId);
    if (params.shedId && params.shedId !== 'all') q.set('shedId', params.shedId);
    return request<DailyRatesResponse>(`/api/daily-rates?${q.toString()}`);
  },
  saveDailyRate: (date: string, payload: { egg_rate_per_tray: number; feed_rate_per_kg: number; notes?: string }) =>
    request<{ ok: boolean }>(`/api/daily-rates/${encodeURIComponent(date)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  saveFeedItemRate: (payload: { feed_item_id: number; rate_per_kg: number; rate_date?: string }) =>
    request<{ ok: boolean }>('/api/feed-item-rates', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
