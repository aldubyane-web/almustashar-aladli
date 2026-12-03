import { safeParseHttpJsonResponse } from './deedNormalization';
import { UserPartyRole } from '../types/legal';

/**
 * استدعاء تحليل نص الصك أو المحضر عبر المسار الخادمي الآمن (/api/tahlil-sok)
 * يعالج الاستجابة بأمان ويعيد رسالة خطأ واضحة ومفيدة عند أي تعذر فعلي.
 */
export async function tahlilSok(
  nasSok: string,
  userPartyRole: UserPartyRole = 'unspecified'
): Promise<string> {
  if (!nasSok || !nasSok.trim()) {
    return '❌ خطأ: يرجى إدخال نص الصك أو المحضر للتحليل.';
  }

  try {
    const response = await fetch('/api/tahlil-sok', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ nasSok: nasSok.trim(), userPartyRole }),
    });

    const parsed = await safeParseHttpJsonResponse(response);
    const data = parsed.data;

    if (!response.ok || !data?.success) {
      const msg = parsed.friendlyError || 'تعذر إتمام تحليل نص الصك حالياً. يرجى المحاولة مرة أخرى.';
      return msg.startsWith('❌') ? msg : `❌ خطأ: ${msg}`;
    }

    const resultText =
      typeof data.result === 'string'
        ? data.result.trim()
        : data.result
        ? JSON.stringify(data.result, null, 2)
        : '';

    if (!resultText) {
      return '❌ خطأ: لم تصل نتيجة تحليل مكتملة من الخادم. يرجى المحاولة مرة أخرى.';
    }

    return resultText;
  } catch (err: any) {
    const message =
      err?.name === 'AbortError'
        ? 'انتهت مهلة الاتصال بالخادم. يرجى المحاولة مرة أخرى.'
        : 'تعذر الاتصال بالخادم حالياً. يرجى التحقق من الاتصال بالإنترنت والمحاولة مرة أخرى.';
    return `❌ خطأ: ${message}`;
  }
}
