import { Router, Request, Response } from 'express';
import { ScrapeControllerV2 } from '../controllers/scrape/ScrapeControllerV2';
import { GoogleSerpController } from '../controllers/scrape/GoogleSerpController';
import { ApiKeyGuard } from '../middleware/ApiKeyGuard';

/**
 * Compatibility routes for older HeadlessX clients.
 *
 * The published `n8n-nodes-headlessx` community node (v2.0.1) still calls the
 * pre-2.1 paths (`/api/website/*`, `/api/google-serp/*`, `/api/status`) and
 * sends `Authorization: Bearer <key>`. The current API lives under
 * `/api/operators/*` and uses `x-api-key`.
 *
 * These aliases let that node keep working without rebuilding n8n. New
 * integrations should use the `/api/operators/*` routes directly.
 */
const router = Router();

type LegacyHandler = (req: Request, res: Response) => void | Promise<void>;

/**
 * The old node reads `response.data` as the HTML string. The current controller
 * returns `{ url, html, stats }`, so mirror the HTML into `data` for these
 * legacy paths only.
 */
function withLegacyHtmlData(handler: LegacyHandler) {
    return (req: Request, res: Response) => {
        const originalJson = res.json.bind(res);
        (res as any).json = (body: any) => {
            if (body && typeof body === 'object' && typeof body.html === 'string' && body.data === undefined) {
                body.data = body.html;
            }
            return originalJson(body);
        };
        return handler(req, res);
    };
}

router.get('/status', ApiKeyGuard, (_req: Request, res: Response) => {
    res.json({
        success: true,
        status: 'online',
        service: 'HeadlessX V2 Pro Backend (Headfox JS)',
        version: '2.1.2',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
    });
});

// Old n8n node: POST /api/website/{html,html-js,content,screenshot}
router.post('/website/html', ApiKeyGuard, withLegacyHtmlData(ScrapeControllerV2.getHtml));
router.post('/website/html-js', ApiKeyGuard, withLegacyHtmlData(ScrapeControllerV2.getHtmlJs));
router.post('/website/content', ApiKeyGuard, ScrapeControllerV2.getContent);
router.post('/website/screenshot', ApiKeyGuard, ScrapeControllerV2.getScreenshot);

// Old n8n node: POST /api/google-serp/search
router.post('/google-serp/search', ApiKeyGuard, GoogleSerpController.search);

// Browser "profiles" were removed in HeadlessX v2.1 in favour of the shared
// browser profile. Answer with a clear error instead of a bare 404.
router.use('/profiles', ApiKeyGuard, (_req: Request, res: Response) => {
    res.status(501).json({
        success: false,
        error: {
            code: 'NOT_SUPPORTED',
            message: 'Browser profiles are not available in HeadlessX v2.1. Use the shared browser profile / Google cookie bootstrap instead.',
        },
    });
});

export default router;
