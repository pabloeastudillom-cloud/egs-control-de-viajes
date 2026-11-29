import * as SecureStore from 'expo-secure-store';

const KEY_API_URL = 'egs_api_base_url';
const KEY_TOKEN = 'egs_auth_token';

// Default to local LAN backend so Expo Go on a physical phone connects automatically (editable in Login screen)
const DEFAULT_API_URL = 'http://192.168.1.69:4000';

let cachedUrl: string | null = null;
let cachedToken: string | null = null;

export type TripService = 'uber' | 'didi' | 'indrive' | 'otro';

export interface UserProfile {
  id: number;
  workerId: string;
  name: string;
  role: 'admin' | 'worker';
  clabe?: string | null;
  clabeBank?: string | null;
}

export interface PolicyFlag {
  code: string;
  message: string;
}

export interface NotificationItem {
  id: number;
  tripId: number | null;
  type: string;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
}

export interface TripRecord {
  id: number;
  workerId: string;
  workerName: string;
  date: string;
  service: TripService;
  price: number;
  reimbursedAmount: number;
  capApplied: number;
  origin: string;
  destination: string;
  notes: string;
  screenshotUrl: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  paidAt?: string | null;
  paidBy?: string | null;
  paymentReference?: string;
  duplicateOfId?: number | null;
  duplicateReason?: string | null;
  policyFlags?: PolicyFlag[];
  createdAt: string;
}

export interface ReceiptExtraction {
  engine: string;
  service: TripService | null;
  price: number | null;
  date: string | null;
  time: string | null;
  origin: 'entrance' | 'departure' | null;
  destination: string | null;
  receiptFolio: string | null;
  confidence: number;
  notes?: string | null;
}

export interface DuplicateMatch {
  id: number;
  workerId: string;
  workerName: string;
  date: string;
  service: TripService | string;
  price: number;
  status: 'pending' | 'approved' | 'rejected' | string;
  screenshotUrl: string | null;
  createdAt: string;
  layer?: 'sha256' | 'dhash' | 'folio' | 'logical' | string;
  severity?: 'exact' | 'probable';
  similarity?: number;
  reason?: string;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  severity: 'exact' | 'probable' | null;
  match?: DuplicateMatch | null;
}

export interface AnalyzeReceiptPayload {
  screenshot: string;
  workerId?: string;
  date?: string;
  price?: number;
  service?: string;
  receiptFolio?: string;
  dhash?: string;
  extractedText?: string;
}

export interface AnalyzeReceiptResponse {
  extraction: ReceiptExtraction;
  duplicate: DuplicateCheckResult;
  geminiConfigured: boolean;
  hashes?: {
    sha256: string | null;
    dhash: string | null;
  };
}

export async function getApiUrl(): Promise<string> {
  if (cachedUrl) return cachedUrl;
  const saved = await SecureStore.getItemAsync(KEY_API_URL);
  cachedUrl = (saved || DEFAULT_API_URL).replace(/\/$/, '');
  return cachedUrl;
}

export async function setApiUrl(url: string): Promise<void> {
  const clean = url.trim().replace(/\/$/, '');
  cachedUrl = clean;
  await SecureStore.setItemAsync(KEY_API_URL, clean);
}

export async function getAuthToken(): Promise<string | null> {
  if (cachedToken !== null) return cachedToken || null;
  const saved = await SecureStore.getItemAsync(KEY_TOKEN);
  cachedToken = saved || '';
  return saved;
}

export async function setAuthToken(token: string | null): Promise<void> {
  cachedToken = token || '';
  if (token) {
    await SecureStore.setItemAsync(KEY_TOKEN, token);
  } else {
    await SecureStore.deleteItemAsync(KEY_TOKEN);
  }
}

export function resolveReceiptUrl(baseUrl: string, path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  return `${baseUrl}${path}`;
}

export async function apiRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const baseUrl = await getApiUrl();
  const token = await getAuthToken();

  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && typeof options.body === 'string') {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error de servidor (${res.status})`);
  }
  return data as T;
}

export const MobileAPI = {
  async healthCheck(customUrl?: string): Promise<boolean> {
    const base = (customUrl || (await getApiUrl())).replace(/\/$/, '');
    const res = await fetch(`${base}/api/health`);
    if (!res.ok) return false;
    const json = await res.json();
    return json?.status === 'ok';
  },

  /** Unified intelligent login that auto-detects admin or worker role. */
  async login(identifier: string, password: string): Promise<UserProfile> {
    const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    await setAuthToken(res.token);
    return res.user;
  },

  async loginWorker(workerId: string, password: string): Promise<UserProfile> {
    const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role: 'worker', workerId, password }),
    });
    await setAuthToken(res.token);
    return res.user;
  },

  async loginAdmin(pin: string): Promise<UserProfile> {
    const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role: 'admin', pin }),
    });
    await setAuthToken(res.token);
    return res.user;
  },

  async getMe(): Promise<UserProfile> {
    const res = await apiRequest<{ user: UserProfile }>('/api/auth/me');
    return res.user;
  },

  async updateMyProfile(payload: { clabe?: string }): Promise<{ clabe: string; clabeBank: string }> {
    return await apiRequest<{ clabe: string; clabeBank: string }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getNotifications(): Promise<{ notifications: NotificationItem[]; unread: number }> {
    return await apiRequest<{ notifications: NotificationItem[]; unread: number }>('/api/notifications');
  },

  async markNotificationsRead(): Promise<{ updated: number }> {
    return await apiRequest<{ updated: number }>('/api/notifications/read-all', { method: 'POST' });
  },

  async requestRecovery(identifier: string, note = '') {
    return await apiRequest<{ message: string }>('/api/auth/recovery/request', {
      method: 'POST',
      body: JSON.stringify({ identifier, note }),
    });
  },

  async verifyRecovery(code: string, newPassword: string) {
    const res = await apiRequest<{ token: string; user: UserProfile; message: string }>('/api/auth/recovery/verify', {
      method: 'POST',
      body: JSON.stringify({ code, newPassword }),
    });
    await setAuthToken(res.token);
    return res;
  },

  async getSettings() {
    return await apiRequest<{ reimbursementCap: number; locations: string[] }>('/api/settings');
  },

  async getSummary() {
    return await apiRequest<{
      weekRange: { start: string; end: string };
      reimbursementCap: number;
      counts: { total: number; pending: number; approved: number; rejected: number; week: number; month: number };
      totals: { reportedWeek: number; reimbursedWeek: number; reportedMonth: number; reimbursedMonth: number; savingsMonth: number };
    }>('/api/reports/summary');
  },

  async getTrips(status?: string): Promise<TripRecord[]> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await apiRequest<{ trips: TripRecord[] }>(`/api/trips${qs}`);
    const base = await getApiUrl();
    return (res.trips || []).map((t) => ({
      ...t,
      screenshotUrl: resolveReceiptUrl(base, t.screenshotUrl),
    }));
  },

  /** Runs Gemini/OCR receipt extraction and 3-layer anti-duplicate verification. */
  async analyzeReceipt(payload: AnalyzeReceiptPayload): Promise<AnalyzeReceiptResponse> {
    const res = await apiRequest<AnalyzeReceiptResponse>('/api/trips/analyze-receipt', {
      method: 'POST',
      body: JSON.stringify({
        screenshot: payload.screenshot,
        workerId: payload.workerId,
        date: payload.date,
        price: payload.price,
        service: payload.service,
        receiptFolio: payload.receiptFolio,
        dhash: payload.dhash,
        extractedText: payload.extractedText,
      }),
    });

    if (res?.duplicate?.match?.screenshotUrl) {
      const base = await getApiUrl();
      res.duplicate.match.screenshotUrl = resolveReceiptUrl(base, res.duplicate.match.screenshotUrl);
    }
    return res;
  },

  async createTrip(payload: {
    date: string;
    service: TripService;
    price: number;
    origin: string;
    destination: string;
    notes: string;
    imageUri?: string | null;
    receiptFolio?: string | null;
    ocrMeta?: ReceiptExtraction | null;
  }) {
    const form = new FormData();
    form.append('date', payload.date);
    form.append('service', payload.service);
    form.append('price', String(payload.price));
    form.append('origin', payload.origin);
    form.append('destination', payload.destination);
    form.append('notes', payload.notes);

    if (payload.receiptFolio) {
      form.append('receiptFolio', payload.receiptFolio);
    }
    if (payload.ocrMeta) {
      form.append('ocrMeta', JSON.stringify(payload.ocrMeta));
    }

    if (payload.imageUri) {
      const filename = payload.imageUri.split('/').pop() || `recibo-${Date.now()}.jpg`;
      const ext = filename.split('.').pop()?.toLowerCase() || 'jpg';
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      form.append('screenshot', {
        uri: payload.imageUri,
        name: filename,
        type: mime,
      } as any);
    }

    return await apiRequest<{ trip: TripRecord }>('/api/trips', {
      method: 'POST',
      body: form,
    });
  },

  async updateTripStatus(id: number, status: 'approved' | 'rejected', rejectionReason = '') {
    return await apiRequest<{ trip: TripRecord }>(`/api/trips/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, rejectionReason }),
    });
  },

  async bulkApproveTrips(ids: number[]): Promise<{ approvedCount: number; skippedClosed: number; totalReimbursed: number }> {
    return await apiRequest<{ approvedCount: number; skippedClosed: number; totalReimbursed: number }>('/api/trips/bulk-approve', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async markTripsPaid(ids: number[], reference = 'Transferencia SPEI'): Promise<{ updated: number; paidAt: string; reference: string }> {
    return await apiRequest<{ updated: number; paidAt: string; reference: string }>('/api/trips/mark-paid', {
      method: 'POST',
      body: JSON.stringify({ ids, reference }),
    });
  },
};
