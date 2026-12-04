let inMemoryAuthToken: string | null = null;

const DEFAULT_TIMEOUT_MS = 30_000;
// Endpoint autentikasi menangani 401-nya sendiri (mis. salah password) sehingga tidak memicu logout global.
const AUTH_ENDPOINTS = ['/api/auth/login', '/api/auth/me', '/api/auth/logout', '/api/auth/status'];

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function setAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

/** Mendaftarkan callback yang dipanggil saat API menolak sesi (401) di luar endpoint autentikasi. */
export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export interface ApiFetchOptions extends RequestInit {
  /** Batas waktu request dalam ms (default 30 detik). */
  timeoutMs?: number;
}

export async function apiFetch<T>(url: string, options: ApiFetchOptions = {}): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: externalSignal, ...fetchOptions } = options;

  const headers = new Headers(fetchOptions.headers);
  if (!headers.has('Content-Type') && fetchOptions.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', forwardAbort, { once: true });
  }

  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      ...fetchOptions,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });
    text = await response.text();
  } catch (err) {
    if (timedOut) {
      throw new Error('Server tidak merespons tepat waktu. Silakan coba lagi.');
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err; // dibatalkan oleh pemanggil (mis. unmount) - biarkan pemanggil menanganinya
    }
    throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', forwardAbort);
  }

  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`Respon server tidak valid (${response.status}).`);
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !AUTH_ENDPOINTS.some((p) => url.startsWith(p))) {
      unauthorizedListeners.forEach((listener) => listener());
    }
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Permintaan gagal dengan status ${response.status}.`;
    throw new Error(message);
  }

  return data as T;
}
