/**
 * طبقة الاتصال الذكية للتطبيق:
 * - تدعم الربط مع خادم خارجي عبر VITE_API_BASE_URL عند النشر على GitHub Pages.
 * - تعمل تلقائياً مع المسارات المحلية (/api/...) عند التشغيل عبر خادم التطبيق.
 * - تكتشف تلقائياً بيئة الاستضافة الثابتة (مثل GitHub Pages دون خادم) لتعمل الميزات
 *   مباشرة داخل المتصفح دون إظهار أخطاء 404 أو تعطل.
 */

const CONFIGURED_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

let cachedBackendUnavailable: boolean | null = null;

function isKnownStaticOnlyHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (CONFIGURED_API_BASE) return false;
  const host = (window.location.hostname || '').toLowerCase();
  // GitHub Pages (*.github.io) or file/static preview without an explicit backend URL
  if (host.endsWith('.github.io')) return true;
  return false;
}

export function hasConfiguredExternalApi(): boolean {
  return Boolean(CONFIGURED_API_BASE);
}

export function isBackendLikelyAvailable(): boolean {
  if (cachedBackendUnavailable === true) return false;
  if (isKnownStaticOnlyHost()) {
    cachedBackendUnavailable = true;
    return false;
  }
  return true;
}

export function markBackendUnavailable(): void {
  if (!CONFIGURED_API_BASE) {
    cachedBackendUnavailable = true;
  }
}

export function buildApiUrl(apiPath: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (CONFIGURED_API_BASE) {
    return `${CONFIGURED_API_BASE}${normalizedPath}`;
  }
  return normalizedPath;
}

export function getPublicAssetUrl(fileName: string): string {
  const cleanName = fileName.replace(/^\/+/, '');
  const base = import.meta.env.BASE_URL || './';
  if (base === './' || base === '.') {
    return `./${cleanName}`;
  }
  return `${base.replace(/\/+$/, '')}/${cleanName}`;
}

export interface ApiJsonAttemptResult<T = any> {
  ok: boolean;
  data?: T;
  backendUnavailable: boolean;
  status?: number;
  errorMessage?: string;
}

export async function postApiJson<T = any>(
  apiPath: string,
  payload: unknown,
  options?: { timeoutMs?: number }
): Promise<ApiJsonAttemptResult<T>> {
  if (!isBackendLikelyAvailable()) {
    return { ok: false, backendUnavailable: true };
  }

  const url = buildApiUrl(apiPath);
  const controller = new AbortController();
  const timeoutId =
    options?.timeoutMs && options.timeoutMs > 0
      ? window.setTimeout(() => controller.abort(), options.timeoutMs)
      : null;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const rawText = await response.text();
    const trimmed = rawText.trim();

    // Static hosts (like GitHub Pages custom domains) return 404/405 HTML for /api/*
    const looksLikeHtml =
      contentType.includes('text/html') ||
      trimmed.startsWith('<!doctype') ||
      trimmed.startsWith('<!DOCTYPE') ||
      trimmed.startsWith('<html');

    if (response.status === 404 || response.status === 405 || looksLikeHtml) {
      markBackendUnavailable();
      return {
        ok: false,
        backendUnavailable: true,
        status: response.status,
      };
    }

    let parsed: any = null;
    if (trimmed) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        // Non-JSON unexpected response on static host
        markBackendUnavailable();
        return {
          ok: false,
          backendUnavailable: true,
          status: response.status,
        };
      }
    }

    if (!response.ok || (parsed && parsed.success === false)) {
      return {
        ok: false,
        backendUnavailable: response.status >= 502 && response.status <= 504,
        status: response.status,
        data: parsed,
        errorMessage:
          parsed?.error ||
          parsed?.message ||
          'تعذر استكمال الطلب حالياً. يرجى المحاولة مرة أخرى.',
      };
    }

    return {
      ok: true,
      backendUnavailable: false,
      status: response.status,
      data: parsed as T,
    };
  } catch {
    // Network unreachable, CORS blocked, or offline -> allow seamless client-side engine
    return {
      ok: false,
      backendUnavailable: true,
    };
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}
