import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  analyzeDeedOnServer,
  analyzeGeneralDocumentOnServer,
  analyzeTextDeedOnServer,
  chatWithJudicialConsultantOnServer,
  consultStatuteArticleOnServer,
  draftLegalMemorandumOnServer,
  expandDeedDetailsOnServer,
  generateAppealBriefOnServer,
} from './server/geminiService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://advisor.alzubyani.com',
  'https://www.advisor.alzubyani.com',
  'https://aldubyane-web.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

function getAllowedCorsOrigins(): Set<string> {
  const allowed = new Set(DEFAULT_ALLOWED_ORIGINS);
  const extra = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  for (const origin of extra) allowed.add(origin);
  if (process.env.APP_URL) {
    try {
      allowed.add(new URL(process.env.APP_URL).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  return allowed;
}

function redactSecretPatterns(text: string): string {
  return String(text || '').replace(
    /(?:AIza[0-9A-Za-z_-]{8,}|AQ\.[0-9A-Za-z_.-]{8,})/g,
    '[REDACTED_KEY]'
  );
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '50mb' }));

  const allowedOrigins = getAllowedCorsOrigins();
  app.use('/api', (req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/gemini/analyze-deed', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const pageImages = Array.isArray(body.pageImages)
        ? body.pageImages
            .slice(0, 8)
            .filter(
              (img: any) =>
                img &&
                typeof img === 'object' &&
                typeof img.base64 === 'string' &&
                img.base64.length >= 100
            )
            .map((img: any, idx: number) => ({
              base64: img.base64,
              mimeType: typeof img.mimeType === 'string' ? img.mimeType : 'image/jpeg',
              pageNumber: typeof img.pageNumber === 'number' ? img.pageNumber : idx + 1,
            }))
        : undefined;

      const outcome = await analyzeDeedOnServer({
        fileBase64: typeof body.fileBase64 === 'string' ? body.fileBase64 : undefined,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 260) : undefined,
        documentText: typeof body.documentText === 'string' ? body.documentText.slice(0, 120000) : undefined,
        userPartyRole: typeof body.userPartyRole === 'string' ? body.userPartyRole : undefined,
        pageImages,
      });
      res.json(outcome);
    } catch {
      res.status(502).json({ parsed: null, errorCode: 'SERVER_ERROR' });
    }
  });

  app.post('/api/gemini/analyze-text-deed', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      if (typeof body.nasSok !== 'string' || !body.nasSok.trim()) {
        res.status(400).json({ error: 'INVALID_INPUT' });
        return;
      }
      const text = await analyzeTextDeedOnServer({
        nasSok: body.nasSok.slice(0, 120000),
        userPartyRole: typeof body.userPartyRole === 'string' ? body.userPartyRole : undefined,
      });
      res.json({ text });
    } catch {
      res.status(502).json({ text: null });
    }
  });

  app.post('/api/gemini/expand-deed', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const mode = body.mode === 'reasoning_deep' ? 'reasoning_deep' : 'post_deadline_deep';
      const parsed = await expandDeedDetailsOnServer({
        compactContext:
          body.compactContext && typeof body.compactContext === 'object' ? body.compactContext : {},
        mode,
        userPartyRole: typeof body.userPartyRole === 'string' ? body.userPartyRole : undefined,
      });
      res.json({ parsed });
    } catch {
      res.status(502).json({ parsed: null });
    }
  });

  app.post('/api/gemini/analyze-document', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const parsed = await analyzeGeneralDocumentOnServer({
        documentText: typeof body.documentText === 'string' ? body.documentText.slice(0, 120000) : undefined,
        documentType: typeof body.documentType === 'string' ? body.documentType.slice(0, 200) : undefined,
        imageBase64: typeof body.imageBase64 === 'string' ? body.imageBase64 : undefined,
        fileBase64: typeof body.fileBase64 === 'string' ? body.fileBase64 : undefined,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 260) : undefined,
        caseFocus: typeof body.caseFocus === 'string' ? body.caseFocus.slice(0, 500) : undefined,
      });
      res.json({ parsed });
    } catch {
      res.status(502).json({ parsed: null });
    }
  });

  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const messages = Array.isArray(body.messages) ? body.messages.slice(-40) : [];
      const outcome = await chatWithJudicialConsultantOnServer({
        messages,
        roleId: typeof body.roleId === 'string' ? body.roleId : 'general',
        modelChoice: typeof body.modelChoice === 'string' ? body.modelChoice : undefined,
        userPartyRole: typeof body.userPartyRole === 'string' ? body.userPartyRole : undefined,
        deedContext: body.deedContext && typeof body.deedContext === 'object' ? body.deedContext : null,
        analysis: body.analysis && typeof body.analysis === 'object' ? body.analysis : null,
      });

      if (!outcome.reply) {
        console.error('[API /api/gemini/chat Failed]', {
          status: outcome.status || 502,
          errorCode: outcome.errorCode,
          modelAttempted: outcome.modelAttempted,
          errorMessage: outcome.errorMessage,
        });
        res.status(outcome.status || 502).json({
          reply: null,
          modelAttempted: outcome.modelAttempted,
          errorCode: outcome.errorCode || 'AI_ERROR',
          errorMessage: outcome.errorMessage || 'Failed to generate chat response.',
        });
        return;
      }

      res.json({
        reply: outcome.reply,
        modelAttempted: outcome.modelAttempted,
      });
    } catch (err: any) {
      const safeMessage = redactSecretPatterns(String(err?.message || 'Unexpected server error'));
      console.error('[API /api/gemini/chat Unhandled Error]', safeMessage);
      res.status(502).json({
        reply: null,
        errorCode: 'SERVER_ERROR',
        errorMessage: 'Unexpected server error while processing consultation request.',
      });
    }
  });

  app.post('/api/gemini/draft-memo', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
        res.status(400).json({ error: 'INVALID_INPUT' });
        return;
      }
      const parsed = await draftLegalMemorandumOnServer({
        prompt: body.prompt.slice(0, 120000),
      });
      res.json({ parsed });
    } catch {
      res.status(502).json({ parsed: null });
    }
  });

  app.post('/api/gemini/appeal-brief', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const text = await generateAppealBriefOnServer({
        detailedDeed:
          body.detailedDeed && typeof body.detailedDeed === 'object' ? body.detailedDeed : {},
        appellantRole: typeof body.appellantRole === 'string' ? body.appellantRole.slice(0, 200) : undefined,
        focusDefects: typeof body.focusDefects === 'string' ? body.focusDefects.slice(0, 2000) : undefined,
      });
      res.json({ text });
    } catch {
      res.status(502).json({ text: null });
    }
  });

  app.post('/api/gemini/consult-statute', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      if (typeof body.statuteName !== 'string' || typeof body.text !== 'string') {
        res.status(400).json({ error: 'INVALID_INPUT' });
        return;
      }
      const answer = await consultStatuteArticleOnServer({
        statuteName: body.statuteName.slice(0, 200),
        articleNumber: Number(body.articleNumber) || 0,
        title: typeof body.title === 'string' ? body.title.slice(0, 300) : '',
        text: body.text.slice(0, 10000),
      });
      res.json({ answer });
    } catch {
      res.status(502).json({ answer: null });
    }
  });

  const staticPages: Array<{ routes: string[]; fileName: string }> = [
    { routes: ['/privacy', '/privacy/'], fileName: 'privacy.html' },
    { routes: ['/about', '/about/'], fileName: 'about.html' },
    { routes: ['/faq', '/faq/'], fileName: 'faq.html' },
  ];
  for (const page of staticPages) {
    const filePath = path.resolve(__dirname, 'public', page.fileName);
    app.get(page.routes, (_req, res, next) => {
      if (fs.existsSync(filePath)) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.sendFile(filePath);
        return;
      }
      next();
    });
  }

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
