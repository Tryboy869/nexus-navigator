// api.js - NEXUS NAVIGATOR - API Gateway avec Security & Logging + Interactive Browser
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import dotenv from 'dotenv';
import { BackendService } from './server.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

// Security & Logging System
class SecurityLogger {
  constructor() {
    this.logs = [];
    this.maxLogsInMemory = 1000;
    this.rateLimits = new Map();
    this.blockedIPs = new Set();

    if (!fs.existsSync('logs')) {
      fs.mkdirSync('logs');
    }
  }

  log(level, type, data) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      type,
      ...data
    };

    this.logs.push(entry);
    if (this.logs.length > this.maxLogsInMemory) {
      this.logs.shift();
    }

    const emoji = {
      INFO: '[INFO]',
      WARN: '[WARN]',
      ERROR: '[ERROR]',
      SECURITY: '[SECURITY]'
    }[level] || '[LOG]';

    console.log(`${emoji} [${type}] ${JSON.stringify(data)}`);

    this.writeToFile(level, entry);
  }

  writeToFile(level, entry) {
    const date = new Date().toISOString().split('T')[0];
    const logLine = `[${entry.timestamp}] [${entry.level}] [${entry.type}] ${JSON.stringify(entry)}\n`;

    fs.appendFileSync(`logs/api-${date}.log`, logLine);

    if (level === 'SECURITY') {
      fs.appendFileSync(`logs/security-${date}.log`, logLine);
    }

    if (level === 'ERROR') {
      fs.appendFileSync(`logs/errors-${date}.log`, logLine);
    }
  }

  info(type, data) { this.log('INFO', type, data); }
  warn(type, data) { this.log('WARN', type, data); }
  error(type, data) { this.log('ERROR', type, data); }
  security(type, data) { this.log('SECURITY', type, data); }

  checkRateLimit(identifier, limit = 100, windowMs = 15 * 60 * 1000) {
    const now = Date.now();

    if (!this.rateLimits.has(identifier)) {
      this.rateLimits.set(identifier, []);
    }

    const requests = this.rateLimits.get(identifier);
    const validRequests = requests.filter(time => now - time < windowMs);

    if (validRequests.length >= limit) {
      this.security('RATE_LIMIT_EXCEEDED', { identifier, requests: validRequests.length, limit });
      return false;
    }

    validRequests.push(now);
    this.rateLimits.set(identifier, validRequests);

    if (validRequests.length >= limit * 0.8) {
      this.warn('RATE_LIMIT_WARNING', { identifier, requests: validRequests.length, limit });
    }

    return true;
  }

  detectSQLInjection(input) {
    const sqlPatterns = [
      /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|UNION)\b)/i,
      /(--|\#|\/\*|\*\/)/,
      /(\bOR\b.*=.*\bOR\b)/i
    ];

    return sqlPatterns.some(pattern => pattern.test(input));
  }

  detectXSS(input) {
    const xssPatterns = [
      /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
      /javascript:/gi,
      /on\w+\s*=\s*["'][^"']*["']/gi,
      /<iframe/gi
    ];

    return xssPatterns.some(pattern => pattern.test(input));
  }

  validateRequest(req) {
    const ip = req.ip || req.connection.remoteAddress;

    if (this.blockedIPs.has(ip)) {
      this.security('BLOCKED_IP_ATTEMPT', { ip, endpoint: req.path });
      return { valid: false, reason: 'IP blocked' };
    }

    if (!this.checkRateLimit(ip, 100, 15 * 60 * 1000)) {
      return { valid: false, reason: 'Rate limit exceeded' };
    }

    if (req.body && JSON.stringify(req.body).length > 10 * 1024 * 1024) {
      this.warn('LARGE_PAYLOAD', { ip, size: JSON.stringify(req.body).length });
      return { valid: false, reason: 'Payload too large' };
    }

    const checkObject = (obj) => {
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value === 'string') {
          if (this.detectSQLInjection(value)) {
            this.security('SQL_INJECTION_ATTEMPT', { ip, field: key });
            return false;
          }
          if (this.detectXSS(value)) {
            this.security('XSS_ATTEMPT', { ip, field: key });
            return false;
          }
        } else if (typeof value === 'object' && value !== null) {
          if (!checkObject(value)) return false;
        }
      }
      return true;
    };

    if (req.body && !checkObject(req.body)) {
      return { valid: false, reason: 'Malicious content detected' };
    }

    return { valid: true };
  }

  blockIP(ip, reason) {
    this.blockedIPs.add(ip);
    this.security('IP_BLOCKED', { ip, reason });
  }

  getStats() {
    const last24h = Date.now() - 24 * 60 * 60 * 1000;
    const recentLogs = this.logs.filter(l => new Date(l.timestamp) > last24h);

    return {
      total: recentLogs.length,
      byLevel: {
        INFO: recentLogs.filter(l => l.level === 'INFO').length,
        WARN: recentLogs.filter(l => l.level === 'WARN').length,
        ERROR: recentLogs.filter(l => l.level === 'ERROR').length,
        SECURITY: recentLogs.filter(l => l.level === 'SECURITY').length
      },
      blockedIPs: Array.from(this.blockedIPs),
      topIPs: [...this.rateLimits.entries()]
        .map(([ip, requests]) => ({ ip, requests: requests.length }))
        .sort((a, b) => b.requests - a.requests)
        .slice(0, 10)
    };
  }

  getRecentLogs(limit = 100) {
    return this.logs.slice(-limit).reverse();
  }
}

const securityLogger = new SecurityLogger();

// Security Middleware
app.use((req, res, next) => {
  const startTime = Date.now();
  const ip = req.ip || req.connection.remoteAddress;
  const userId = req.headers['x-user-id'] || 'anonymous';

  const validation = securityLogger.validateRequest(req);

  if (!validation.valid) {
    securityLogger.security('REQUEST_BLOCKED', {
      ip, userId, method: req.method, endpoint: req.path, reason: validation.reason
    });
    return res.status(403).json({ success: false, message: 'Request blocked for security reasons' });
  }

  securityLogger.info('API_REQUEST', {
    ip, userId, method: req.method, endpoint: req.path
  });

  const originalSend = res.send;
  res.send = function(data) {
    const duration = Date.now() - startTime;
    securityLogger.info('API_RESPONSE', {
      ip, userId, method: req.method, endpoint: req.path, statusCode: res.statusCode, duration
    });
    originalSend.call(this, data);
  };

  next();
});

// Auth Middleware
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ success: false, message: 'No token provided' });
  }

  const verification = backend.verifyToken(token);
  if (!verification.success) {
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }

  req.userId = verification.userId;
  req.userEmail = verification.email;
  next();
}

// Backend Service
let backend;

async function initBackend() {
  securityLogger.info('SYSTEM', { message: 'Initializing backend service...' });
  try {
    backend = new BackendService();
    await backend.init();
    securityLogger.info('SYSTEM', { message: 'Backend service ready' });
  } catch (error) {
    securityLogger.error('SYSTEM', { message: 'Backend init failed', error: error.message });
    throw error;
  }
}

// Serve Frontend
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/dashboard.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

app.get('/chat.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'chat.html'));
});

app.get('/config.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'config.html'));
});

app.get('/historique.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'historique.html'));
});

app.get('/sessions.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'sessions.html'));
});

app.get('/admin.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// ==================== AUTH ROUTES ====================

app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    const result = await backend.register(email, password);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/auth/register', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const result = await backend.login(email, password);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/auth/login', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== API PROVIDERS ====================

app.post('/api/providers', authMiddleware, async (req, res) => {
  try {
    const { provider, apiKey, apiEndpoint, model } = req.body;
    const result = await backend.addProvider(req.userId, provider, apiKey, apiEndpoint, model);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/providers', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/providers', authMiddleware, async (req, res) => {
  try {
    const result = await backend.getProviders(req.userId);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/providers', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/api/providers/:id', authMiddleware, async (req, res) => {
  try {
    const result = await backend.deleteProvider(req.userId, req.params.id);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/providers/:id', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/providers/fetch-models', authMiddleware, async (req, res) => {
  try {
    const { provider, apiKey, apiEndpoint } = req.body;
    const result = await backend.fetchAvailableModels(provider, apiKey, apiEndpoint);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/providers/fetch-models', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== WORKFLOWS ====================

app.post('/api/workflows', authMiddleware, async (req, res) => {
  try {
    const { prompt } = req.body;
    const result = await backend.executeWorkflow(req.userId, prompt);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/workflows', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/workflows', authMiddleware, async (req, res) => {
  try {
    const result = await backend.getWorkflows(req.userId);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/workflows', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/workflows/:id', authMiddleware, async (req, res) => {
  try {
    const result = await backend.getWorkflowDetails(req.userId, req.params.id);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/workflows/:id', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== BROWSER AUTH (NOUVEAU) ====================

app.get('/api/browser/tabs', authMiddleware, async (req, res) => {
  try {
    const tabs = backend.getUserTabs(req.userId);
    res.json({ success: true, tabs });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/browser/tabs', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/browser/open-interactive', authMiddleware, async (req, res) => {
  try {
    const { url } = req.body;
    const result = await backend.openInteractiveBrowser(req.userId, url);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/browser/open-interactive', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/browser/capture-session', authMiddleware, async (req, res) => {
  try {
    const { siteUrl } = req.body;
    const result = await backend.captureAuthSession(req.userId, siteUrl);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/browser/capture-session', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/browser/sessions', authMiddleware, async (req, res) => {
  try {
    const result = await backend.getBrowserSessions(req.userId);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/browser/sessions', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== STATS ====================

app.get('/api/stats', authMiddleware, async (req, res) => {
  try {
    const result = await backend.getUserStats(req.userId);
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/stats', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== ADMIN ====================

app.get('/api/admin/logs', (req, res) => {
  const adminKey = req.headers['x-admin-key'];

  if (adminKey !== process.env.ADMIN_KEY) {
    securityLogger.security('UNAUTHORIZED_ADMIN_ACCESS', { ip: req.ip, endpoint: '/api/admin/logs' });
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }

  const logs = securityLogger.getRecentLogs(500);
  res.json({ success: true, logs });
});

app.get('/api/admin/stats', (req, res) => {
  const adminKey = req.headers['x-admin-key'];

  if (adminKey !== process.env.ADMIN_KEY) {
    securityLogger.security('UNAUTHORIZED_ADMIN_ACCESS', { ip: req.ip, endpoint: '/api/admin/stats' });
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }

  const stats = securityLogger.getStats();
  res.json({ success: true, stats });
});

// ==================== HEALTH ====================

app.get('/api/health', async (req, res) => {
  try {
    const result = backend.healthCheck();
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Error Handlers
app.use((err, req, res, next) => {
  securityLogger.error('UNHANDLED_ERROR', {
    error: err.message,
    stack: err.stack,
    endpoint: req.path
  });
  res.status(500).json({ success: false, message: 'Internal server error' });
});

app.use((req, res) => {
  securityLogger.warn('404_NOT_FOUND', {
    method: req.method,
    path: req.path,
    ip: req.ip
  });
  res.status(404).json({ success: false, message: 'Route not found' });
});

// Start Server with WebSocket
async function startServer() {
  await initBackend();

  const server = app.listen(PORT, '0.0.0.0', () => {
    securityLogger.info('SYSTEM', {
      message: 'Server started',
      port: PORT,
      environment: process.env.NODE_ENV || 'development'
    });

    console.log(`
===============================================================
   NEXUS NAVIGATOR v0.1.0-beta + NEXUS CONNECTOR
   HTTP:       http://0.0.0.0:${PORT}
   WebSocket:  ws://0.0.0.0:${PORT} (for extension)
   Frontend:   *.html (multi-pages)
   Security:   Active (Rate Limit, Validation)
   Logging:    logs/* (security, api, errors)
   Extension:  Ready for connection
===============================================================
    `);
  });

  // Initialize WebSocket for extension
  backend.initWebSocket(server);
}

// Graceful Shutdown
process.on('SIGTERM', () => {
  securityLogger.info('SYSTEM', { message: 'SIGTERM received, shutting down gracefully' });
  process.exit(0);
});

process.on('SIGINT', () => {
  securityLogger.info('SYSTEM', { message: 'SIGINT received, shutting down gracefully' });
  process.exit(0);
});

startServer();