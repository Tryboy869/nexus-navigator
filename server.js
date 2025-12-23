// server.js - NEXUS NAVIGATOR - Backend avec Turso Database + Deception Engine + LLM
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
      const isHeadless = process.env.NODE_ENV === 'production' || !process.env.DISPLAY;
      
      this.browser = await chromium.launch({
        headless: isHeadless,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu'
        ]
      });
      
      console.log(`[Deception Engine] Browser launched in ${isHeadless ? 'HEADLESS' : 'HEADED'} mode`);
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

      if (resourceType === 'image') {
        route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
        });
        return;
      }

      if (resourceType === 'stylesheet') {
        route.fulfill({
          status: 200,
          contentType: 'text/css',
          body: '/* Intercepted */'
        });
        return;
      }

      if (resourceType === 'font') {
        route.abort('blockedbyclient');
        return;
      }

      if (url.includes('analytics') || url.includes('tracking') || url.includes('ads')) {
        route.abort('blockedbyclient');
        return;
      }

      route.continue();
    });
  }

  async setupRenderingDeception(page) {
    await page.addInitScript(() => {
      Object.defineProperty(document, 'hidden', {
        get: () => false
      });

      Object.defineProperty(document, 'visibilityState', {
        get: () => 'visible'
      });

      let rafId = 0;
      window.requestAnimationFrame = (callback) => {
        setTimeout(() => callback(performance.now()), 16);
        return ++rafId;
      };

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
// LLM INTEGRATION
// ============================================

async function callLLM(provider, prompt, lmdom) {
  const systemPrompt = `You are Nexus Navigator AI, a web automation assistant.

The user asked you to navigate a website. You have successfully captured the page structure using the Deception Engine.

Below is the LMDOM (LLM-optimized DOM) of the page you visited:

${lmdom}

Based on this page structure, answer the user's question intelligently and concisely.

Rules:
- Be conversational and friendly
- Extract specific information from the LMDOM
- If asked about links, list them with their URLs
- If asked about forms, describe the fields
- If asked about content, summarize what you see
- Always cite the specific elements you're referring to`;

  try {
    if (provider.provider === 'groq') {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${provider.api_key}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt }
          ],
          temperature: 0.7,
          max_tokens: 1000
        })
      });

      if (!response.ok) {
        throw new Error(`Groq API error: ${response.statusText}`);
      }

      const data = await response.json();
      return data.choices[0].message.content;
    }

    if (provider.provider === 'openai') {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${provider.api_key}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt }
          ],
          temperature: 0.7,
          max_tokens: 1000
        })
      });

      if (!response.ok) {
        throw new Error(`OpenAI API error: ${response.statusText}`);
      }

      const data = await response.json();
      return data.choices[0].message.content;
    }

    if (provider.provider === 'anthropic') {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': provider.api_key,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: provider.model,
          max_tokens: 1000,
          messages: [
            { role: 'user', content: `${systemPrompt}\n\nUser question: ${prompt}` }
          ]
        })
      });

      if (!response.ok) {
        throw new Error(`Anthropic API error: ${response.statusText}`);
      }

      const data = await response.json();
      return data.content[0].text;
    }

    throw new Error('Unsupported provider');
  } catch (error) {
    console.error('[LLM] Error:', error);
    throw error;
  }
}

// ============================================
// BACKEND SERVICE
// ============================================

export class BackendService {
  constructor() {
    this.db = null;
    this.deceptionEngine = new NexusDeceptionEngine();
    this.browsers = new Map();
    this.activeSessions = new Map();
    this.lastPageCapture = new Map(); // Store last LMDOM per user
  }

  async init() {
    this.db = createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
    
    await this.initTables();
    console.log('[Backend] Turso Database connected');
    console.log('[Backend] 🎭 Deception Engine initialized');
  }

  async initTables() {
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
      
      if (provider === 'anthropic') {
        return {
          success: true,
          models: [
            { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', description: 'Most intelligent model' },
            { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', description: 'Fastest model' },
            { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', description: 'Previous flagship model' }
          ]
        };
      }
      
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

    const isHeadless = process.env.NODE_ENV === 'production' || !process.env.DISPLAY;

    const context = await chromium.launchPersistentContext(profileDir, {
      headless: isHeadless,
      viewport: { width: 1280, height: 720 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu'
      ]
    });

    this.browsers.set(userId, context);
    console.log(`[Browser] User ${userId} persistent context launched in ${isHeadless ? 'HEADLESS' : 'HEADED'} mode`);
    
    return context;
  }

  async closeUserBrowser(userId) {
    if (this.browsers.has(userId)) {
      const context = this.browsers.get(userId);
      await context.close();
      this.browsers.delete(userId);
    }
  }

  // ==================== WORKFLOW EXECUTION WITH LLM ====================

  async executeWorkflow(userId, prompt) {
    const workflowId = nanoid();
    const startTime = Date.now();

    await this.db.execute({
      sql: 'INSERT INTO workflows (id, user_id, prompt, status, created_at) VALUES (?, ?, ?, ?, ?)',
      args: [workflowId, userId, prompt, 'running', startTime]
    });

    try {
      const provider = await this.getActiveProvider(userId);
      if (!provider) {
        throw new Error('No active AI provider configured. Go to Configuration and add one (Groq is free!)');
      }

      const result = await this.runAIWorkflow(userId, prompt, provider);

      const endTime = Date.now();
      const duration = endTime - startTime;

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

      await this.updateUsageStats(userId, result.status === 'success');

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

  async runAIWorkflow(userId, prompt, provider) {
    const steps = [];
    const lowerPrompt = prompt.toLowerCase();
    
    // Check if user is asking a question about the last page visited
    const questionKeywords = ['quel', 'what', 'qui', 'who', 'où', 'where', 'comment', 'how', 'pourquoi', 'why'];
    const isQuestion = questionKeywords.some(kw => lowerPrompt.includes(kw));
    
    if (isQuestion && this.lastPageCapture.has(userId)) {
      // User is asking about the last page - use LLM to answer
      const lastCapture = this.lastPageCapture.get(userId);
      
      steps.push({ 
        action: 'llm_answer', 
        question: prompt,
        timestamp: Date.now() 
      });
      
      try {
        const answer = await callLLM(provider, prompt, lastCapture.lmdom);
        
        return {
          status: 'success',
          data: {
            message: answer,
            pageTitle: lastCapture.pageTitle,
            url: lastCapture.url
          },
          steps,
          confidence: 'HIGH'
        };
      } catch (error) {
        return {
          status: 'error',
          data: {
            message: 'Failed to analyze page: ' + error.message
          },
          steps,
          confidence: 'LOW'
        };
      }
    }
    
    // Extract URL from prompt
    const urlMatch = prompt.match(/https?:\/\/[^\s]+/);
    let targetUrl = null;
    
    if (urlMatch) {
      targetUrl = urlMatch[0];
    } else if (lowerPrompt.includes('github')) {
      // Check if there's a specific GitHub path
      const githubPathMatch = prompt.match(/github\.com\/[\w\-]+/i);
      if (githubPathMatch) {
        targetUrl = 'https://' + githubPathMatch[0];
      } else {
        targetUrl = 'https://github.com';
      }
    } else if (lowerPrompt.includes('google')) {
      targetUrl = 'https://www.google.com';
    } else if (lowerPrompt.includes('stack overflow')) {
      targetUrl = 'https://stackoverflow.com';
    }
    
    if (!targetUrl) {
      return {
        status: 'partial',
        data: {
          message: 'Please provide a URL or website name. Examples: "Go to GitHub", "Visit https://example.com", or ask a question about the last page I visited.'
        },
        steps,
        confidence: 'LOW'
      };
    }

    try {
      steps.push({ action: 'deception_navigate', url: targetUrl, timestamp: Date.now() });
      
      const deceptionResult = await this.deceptionEngine.deceiveAndCapture(targetUrl);
      
      steps.push({ 
        action: 'extract_structure', 
        elements: deceptionResult.stats.totalElements, 
        timestamp: Date.now() 
      });
      
      // Store this capture for future questions
      this.lastPageCapture.set(userId, {
        lmdom: deceptionResult.lmdom,
        pageTitle: deceptionResult.structure.title,
        url: deceptionResult.url,
        structure: deceptionResult.structure,
        timestamp: Date.now()
      });
      
      // Use LLM to generate intelligent response
      steps.push({ action: 'llm_analysis', timestamp: Date.now() });
      
      const llmPrompt = `The user said: "${prompt}"\n\nProvide a helpful, conversational response based on what you found on the page.`;
      const llmResponse = await callLLM(provider, llmPrompt, deceptionResult.lmdom);
      
      return {
        status: 'success',
        data: {
          message: llmResponse,
          url: deceptionResult.url,
          pageTitle: deceptionResult.structure.title,
          stats: deceptionResult.stats,
          // Include key findings for frontend display
          navigation: deceptionResult.structure.navigation.slice(0, 10),
          forms: deceptionResult.structure.forms.length > 0 ? deceptionResult.structure.forms[0] : null
        },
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

    const domain = new URL(siteUrl).hostname;
    const sessionFile = path.join(__dirname, 'browser_profiles', userId, `${domain}.json`);
    
    await context.storageState({ path: sessionFile });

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