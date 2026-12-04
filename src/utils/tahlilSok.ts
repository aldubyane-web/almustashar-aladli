import { UserPartyRole } from '../types/legal';
import { analyzeTextDeedClient } from './geminiClientService';

/**
 * تحليل نص الصك أو المحضر مباشرة من المتصفح عبر @google/genai
 * مع محرك احتياطي حرفي مدمج داخل المتصفح لضمان العمل الكامل على GitHub Pages دون أي خادم خلفي.
 */
export async function tahlilSok(
  nasSok: string,
  userPartyRole: UserPartyRole = 'unspecified'
): Promise<string> {
  return analyzeTextDeedClient(nasSok, userPartyRole);
}
