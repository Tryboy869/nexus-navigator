// server.js - NEXUS NAVIGATOR - Backend avec Turso Database + Deception Engine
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

// ============================================
// NEXUS DECEPTION ENGINE
// ============================================

class NexusDeceptionEngine {
  constructor() {
    this.textStream = [];
    this.browser = null;
  }

  async initBrowser() {
    if (!this.browser) {
      this.browser = await chromium.launch({
        headless: process.env.BROWSER_HEADLESS === 'true',
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      });
    }
    return this.browser;
  }

  async deceiveAndCapture(url, options = {}) {
    const { timeout = 30000 } = options;
    await this.initBrowser();
    
    const context = await this.browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    });

    const page = await context.newPage();
    this.textStream = [];

    try {
      // Setup deception layers
      await this.setupResourceInterception(page);
      await this.setupRenderingDeception(page);
      await this.setupTextCapture(page);

      console.log('[Deception] 🎭 Site thinks: "Loading normally..."');

      await page.goto(url, {
        waitUntil: 'networkidle',
        timeout
      });

      await page.waitForTimeout(2000);

      console.log('[Deception] ✅ Site thinks: "Fully rendered!"');
      console.log('[Deception] 📝 Reality: Captured in text mode');

      const structure = await this.extractStructure(page);
      await context.close();

      const lmdom = this.buildLMDOM(structure);

      return {
        success: true,
        url: structure.url,
        lmdom,
        structure,
        page,
        stats: {
          navigationLinks: structure.navigation.length,
          contentSections: structure.mainContent.length,
          forms: structure.forms.length,
          totalElements: structure.interactive.length,
          tokens: Math.ceil(lmdom.length / 4),
          deceptionMode: 'full'
        }
      };

    } catch (error) {
      await context.close();
      throw error;
    }
  }

  async setupResourceInterception(page) {
    await page.route('**/*', (route) => {
      const resourceType = route.request().resourceType();
      const url = route.request().url();

      // Block images (90% bandwidth saved)
      if (resourceType === 'image') {
        route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
        });
        return;
      }

      // Block CSS (faster rendering)
      if (resourceType === 'stylesheet') {
        route.fulfill({
          status: 200,
          contentType: 'text/css',
          body: '/* Intercepted */'
        });
        return;
      }

      // Block fonts
      if (resourceType === 'font') {
        route.abort('blockedbyclient');
        return;
      }

      // Block tracking
      if (url.includes('analytics') || url.includes('tracking') || url.includes('ads')) {
        route.abort('blockedbyclient');
        return;
      }

      route.continue();
    });
  }

  async setupRenderingDeception(page) {
    await page.addInitScript(() => {
      // Fake visibility
      Object.defineProperty(document, 'hidden', {
        get: () => false
      });

      Object.defineProperty(document, 'visibilityState', {
        get: () => 'visible'
      });

      // Fake requestAnimationFrame
      let rafId = 0;
      window.requestAnimationFrame = (callback) => {
        setTimeout(() => callback(performance.now()), 16);
        return ++rafId;
      };

      // Fake IntersectionObserver (triggers lazy loading)
      window.IntersectionObserver = class FakeIntersectionObserver {
        constructor(callback) {
          this.callback = callback;
        }
        observe(element) {
          setTimeout(() => {
            this.callback([{
              isIntersecting: true,
              intersectionRatio: 1,
              target: element
            }]);
          }, 0);
        }
        unobserve() {}
        disconnect() {}
      };

      // Fake ResizeObserver
      window.ResizeObserver = class FakeResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    });
  }

  async setupTextCapture(page) {
    page.on('console', msg => {
      if (msg.text().startsWith('[Text]')) {
        this.textStream.push(msg.text());
      }
    });

    await page.addInitScript(() => {
      const observer = new MutationObserver((mutations) => {
        mutations.forEach(mutation => {
          mutation.addedNodes.forEach(node => {
            if (node.nodeType === 1) {
              const text = node.textContent?.trim();
              if (text && text.length > 0) {
                console.log('[Text]', text.substring(0, 100));
              }
            }
          });
        });
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true
      });
    });
  }

  async extractStructure(page) {
    return await page.evaluate(() => {
      function getText(el) {
        if (!el) return '';
        try {
          return el.innerText?.trim() || el.textContent?.trim() || '';
        } catch {
          return '';
        }
      }

      function getId(el, prefix = 'elem') {
        if (el.id) return el.id;
        const tag = el.tagName.toLowerCase();
        const index = Array.from(document.querySelectorAll(tag)).indexOf(el);
        return `${prefix}-${tag}-${index}`;
      }

      const navigation = [];
      document.querySelectorAll('nav, [role="navigation"], header').forEach(nav => {
        nav.querySelectorAll('a[href]').forEach((a, i) => {
          const text = getText(a);
          if (text && text.length < 100) {
            navigation.push({
              text,
              href: a.href,
              id: getId(a, 'nav')
            });
          }
        });
      });

      const mainContent = [];
      const main = document.querySelector('main, [role="main"], article');
      if (main) {
        main.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h, i) => {
          if (i < 15) {
            const title = getText(h);
            const level = parseInt(h.tagName[1]);
            
            let content = '';
            let sibling = h.nextElementSibling;
            let count = 0;
            
            while (sibling && !sibling.matches('h1,h2,h3,h4,h5,h6') && count < 5) {
              const text = getText(sibling);
              if (text) content += text + '\n';
              sibling = sibling.nextElementSibling;
              count++;
            }

            if (title) {
              mainContent.push({
                level,
                title: title.substring(0, 200),
                content: content.trim().substring(0, 800),
                id: getId(h, 'section')
              });
            }
          }
        });
      }

      const forms = [];
      document.querySelectorAll('form').forEach((form, i) => {
        if (i < 5) {
          const fields = [];
          form.querySelectorAll('input, select, textarea').forEach(field => {
            if (field.type !== 'hidden') {
              const label = form.querySelector(`label[for="${field.id}"]`);
              fields.push({
                type: field.type || field.tagName.toLowerCase(),
                name: field.name || '',
                label: label ? getText(label) : (field.placeholder || field.name || ''),
                required: field.required,
                id: getId(field, 'field')
              });
            }
          });

          if (fields.length > 0) {
            const submitBtn = form.querySelector('[type="submit"], button');
            forms.push({
              id: getId(form, 'form'),
              action: form.action || window.location.href,
              method: form.method?.toUpperCase() || 'GET',
              fields,
              submitLabel: submitBtn ? getText(submitBtn) : 'Submit'
            });
          }
        }
      });

      const interactive = [];
      document.querySelectorAll('a[href]').forEach((a, i) => {
        if (i < 40) {
          const text = getText(a);
          const isNav = a.closest('nav, [role="navigation"], header');
          if (text && !isNav && text.length < 100) {
            interactive.push({
              type: 'link',
              text,
              href: a.href,
              id: getId(a, 'link')
            });
          }
        }
      });

      document.querySelectorAll('button, [role="button"]').forEach((btn, i) => {
        if (i < 25) {
          const text = getText(btn);
          if (text && !btn.closest('form')) {
            interactive.push({
              type: 'button',
              text: text.substring(0, 100),
              id: getId(btn, 'btn')
            });
          }
        }
      });

      return {
        title: document.title || 'Untitled',
        url: window.location.href,
        navigation: navigation.slice(0, 25),
        mainContent: mainContent.slice(0, 15),
        forms: forms.slice(0, 5),
        interactive: interactive.slice(0, 50),
        metadata: {
          hasAuth: !!document.querySelector('[type="password"]'),
          language: document.documentElement.lang || 'unknown',
          description: document.querySelector('meta[name="description"]')?.content || ''
        }
      };
    });
  }

  buildLMDOM(structure) {
    let output = `# ${structure.title}\n\n`;

    output += `## META\n`;
    output += `- URL: ${structure.url}\n`;
    output += `- Auth Required: ${structure.metadata.hasAuth ? 'yes' : 'no'}\n`;
    output += `- Language: ${structure.metadata.language}\n`;
    if (structure.metadata.description) {
      output += `- Description: ${structure.metadata.description}\n`;
    }
    output += `\n`;

    if (structure.navigation.length > 0) {
      output += `## NAVIGATION\n`;
      structure.navigation.forEach(link => {
        output += `- [${link.text}](${link.href}) \`id="${link.id}"\`\n`;
      });
      output += `\n`;
    }

    if (structure.mainContent.length > 0) {
      output += `## MAIN CONTENT\n\n`;
      structure.mainContent.forEach(section => {
        const prefix = '#'.repeat(Math.min(section.level + 1, 6));
        output += `${prefix} ${section.title}\n`;
        if (section.content) {
          output += `${section.content}\n`;
        }
        output += `\n`;
      });
    }

    if (structure.forms.length > 0) {
      output += `## FORMS\n\n`;
      structure.forms.forEach((form, idx) => {
        output += `### Form ${idx + 1}: \`id="${form.id}"\`\n`;
        output += `- Action: ${form.action}\n`;
        output += `- Method: ${form.method}\n`;
        output += `- Fields:\n`;
        form.fields.forEach(field => {
          const req = field.required ? ' (required)' : '';
          output += `  - ${field.label}: ${field.type}${req} \`id="${field.id}"\`\n`;
        });
        output += `- Submit: [${form.submitLabel}]\n\n`;
      });
    }

    if (structure.interactive.length > 0) {
      output += `## INTERACTIVE ELEMENTS\n`;
      const links = structure.interactive.filter(e => e.type === 'link');
      const buttons = structure.interactive.filter(e => e.type === 'button');
      
      if (links.length > 0) {
        output += `\n### Links\n`;
        links.forEach(link => {
          output += `- [${link.text}](${link.href}) \`id="${link.id}"\`\n`;
        });
      }
      
      if (buttons.length > 0) {
        output += `\n### Buttons\n`;
        buttons.forEach(btn => {
          output += `- [${btn.text}] \`id="${btn.id}"\`\n`;
        });
      }
      output += `\n`;
    }

    output += `---\n*Captured by Nexus Navigator with Deception Layer*\n`;

    return output;
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }
}

// ============================================
// BACKEND SERVICE
// ============================================

export class BackendService {
  constructor() {
    this.db = null;
    this.deceptionEngine = new NexusDeceptionEngine();
    this.browsers = new Map(); // userId -> browser context (for persistent sessions)
    this.activeSessions = new Map();
  }

  async init() {
    // Init Turso Database
    this.db = createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
    
    await this.initTables();
    console.log('[Backend] Turso Database connected');
    console.log('[Backend] 🎭 Deception Engine initialized');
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
    // Use Deception Engine for all navigation
    const steps = [];
    const lowerPrompt = prompt.toLowerCase();
    
    // Extract URL if present
    const urlMatch = prompt.match(/https?:\/\/[^\s]+/);
    let targetUrl = null;
    
    if (lowerPrompt.includes('github')) {
      targetUrl = 'https://github.com';
    } else if (lowerPrompt.includes('google')) {
      targetUrl = 'https://www.google.com';
    } else if (lowerPrompt.includes('stack overflow')) {
      targetUrl = 'https://stackoverflow.com';
    } else if (urlMatch) {
      targetUrl = urlMatch[0];
    }
    
    if (!targetUrl) {
      return {
        status: 'partial',
        data: {
          message: 'Please provide a URL or website name',
          suggestion: 'Try: "Go to GitHub" or "Search Python on Google"'
        },
        steps,
        confidence: 'LOW'
      };
    }

    try {
      steps.push({ action: 'deception_navigate', url: targetUrl, timestamp: Date.now() });
      
      // Use Deception Engine
      const deceptionResult = await this.deceptionEngine.deceiveAndCapture(targetUrl);
      
      steps.push({ action: 'extract_structure', elements: deceptionResult.stats.totalElements, timestamp: Date.now() });
      
      // Analyze what user wants
      let responseData = {
        message: `Navigated to ${targetUrl} using Deception Layer`,
        url: deceptionResult.url,
        pageTitle: deceptionResult.structure.title,
        lmdom: deceptionResult.lmdom,
        stats: deceptionResult.stats
      };
      
      // Search query handling
      if (lowerPrompt.includes('search') || lowerPrompt.includes('find')) {
        const searchQuery = prompt.replace(/google|search|on|for|find/gi, '').trim();
        responseData.message = `Loaded ${targetUrl} - Ready to search for "${searchQuery}"`;
        responseData.searchQuery = searchQuery;
      }
      
      // Login/Sign in detection
      if (lowerPrompt.includes('sign in') || lowerPrompt.includes('login')) {
        const loginForm = deceptionResult.structure.forms.find(f => 
          f.fields.some(field => field.type === 'password')
        );
        
        if (loginForm) {
          responseData.message = 'Found login form';
          responseData.loginForm = loginForm;
          responseData.needsAuth = true;
        }
      }
      
      // Navigation links
      if (lowerPrompt.includes('link') || lowerPrompt.includes('find')) {
        responseData.navigation = deceptionResult.structure.navigation;
        responseData.links = deceptionResult.structure.interactive.filter(e => e.type === 'link');
      }
      
      return {
        status: 'success',
        data: responseData,
        steps,
        confidence: 'HIGH'
      };
      
    } catch (error) {
      return {
        status: 'error',
        data: {
          message: 'Navigation failed: ' + error.message,
          error: error.message
        },
        steps,
        confidence: 'LOW'
      };
    }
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