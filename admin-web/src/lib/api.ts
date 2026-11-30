const TOKEN_KEY = 'yanmiao_admin_token';

export function getAdminToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined)
  };
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetch(`/admin/v1${path}`, { ...init, headers });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    if (res.status === 401) {
      setAdminToken(null);
    }
    throw new ApiError(
      json?.error?.code || 'REQUEST_FAILED',
      json?.error?.message || `请求失败 (${res.status})`,
      res.status
    );
  }
  return json.data as T;
}
