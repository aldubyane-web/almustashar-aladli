import { UserPartyRole } from '../types/legal';
import { postApiJson } from './apiClient';
import { analyzeDeedTextToFormattedReport } from './clientDeedAnalyzer';

/**
 * تحليل نص الصك أو المحضر:
 * - يستخدم نقطة التحليل إذا كانت متاحة (بيئة الخادم أو VITE_API_BASE_URL).
 * - يعمل مباشرة وبشكل كامل داخل المتصفح على GitHub Pages عند عدم توفر خادم خلفي،
 *   مع الالتزام الحرفي بنص الصك وحساب مدد الاعتراض (30 يوماً / 10 أيام للمستعجل).
 */
export async function tahlilSok(
  nasSok: string,
  userPartyRole: UserPartyRole = 'unspecified'
): Promise<string> {
  const cleaned = (nasSok || '').trim();
  if (!cleaned) {
    return '❌ خطأ: يرجى إدخال نص الصك أو المحضر للتحليل.';
  }

  const attempt = await postApiJson<{ success?: boolean; result?: unknown }>('/api/tahlil-sok', {
    nasSok: cleaned,
    userPartyRole,
  });

  if (attempt.ok && attempt.data?.success) {
    const resultText =
      typeof attempt.data.result === 'string'
        ? attempt.data.result.trim()
        : attempt.data.result
          ? JSON.stringify(attempt.data.result, null, 2)
          : '';
    if (resultText) {
      return resultText;
    }
  }

  // Fallback directly to the in-browser literal Saudi deed analyzer (works 100% on GitHub Pages)
  return analyzeDeedTextToFormattedReport(cleaned, userPartyRole);
}
