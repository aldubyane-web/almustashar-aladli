import { UserPartyRole } from '../types/legal';
import { analyzeTextDeedClient } from './geminiClientService';

/**
 * تحليل نص الصك أو المحضر عبر نقطة النهاية الخلفية (/api/gemini/analyze-text-deed)
 * مع محرك احتياطي حرفي داخل المتصفح لضمان الاستمرارية.
 */
export async function tahlilSok(
  nasSok: string,
  userPartyRole: UserPartyRole = 'unspecified'
): Promise<string> {
  return analyzeTextDeedClient(nasSok, userPartyRole);
}
