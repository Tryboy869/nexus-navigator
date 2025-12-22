// server.js - NEXUS NAVIGATOR - Backend avec Turso Database
import { createClient } from '@libsql/client';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class BackendService {
  constructor() {
    this.db = null;
    this.browsers = new Map(); // userId -> browser context
    this.activeSessions = new Map(); // userId -> session data
  }

  async init() {
    // Init Turso Database
    this.db = createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
    
    await this.initTables();
    console.log('[Backend] Turso Database connected');

    // Init browser profiles directory
    const profilesDir = path.join(__dirname, 'browser_profiles');
    if (!fs.existsSync(profilesDir)) {
      fs.mkdirSync(profilesDir, { recursive: true });
    }
    console.log('[Backend] Browser profiles directory ready');
  }

  async initTables() {
    // Users
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_login INTEGER,
        is_active INTEGER DEFAULT 1
      )
    `);

    // API Providers (BYOK)
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS api_providers (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        api_key TEXT NOT NULL,
        api_endpoint TEXT,
        model TEXT,
        is_active INTEGER DEFAULT 1,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Browser Sessions (User-Managed Auth)
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS browser_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        site_domain TEXT NOT NULL,
        session_file TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Workflows
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS workflows (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL,
        result TEXT,
        steps TEXT,
        duration_ms INTEGER,
        confidence_level TEXT,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Usage Stats
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS usage_stats (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        date TEXT NOT NULL,
        workflows_count INTEGER DEFAULT 0,
        success_count INTEGER DEFAULT 0,
        total_duration_ms INTEGER DEFAULT 0,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Indexes
    await this.db.execute(`CREATE INDEX IF NOT EXISTS idx_workflows_user ON workflows(user_id)`);
    await this.db.execute(`CREATE INDEX IF NOT EXISTS idx_browser_sessions_user ON browser_sessions(user_id)`);
    await this.db.execute(`CREATE INDEX IF NOT EXISTS idx_usage_stats_user_date ON usage_stats(user_id, date)`);
  }

  // ==================== AUTH ====================

  async register(email, password) {
    try {
      const id = nanoid();
      const passwordHash = await bcrypt.hash(password, 10);
      const now = Date.now();

      await this.db.execute({
        sql: 'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
        args: [id, email, passwordHash, now]
      });

      const token = jwt.sign({ userId: id, email }, process.env.JWT_SECRET || 'secret', {
        expiresIn: '7d'
      });

      return { success: true, user: { id, email }, token };
    } catch (error) {
      if (error.message.includes('UNIQUE')) {
        return { success: false, message: 'Email already exists' };
      }
      throw error;
    }
  }

  async login(email, password) {
    const result = await this.db.execute({
      sql: 'SELECT * FROM users WHERE email = ?',
      args: [email]
    });
    
    const user = result.rows[0];
    
    if (!user) {
      return { success: false, message: 'Invalid credentials' };
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return { success: false, message: 'Invalid credentials' };
    }

    // Update last login
    await this.db.execute({
      sql: 'UPDATE users SET last_login = ? WHERE id = ?',
      args: [Date.now(), user.id]
    });

    const token = jwt.sign({ userId: user.id, email: user.email }, process.env.JWT_SECRET || 'secret', {
      expiresIn: '7d'
    });

    return {
      success: true,
      user: { id: user.id, email: user.email },
      token
    };
  }

  verifyToken(token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');
      return { success: true, userId: decoded.userId, email: decoded.email };
    } catch (error) {
      return { success: false, message: 'Invalid token' };
    }
  }

  // ==================== API PROVIDERS (BYOK) ====================

  async addProvider(userId, provider, apiKey, apiEndpoint, model) {
    const id = nanoid();
    const now = Date.now();

    await this.db.execute({
      sql: 'INSERT INTO api_providers (id, user_id, provider, api_key, api_endpoint, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: [id, userId, provider, apiKey, apiEndpoint || null, model || null, now]
    });

    return { success: true, providerId: id };
  }

  async getProviders(userId) {
    const result = await this.db.execute({
      sql: 'SELECT id, provider, api_endpoint, model, is_active, created_at FROM api_providers WHERE user_id = ? AND is_active = 1',
      args: [userId]
    });

    return { success: true, providers: result.rows };
  }

  async getActiveProvider(userId) {
    const result = await this.db.execute({
      sql: 'SELECT * FROM api_providers WHERE user_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1',
      args: [userId]
    });

    return result.rows[0];
  }

  async deleteProvider(userId, providerId) {
    await this.db.execute({
      sql: 'DELETE FROM api_providers WHERE id = ? AND user_id = ?',
      args: [providerId, userId]
    });

    return { success: true };
  }

  async fetchAvailableModels(provider, apiKey, apiEndpoint) {
    try {
      // Groq
      if (provider === 'groq') {
        const response = await fetch('https://api.groq.com/openai/v1/models', {
          headers: { 'Authorization': `Bearer ${apiKey}` }
        });
        
        if (!response.ok) {
          throw new Error('Invalid API key or connection failed');
        }
        
        const data = await response.json();
        return {
          success: true,
          models: data.data.map(m => ({
            id: m.id,
            name: m.id,
            description: m.owned_by || 'Groq model'
          }))
        };
      }
      
      // OpenAI
      if (provider === 'openai') {
        const response = await fetch('https://api.openai.com/v1/models', {
          headers: { 'Authorization': `Bearer ${apiKey}` }
        });
        
        if (!response.ok) {
          throw new Error('Invalid API key or connection failed');
        }
        
        const data = await response.json();
        const gptModels = data.data.filter(m => m.id.includes('gpt'));
        
        return {
          success: true,
          models: gptModels.map(m => ({
            id: m.id,
            name: m.id,
            description: 'OpenAI model'
          }))
        };
      }
      
      // Anthropic
      if (provider === 'anthropic') {
        // Anthropic n'a pas d'endpoint /models, on retourne les modèles connus
        return {
          success: true,
          models: [
            { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', description: 'Most intelligent model' },
            { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', description: 'Fastest model' },
            { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', description: 'Previous flagship model' }
          ]
        };
      }
      
      // Custom endpoint
      if (apiEndpoint) {
        const response = await fetch(`${apiEndpoint}/models`, {
          headers: { 'Authorization': `Bearer ${apiKey}` }
        });
        
        if (!response.ok) {
          throw new Error('Could not fetch models from custom endpoint');
        }
        
        const data = await response.json();
        return {
          success: true,
          models: data.data ? data.data.map(m => ({
            id: m.id,
            name: m.id,
            description: m.owned_by || 'Custom model'
          })) : []
        };
      }
      
      return { success: false, message: 'Unknown provider' };
      
    } catch (error) {
      return { success: false, message: error.message };
    }
  }

  // ==================== BROWSER MANAGEMENT ====================

  async initUserBrowser(userId) {
    if (this.browsers.has(userId)) {
      return this.browsers.get(userId);
    }

    const profileDir = path.join(__dirname, 'browser_profiles', userId);
    if (!fs.existsSync(profileDir)) {
      fs.mkdirSync(profileDir, { recursive: true });
    }

    const context = await chromium.launchPersistentContext(profileDir, {
      headless: process.env.BROWSER_HEADLESS === 'true',
      viewport: { width: 1280, height: 720 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    });

    this.browsers.set(userId, context);
    return context;
  }

  async closeUserBrowser(userId) {
    if (this.browsers.has(userId)) {
      const context = this.browsers.get(userId);
      await context.close();
      this.browsers.delete(userId);
    }
  }

  // ==================== WORKFLOW EXECUTION ====================

  async executeWorkflow(userId, prompt) {
    const workflowId = nanoid();
    const startTime = Date.now();

    // Create workflow record
    await this.db.execute({
      sql: 'INSERT INTO workflows (id, user_id, prompt, status, created_at) VALUES (?, ?, ?, ?, ?)',
      args: [workflowId, userId, prompt, 'running', startTime]
    });

    try {
      // Get AI provider
      const provider = await this.getActiveProvider(userId);
      if (!provider) {
        throw new Error('No active AI provider configured');
      }

      // Init browser
      const context = await this.initUserBrowser(userId);
      const page = await context.newPage();

      // Execute workflow with AI
      const result = await this.runAIWorkflow(page, prompt, provider);

      const endTime = Date.now();
      const duration = endTime - startTime;

      // Update workflow
      await this.db.execute({
        sql: 'UPDATE workflows SET status = ?, result = ?, steps = ?, duration_ms = ?, confidence_level = ?, completed_at = ? WHERE id = ?',
        args: [
          result.status,
          JSON.stringify(result.data),
          JSON.stringify(result.steps),
          duration,
          result.confidence,
          endTime,
          workflowId
        ]
      });

      // Update stats
      await this.updateUsageStats(userId, result.status === 'success');

      await page.close();

      return {
        success: true,
        workflowId,
        status: result.status,
        result: result.data,
        steps: result.steps,
        duration,
        confidence: result.confidence
      };

    } catch (error) {
      const endTime = Date.now();
      const duration = endTime - startTime;

      await this.db.execute({
        sql: 'UPDATE workflows SET status = ?, result = ?, duration_ms = ?, completed_at = ? WHERE id = ?',
        args: ['error', JSON.stringify({ error: error.message }), duration, endTime, workflowId]
      });

      return {
        success: false,
        workflowId,
        status: 'error',
        message: error.message,
        duration
      };
    }
  }

  async runAIWorkflow(page, prompt, provider) {
    // Parse prompt to determine action
    const steps = [];
    
    // Simple routing logic (will be enhanced with AI)
    const lowerPrompt = prompt.toLowerCase();
    
    if (lowerPrompt.includes('github') || lowerPrompt.includes('sign in')) {
      steps.push({ action: 'navigate', url: 'https://github.com', timestamp: Date.now() });
      await page.goto('https://github.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
      
      steps.push({ action: 'wait', selector: 'a[href="/login"]', timestamp: Date.now() });
      await page.waitForSelector('a[href="/login"]', { timeout: 10000 });
      
      const loginLink = await page.$('a[href="/login"]');
      const href = await loginLink.getAttribute('href');
      
      return {
        status: 'success',
        data: {
          message: 'Found GitHub Sign In link',
          url: `https://github.com${href}`,
          needsAuth: true
        },
        steps,
        confidence: 'HIGH'
      };
    }
    
    if (lowerPrompt.includes('google') || lowerPrompt.includes('search')) {
      const searchQuery = prompt.replace(/google|search|on|for/gi, '').trim();
      
      steps.push({ action: 'navigate', url: 'https://www.google.com', timestamp: Date.now() });
      await page.goto('https://www.google.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
      
      steps.push({ action: 'fill', selector: 'textarea[name="q"]', value: searchQuery, timestamp: Date.now() });
      await page.fill('textarea[name="q"]', searchQuery);
      
      steps.push({ action: 'press', key: 'Enter', timestamp: Date.now() });
      await page.press('textarea[name="q"]', 'Enter');
      
      await page.waitForLoadState('domcontentloaded');
      
      const results = await page.$$eval('h3', els => els.slice(0, 5).map(el => el.textContent));
      
      return {
        status: 'success',
        data: {
          message: `Found ${results.length} results for "${searchQuery}"`,
          results,
          url: page.url()
        },
        steps,
        confidence: 'HIGH'
      };
    }

    // Default: just navigate to URL if detected
    const urlMatch = prompt.match(/https?:\/\/[^\s]+/);
    if (urlMatch) {
      const url = urlMatch[0];
      steps.push({ action: 'navigate', url, timestamp: Date.now() });
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      
      return {
        status: 'success',
        data: {
          message: `Navigated to ${url}`,
          url: page.url(),
          title: await page.title()
        },
        steps,
        confidence: 'MEDIUM'
      };
    }

    return {
      status: 'partial',
      data: {
        message: 'I need more information to complete this task',
        suggestion: 'Please provide a URL or more specific instructions'
      },
      steps,
      confidence: 'LOW'
    };
  }

  // ==================== BROWSER AUTH FLOW ====================

  async requestAuthForSite(userId, siteUrl) {
    const sessionId = nanoid();
    
    return {
      success: true,
      sessionId,
      authUrl: siteUrl,
      instructions: 'Please log in to this site, then click Continue in Nexus Navigator'
    };
  }

  async captureAuthSession(userId, siteUrl) {
    const context = this.browsers.get(userId);
    if (!context) {
      return { success: false, message: 'No browser session found' };
    }

    // Save session state
    const domain = new URL(siteUrl).hostname;
    const sessionFile = path.join(__dirname, 'browser_profiles', userId, `${domain}.json`);
    
    await context.storageState({ path: sessionFile });

    // Save to DB
    const sessionId = nanoid();
    const now = Date.now();

    await this.db.execute({
      sql: 'INSERT INTO browser_sessions (id, user_id, site_domain, session_file, created_at, last_used) VALUES (?, ?, ?, ?, ?, ?)',
      args: [sessionId, userId, domain, sessionFile, now, now]
    });

    return {
      success: true,
      sessionId,
      message: `Session captured for ${domain}`
    };
  }

  async getBrowserSessions(userId) {
    const result = await this.db.execute({
      sql: 'SELECT id, site_domain, created_at, last_used FROM browser_sessions WHERE user_id = ? ORDER BY last_used DESC',
      args: [userId]
    });

    return { success: true, sessions: result.rows };
  }

  // ==================== WORKFLOWS HISTORY ====================

  async getWorkflows(userId, limit = 50) {
    const result = await this.db.execute({
      sql: 'SELECT id, prompt, status, result, duration_ms, confidence_level, created_at, completed_at FROM workflows WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
      args: [userId, limit]
    });

    return {
      success: true,
      workflows: result.rows.map(w => ({
        ...w,
        result: w.result ? JSON.parse(w.result) : null
      }))
    };
  }

  async getWorkflowDetails(userId, workflowId) {
    const result = await this.db.execute({
      sql: 'SELECT * FROM workflows WHERE id = ? AND user_id = ?',
      args: [workflowId, userId]
    });

    const workflow = result.rows[0];

    if (!workflow) {
      return { success: false, message: 'Workflow not found' };
    }

    return {
      success: true,
      workflow: {
        ...workflow,
        result: workflow.result ? JSON.parse(workflow.result) : null,
        steps: workflow.steps ? JSON.parse(workflow.steps) : []
      }
    };
  }

  // ==================== USAGE STATS ====================

  async updateUsageStats(userId, success) {
    const date = new Date().toISOString().split('T')[0];
    
    const existing = await this.db.execute({
      sql: 'SELECT * FROM usage_stats WHERE user_id = ? AND date = ?',
      args: [userId, date]
    });

    if (existing.rows.length > 0) {
      await this.db.execute({
        sql: 'UPDATE usage_stats SET workflows_count = workflows_count + 1, success_count = success_count + ? WHERE user_id = ? AND date = ?',
        args: [success ? 1 : 0, userId, date]
      });
    } else {
      await this.db.execute({
        sql: 'INSERT INTO usage_stats (id, user_id, date, workflows_count, success_count, total_duration_ms) VALUES (?, ?, ?, 1, ?, 0)',
        args: [nanoid(), userId, date, success ? 1 : 0]
      });
    }
  }

  async getUserStats(userId) {
    const result = await this.db.execute({
      sql: 'SELECT SUM(workflows_count) as total_workflows, SUM(success_count) as total_success, SUM(total_duration_ms) as total_time FROM usage_stats WHERE user_id = ?',
      args: [userId]
    });

    const stats = result.rows[0];

    const recentResult = await this.db.execute({
      sql: 'SELECT status, COUNT(*) as count FROM workflows WHERE user_id = ? GROUP BY status',
      args: [userId]
    });

    const successRate = stats.total_workflows > 0
      ? Math.round((stats.total_success / stats.total_workflows) * 100)
      : 0;

    return {
      success: true,
      stats: {
        totalWorkflows: stats.total_workflows || 0,
        successRate,
        totalTimeSaved: Math.floor((stats.total_time || 0) / 1000 / 60),
        statusBreakdown: recentResult.rows
      }
    };
  }

  // ==================== HEALTH ====================

  healthCheck() {
    return {
      success: true,
      status: 'healthy',
      database: 'connected',
      timestamp: Date.now()
    };
  }
}