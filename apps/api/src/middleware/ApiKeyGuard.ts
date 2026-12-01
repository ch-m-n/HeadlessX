import { Request, Response, NextFunction } from 'express';
import { apiKeyAuthService } from '../services/auth/ApiKeyAuthService';

// Add user property to Request
declare global {
    namespace Express {
        interface Request {
            apiKeyId?: string;
            isInternal?: boolean;
        }
    }
}

export const ApiKeyGuard = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const rawApiKey = req.headers['x-api-key'] ?? req.headers['x-token'];
        const authorization = req.headers['authorization'];
        let apiKey = Array.isArray(rawApiKey) ? rawApiKey[0] : rawApiKey;

        // Older clients (including n8n-nodes-headlessx v2.0.1) send a standard
        // bearer token instead of x-api-key.
        if (!apiKey && typeof authorization === 'string') {
            const match = authorization.match(/^Bearer\s+(.+)$/i);
            if (match) {
                apiKey = match[1].trim();
            }
        }

        if (!apiKey) {
            return res.status(401).json({ success: false, error: { code: 'MISSING_API_KEY', message: 'x-api-key header is missing' } });
        }

        const authenticatedKey = await apiKeyAuthService.authenticate(apiKey);
        if (!authenticatedKey) {
            return res.status(403).json({ success: false, error: { code: 'INVALID_API_KEY', message: 'Invalid or revoked API Key' } });
        }

        req.isInternal = authenticatedKey.isInternal;
        if (!authenticatedKey.isInternal) {
            req.apiKeyId = authenticatedKey.id;
        }

        next();

    } catch (error) {
        console.error('ApiKeyGuard Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Auth service failure' } });
    }
};
