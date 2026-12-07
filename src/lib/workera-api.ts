/**
 * Workera API Client (Desktop)
 * ==================================
 * Credentials are stored in localStorage and sent with each request.
 *
 * Modes:
 * - proxy: /api/workera/proxy (Vercel Edge, recomendado)
 * - cloudflare: Cloudflare Worker proxy
 * - direct: browser -> Workera API (puede fallar por CORS/geo)
 */

const PROXY_URL = '/api/workera/proxy';
const CF_WORKER_URL = 'https://workera-proxy.asesoriasintegralescyj.workers.dev';
const DIRECT_BASE_URL = 'https://workera.com/apiClient/v1';
const TIMEOUT_MS = 20000;
const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 1500;

// ── Credentials management ──
const CREDS_KEY = 'workera_credentials';

export interface WorkeraCredentials {
  apiUser: string;
  apiKey: string;
}

export function getCredentials(): WorkeraCredentials | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem(CREDS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      return { apiUser: String(parsed?.apiUser || '').trim(), apiKey: String(parsed?.apiKey || '').trim() };
    }
  } catch {}
  return null;
}

export function setCredentials(creds: WorkeraCredentials): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(CREDS_KEY, JSON.stringify({ apiUser: String(creds.apiUser || '').trim(), apiKey: String(creds.apiKey || '').trim() }));
  }
}

export function hasCredentials(): boolean {
  const c = getCredentials();
  return !!(c && c.apiUser && c.apiKey);
}

// ── Connection mode ──
export type ConnectionMode = 'proxy' | 'cloudflare' | 'direct';

let currentMode: ConnectionMode = 'proxy';

export function setConnectionMode(mode: ConnectionMode): void {
  currentMode = mode;
  if (typeof window !== 'undefined') {
    localStorage.setItem('workera_mode', mode);
  }
}

export function getConnectionMode(): ConnectionMode {
  if (typeof window !== 'undefined') {
    const stored = localStorage.getItem('workera_mode');
    if (stored === 'proxy' || stored === 'cloudflare' || stored === 'direct') return stored;
  }
  return currentMode;
}

// ── Types ──
export interface WorkeraEmployee {
  code: string;
  name: string;
  lastName: string;
  identification: string;
  corporateMail?: string;
  branchOfficeName?: string;
  branchOfficeCode?: string;
  employeeStatus: string;
  positionName?: string;
  departmentName?: string;
  costCenterName?: string;
  contractType?: string;
  [key: string]: any;
}

export interface WorkeraBranchOffice {
  code: string;
  name: string;
  [key: string]: any;
}

export interface WorkeraAttendanceRecord {
  id: number;
  attendanceDate: string;
  attendanceType: number;
  attendanceStatus: string;
  origin: string;
  originCode?: string;
  employee: {
    code: string;
    name: string;
    lastName: string;
    identification?: string;
  } | null;
  branchOffice?: {
    code: string;
    name: string;
  } | null;
  checkIn?: string;
  checkOut?: string;
  [key: string]: any;
}

export interface PaginatedResponse<T> {
  data: T[];
  page: number;
  totalPages: number;
  totalResult: number;
  [key: string]: any;
}

// ── Labels ──
export const ATTENDANCE_TYPE_LABELS: Record<number, string> = {
  0: 'Normal',
  1: 'Atraso',
  2: 'Salida temprana',
  3: 'Ausencia',
  4: 'Falta justificada',
  5: 'Permiso',
  6: 'Vacaciones',
  7: 'Feriado',
  8: 'Colación',
  9: 'Horas extra',
};

export const ORIGIN_LABELS: Record<string, string> = {
  MANUAL: 'Manual',
  QR: 'QR',
  BIOMETRIC: 'Biométrico',
  RFID: 'RFID',
  WEB: 'Web',
  MOBILE: 'App Móvil',
};

// ── Fetch helper ──
async function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function proxyFetch(url: string, options: RequestInit): Promise<Response> {
  for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt++) {
    try {
      const resp = await fetchWithTimeout(url, options);
      if (!resp.ok && (resp.status >= 500 || resp.status === 502 || resp.status === 408)) {
        if (attempt <= MAX_RETRIES) {
          await new Promise(r => setTimeout(r, RETRY_DELAY_MS * attempt));
          continue;
        }
      }
      return resp;
    } catch (error: any) {
      if (error.name === 'AbortError' && attempt <= MAX_RETRIES) {
        await new Promise(r => setTimeout(r, RETRY_DELAY_MS * attempt));
        continue;
      }
      throw error;
    }
  }
  throw new Error('Maximos reintentos alcanzados');
}

/**
 * Build headers with credentials from localStorage
 */

function buildCredHeaders(): Record<string, string> {
  const creds = getCredentials();
  const headers: Record<string, string> = {};
  if (creds?.apiUser) headers['X-Api-User'] = creds.apiUser;
  if (creds?.apiKey) headers['X-Api-Key'] = creds.apiKey;
  return headers;
}

function cleanParams(params: Record<string, string | undefined | null>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') out[k] = String(v);
  }
  return out;
}

async function requestWorkera(endpoint: string, params: Record<string, string | undefined | null> = {}): Promise<any> {
  const mode = getConnectionMode();
  const clean = cleanParams(params);
  const creds = getCredentials();
  const credHeaders = buildCredHeaders();

  let url = '';
  const headers: Record<string, string> = { Accept: 'application/json' };

  if (mode === 'direct') {
    if (!creds?.apiUser || !creds?.apiKey) {
      throw new Error('Credenciales no configuradas. Ingresa API_USER y API_KEY.');
    }
    const qs = new URLSearchParams(clean).toString();
    url = `${DIRECT_BASE_URL}/${endpoint}${qs ? '?' + qs : ''}`;
    headers['API_USER'] = creds.apiUser;
    headers['API_KEY'] = creds.apiKey;
  } else if (mode === 'cloudflare') {
    const qs = new URLSearchParams({ endpoint, ...clean }).toString();
    url = `${CF_WORKER_URL}?${qs}`;
    Object.assign(headers, credHeaders);
  } else {
    const qs = new URLSearchParams({ endpoint, ...clean }).toString();
    url = `${PROXY_URL}?${qs}`;
    Object.assign(headers, credHeaders);
  }

  const resp = await proxyFetch(url, { method: 'GET', headers });

  const text = await resp.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: String(text || '').slice(0, 300) }; }

  if (!resp.ok) {
    const msg = data?.error || data?.message || ('Error ' + resp.status);
    const err: any = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    err.status = resp.status;
    err.data = data;
    err.geoBlocked = resp.status === 406 || /geo|country|bloque|cloudfront/i.test(String(msg) + ' ' + JSON.stringify(data||{}));
    throw err;
  }
  return data;
}

export const workeraApi = {
  async getBranchOffices(page: number = 1): Promise<{ data: WorkeraBranchOffice[]; page: number; totalPages: number; totalResult: number }> {
    return requestWorkera('branchOffice', { page: String(page) });
  },
  async getEmployees(params: { page?: number; employees?: string; branchOffice?: string; } = {}): Promise<PaginatedResponse<WorkeraEmployee>> {
    return requestWorkera('employee', {
      page: String(params.page || 1),
      employees: params.employees,
      branchOffice: params.branchOffice,
    });
  },
  async getAttendance(params: { page?: number; start?: string; end?: string; employees?: string; branchOffice?: string; department?: string; } = {}): Promise<PaginatedResponse<WorkeraAttendanceRecord>> {
    return requestWorkera('attendanceData', {
      page: String(params.page || 1),
      start: params.start,
      end: params.end,
      employees: params.employees,
      branchOffice: params.branchOffice,
      department: params.department,
    });
  },
};
