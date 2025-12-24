// server.js - NEXUS NAVIGATOR - Backend avec gestion credentials
import { createClient } from '@libsql/client';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { chromium } from 'playwright';
import { WebSocketServer } from 'ws';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Clé de chiffrement pour les mots de passe
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
const ENCRYPTION_ALGORITHM = 'aes-256-cbc';

// Fonctions de chiffrement/déchiffrement
function encrypt(text) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, Buffer.from(ENCRYPTION_KEY, 'hex').slice(0, 32), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

function decrypt(text) {
  const parts = text.split(':');
  const iv = Buffer.from(parts[0], 'hex');
  const encryptedText = parts[1];
  const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, Buffer.from(ENCRYPTION_KEY, 'hex').slice(0, 32), iv);
  let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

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
    const { timeout = 30000, credentials = null } = options;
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

      // Si credentials fournis, essayer de se connecter
      if (credentials) {
        console.log('[Deception] 🔑 Attempting auto-login...');
        const loginResult = await this.autoLogin(page, credentials);
        if (loginResult.success) {
          console.log('[Deception] ✅ Auto-login successful!');
          await page.waitForTimeout(3000);
        }
      }

      console.log('[Deception] ✅ Site thinks: "Fully rendered!"');

      const structure = await this.extractStructure(page);
      
      // Sauvegarder les cookies et storage
      const cookies = await context.cookies();
      const localStorage = await page.evaluate(() => JSON.stringify(window.localStorage));
      const sessionStorage = await page.evaluate(() => JSON.stringify(window.sessionStorage));
      
      await context.close();

      const lmdom = this.buildLMDOM(structure);

      return {
        success: true,
        url: structure.url,
        lmdom,
        structure,
        session: {
          cookies,
          localStorage,
          sessionStorage
        },
        stats: {
          navigationLinks: structure.navigation.length,
          contentSections: structure.mainContent.length,
          forms: structure.forms.length,
          totalElements: structure.interactive.length,
          tokens: Math.ceil(lmdom.length / 4),
          deceptionMode: 'full',
          authenticated: credentials ? true : false
        }
      };

    } catch (error) {
      await context.close();
      throw error;
    }
  }

  async autoLogin(page, credentials) {
    try {
      // Détecter les champs login
      const usernameField = await page.$('input[type="email"], input[type="text"][name*="user"], input[name*="email"], input[id*="user"], input[id*="email"]');
      const passwordField = await page.$('input[type="password"]');
      
      if (!usernameField || !passwordField) {
        return { success: false, reason: 'Login form not found' };
      }

      // Remplir les champs
      await usernameField.fill(credentials.username);
      await page.waitForTimeout(500);
      await passwordField.fill(credentials.password);
      await page.waitForTimeout(500);

      // Chercher et cliquer sur le bouton submit
      const submitBtn = await page.$('button[type="submit"], input[type="submit"], button:has-text("Log in"), button:has-text("Sign in"), button:has-text("Login")');
      
      if (submitBtn) {
        await submitBtn.click();
        await page.waitForTimeout(3000);
        
        // Vérifier si toujours sur la page de login
        const stillOnLogin = await page.$('input[type="password"]');
        if (stillOnLogin) {
          return { success: false, reason: 'Login failed - still on login page' };
        }
        
        return { success: true };
      }

      return { success: false, reason: 'Submit button not found' };
    } catch (error) {
      return { success: false, reason: error.message };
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
    this.lastPageCapture = new Map();
    this.extensionConnections = new Map();
    this.pendingCommands = new Map();
  }

  async init() {
    this.db = createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });

    await this.initTables();
    console.log('[Backend] Turso Database connected');
    console.log('[Backend] 🎭 Deception Engine initialized');
    console.log('[Backend] 🔐 Credentials encryption ready');
  }

  initWebSocket(server) {
    const wss = new WebSocketServer({ server });

    wss.on('connection', (ws) => {
      console.log('[WebSocket] New connection');

      ws.on('message', async (message) => {
        try {
          const data = JSON.parse(message.toString());
          await this.handleWebSocketMessage(ws, data);
        } catch (error) {
          console.error('[WebSocket] Error:', error);
          ws.send(JSON.stringify({ type: 'error', message: error.message }));
        }
      });

      ws.on('close', () => {
        for (const [userId, connection] of this.extensionConnections.entries()) {
          if (connection === ws) {
            this.extensionConnections.delete(userId);
            console.log(`[WebSocket] User ${userId} disconnected`);
            break;
          }
        }
      });
    });

    console.log('[WebSocket] Server initialized');
    return wss;
  }

  async handleWebSocketMessage(ws, data) {
    switch (data.type) {
      case 'auth':
        const verification = this.verifyToken(data.token);
        if (verification.success) {
          ws.userId = verification.userId;
          this.extensionConnections.set(verification.userId, ws);
          ws.send(JSON.stringify({ 
            type: 'authSuccess', 
            userId: verification.userId 
          }));
          console.log(`[WebSocket] User ${verification.userId} authenticated`);
        } else {
          ws.send(JSON.stringify({ type: 'authFailed' }));
        }
        break;

      case 'tabs':
        if (ws.userId) {
          this.activeSessions.set(ws.userId, {
            tabs: data.tabs,
            timestamp: Date.now()
          });
          console.log(`[WebSocket] User ${ws.userId} has ${data.tabs.length} tabs`);
        }
        break;

      case 'response':
        const command = this.pendingCommands.get(data.commandId);
        if (command) {
          clearTimeout(command.timeout);
          command.resolve(data.result);
          this.pendingCommands.delete(data.commandId);
        }
        break;

      case 'pageContent':
        if (ws.userId) {
          this.lastPageCapture.set(ws.userId, {
            lmdom: data.lmdom,
            pageTitle: data.title,
            url: data.url,
            structure: data.structure,
            timestamp: Date.now()
          });
        }
        break;
    }
  }

  async sendCommandToExtension(userId, command) {
    const ws = this.extensionConnections.get(userId);
    if (!ws || ws.readyState !== 1) {
      throw new Error('Extension not connected');
    }

    const commandId = nanoid();

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingCommands.delete(commandId);
        reject(new Error('Command timeout'));
      }, 30000);

      this.pendingCommands.set(commandId, { resolve, reject, timeout });

      ws.send(JSON.stringify({
        ...command,
        commandId
      }));
    });
  }

  getUserTabs(userId) {
    const session = this.activeSessions.get(userId);
    return session ? session.tabs : [];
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
      CREATE TABLE IF NOT EXISTS credentials (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        site_name TEXT NOT NULL,
        site_domain TEXT NOT NULL,
        username TEXT NOT NULL,
        password_encrypted TEXT NOT NULL,
        additional_fields TEXT,
        last_used INTEGER,
        created_at INTEGER NOT NULL,
        is_active INTEGER DEFAULT 1,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS browser_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        site_domain TEXT NOT NULL,
        session_data TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER,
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
    await this.db.execute(`CREATE INDEX IF NOT EXISTS idx_credentials_user_domain ON credentials(user_id, site_domain)`);
    await this.db.execute(`CREATE INDEX IF NOT EXISTS idx_usage_stats_user_date ON usage_stats(user_id, date)`);
  }

  // AUTH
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

  // CREDENTIALS MANAGEMENT
  async addCredential(userId, siteName, siteDomain, username, password, additionalFields = null) {
    const id = nanoid();
    const now = Date.now();
    const passwordEncrypted = encrypt(password);

    await this.db.execute({
      sql: 'INSERT INTO credentials (id, user_id, site_name, site_domain, username, password_encrypted, additional_fields, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      args: [id, userId, siteName, siteDomain, username, passwordEncrypted, additionalFields ? JSON.stringify(additionalFields) : null, now]
    });

    return { success: true, credentialId: id };
  }

  async getCredentials(userId) {
    const result = await this.db.execute({
      sql: 'SELECT id, site_name, site_domain, username, created_at, last_used FROM credentials WHERE user_id = ? AND is_active = 1 ORDER BY site_name',
      args: [userId]
    });

    return { success: true, credentials: result.rows };
  }

  async getCredentialForSite(userId, siteDomain) {
    const result = await this.db.execute({
      sql: 'SELECT * FROM credentials WHERE user_id = ? AND site_domain = ? AND is_active = 1 LIMIT 1',
      args: [userId, siteDomain]
    });

    if (result.rows.length === 0) {
      return null;
    }

    const cred = result.rows[0];
    const password = decrypt(cred.password_encrypted);

    return {
      id: cred.id,
      siteName: cred.site_name,
      siteDomain: cred.site_domain,
      username: cred.username,
      password: password,
      additionalFields: cred.additional_fields ? JSON.parse(cred.additional_fields) : null
    };
  }

  async deleteCredential(userId, credentialId) {
    await this.db.execute({
      sql: 'DELETE FROM credentials WHERE id = ? AND user_id = ?',
      args: [credentialId, userId]
    });

    return { success: true };
  }

  async updateCredentialLastUsed(credentialId) {
    await this.db.execute({
      sql: 'UPDATE credentials SET last_used = ? WHERE id = ?',
      args: [Date.now(), credentialId]
    });
  }

  // BROWSER SESSIONS
  // BROWSER SESSIONS
  async importCookies(userId, siteDomain, cookieString) {
    try {
      // Parse cookie string into array
      const cookieArray = cookieString.split('; ').map(c => {
        const [name, ...valueParts] = c.split('=');
        return {
          name: name.trim(),
          value: valueParts.join('='),
          domain: siteDomain.startsWith('.') ? siteDomain : `.${siteDomain}`
        };
      });

      // Save as browser session
      const sessionData = {
        cookies: cookieArray,
        localStorage: {},
        sessionStorage: {}
      };

      await this.saveBrowserSession(userId, siteDomain, sessionData);

      console.log(`[Cookies] Imported ${cookieArray.length} cookies for ${siteDomain}`);

      return {
        success: true,
        domain: siteDomain,
        cookieCount: cookieArray.length,
        message: 'Cookies imported successfully'
      };
    } catch (error) {
      console.error('[Cookies] Import error:', error);
      throw error;
    }
  }

  async saveBrowserSession(userId, siteDomain, sessionData) {
    const id = nanoid();
    const now = Date.now();
    const expiresAt = now + (30 * 24 * 60 * 60 * 1000); // 30 jours

    await this.db.execute({
      sql: 'INSERT INTO browser_sessions (id, user_id, site_domain, session_data, created_at, expires_at, last_used) VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: [id, userId, siteDomain, JSON.stringify(sessionData), now, expiresAt, now]
    });

    return { success: true, sessionId: id };
  }

  async getBrowserSession(userId, siteDomain) {
    const result = await this.db.execute({
      sql: 'SELECT * FROM browser_sessions WHERE user_id = ? AND site_domain = ? AND expires_at > ? ORDER BY last_used DESC LIMIT 1',
      args: [userId, siteDomain, Date.now()]
    });

    if (result.rows.length === 0) {
      return null;
    }

    const session = result.rows[0];

    await this.db.execute({
      sql: 'UPDATE browser_sessions SET last_used = ? WHERE id = ?',
      args: [Date.now(), session.id]
    });

    return {
      id: session.id,
      sessionData: JSON.parse(session.session_data)
    };
  }

  async getBrowserSessions(userId) {
    const result = await this.db.execute({
      sql: 'SELECT id, site_domain, created_at, last_used FROM browser_sessions WHERE user_id = ? ORDER BY last_used DESC',
      args: [userId]
    });

    return { success: true, sessions: result.rows };
  }

  async deleteSession(userId, sessionId) {
    await this.db.execute({
      sql: 'DELETE FROM browser_sessions WHERE id = ? AND user_id = ?',
      args: [sessionId, userId]
    });

    return { success: true };
  }

  // API PROVIDERS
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

      return { success: false, message: 'Unknown provider' };

    } catch (error) {
      return { success: false, message: error.message };
    }
  }

  // WORKFLOW EXECUTION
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

      const hasExtension = this.extensionConnections.has(userId);

      let result;
      if (hasExtension) {
        result = await this.runAIWorkflowWithExtension(userId, prompt, provider);
      } else {
        result = await this.runAIWorkflow(userId, prompt, provider);
      }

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

  async runAIWorkflowWithExtension(userId, prompt, provider) {
    const steps = [];
    steps.push({ action: 'extension_mode', timestamp: Date.now() });

    const tabs = this.getUserTabs(userId);
    const lowerPrompt = prompt.toLowerCase();
    let targetTab = null;

    if (lowerPrompt.includes('github')) {
      targetTab = tabs.find(t => t.url.includes('github.com'));
    } else if (lowerPrompt.includes('gmail')) {
      targetTab = tabs.find(t => t.url.includes('mail.google.com'));
    }

    if (targetTab) {
      steps.push({ action: 'extract_from_tab', tab: targetTab.title, timestamp: Date.now() });

      const result = await this.sendCommandToExtension(userId, {
        type: 'extractContent',
        tabId: targetTab.id
      });

      this.lastPageCapture.set(userId, {
        lmdom: result.lmdom,
        pageTitle: result.title,
        url: result.url,
        structure: result.structure,
        timestamp: Date.now()
      });

      const llmResponse = await callLLM(provider, prompt, result.lmdom);

      return {
        status: 'success',
        data: {
          message: llmResponse,
          url: result.url,
          pageTitle: result.title,
          usedExtension: true,
          navigation: result.structure.navigation?.slice(0, 10) || [],
          forms: result.structure.forms?.length > 0 ? result.structure.forms[0] : null
        },
        steps,
        confidence: 'HIGH'
      };
    } else {
      return {
        status: 'partial',
        data: {
          message: `Please open a tab with the relevant website first. Available tabs: ${tabs.map(t => t.title).join(', ')}`,
          availableTabs: tabs,
          usedExtension: true
        },
        steps,
        confidence: 'LOW'
      };
    }
  }

  async runAIWorkflow(userId, prompt, provider) {
    const steps = [];
    const lowerPrompt = prompt.toLowerCase();

    const questionKeywords = ['quel', 'what', 'qui', 'who', 'où', 'where', 'comment', 'how', 'pourquoi', 'why'];
    const isQuestion = questionKeywords.some(kw => lowerPrompt.includes(kw));

    if (isQuestion && this.lastPageCapture.has(userId)) {
      const lastCapture = this.lastPageCapture.get(userId);
      steps.push({ action: 'llm_answer', question: prompt, timestamp: Date.now() });

      try {
        const answer = await callLLM(provider, prompt, lastCapture.lmdom);
        return {
          status: 'success',
          data: {
            message: answer,
            pageTitle: lastCapture.pageTitle,
            url: lastCapture.url,
            usedExtension: false
          },
          steps,
          confidence: 'HIGH'
        };
      } catch (error) {
        return {
          status: 'error',
          data: { message: 'Failed to analyze page: ' + error.message },
          steps,
          confidence: 'LOW'
        };
      }
    }

    // Détecter URL et domaine
    const urlMatch = prompt.match(/https?:\/\/[^\s]+/);
    let targetUrl = null;
    let siteDomain = null;

    if (urlMatch) {
      targetUrl = urlMatch[0];
      siteDomain = new URL(targetUrl).hostname;
    } else if (lowerPrompt.includes('github')) {
      targetUrl = 'https://github.com';
      siteDomain = 'github.com';
    } else if (lowerPrompt.includes('google')) {
      targetUrl = 'https://www.google.com';
      siteDomain = 'google.com';
    }

    if (!targetUrl) {
      return {
        status: 'partial',
        data: {
          message: 'Please provide a URL or website name. Examples: "Go to GitHub", "Connect to my GitHub account"',
          usedExtension: false
        },
        steps,
        confidence: 'LOW'
      };
    }

    try {
      steps.push({ action: 'deception_navigate', url: targetUrl, timestamp: Date.now() });

      // Vérifier si credentials disponibles
      const credentials = await this.getCredentialForSite(userId, siteDomain);
      
      let deceptionResult;
      if (credentials && (lowerPrompt.includes('connect') || lowerPrompt.includes('login') || lowerPrompt.includes('sign in'))) {
        steps.push({ action: 'auto_login_attempt', site: siteDomain, timestamp: Date.now() });
        deceptionResult = await this.deceptionEngine.deceiveAndCapture(targetUrl, { credentials });
        
        // Sauvegarder la session
        if (deceptionResult.session) {
          await this.saveBrowserSession(userId, siteDomain, deceptionResult.session);
          await this.updateCredentialLastUsed(credentials.id);
        }
      } else {
        deceptionResult = await this.deceptionEngine.deceiveAndCapture(targetUrl);
      }

      steps.push({ 
        action: 'extract_structure', 
        elements: deceptionResult.stats.totalElements, 
        timestamp: Date.now() 
      });

      this.lastPageCapture.set(userId, {
        lmdom: deceptionResult.lmdom,
        pageTitle: deceptionResult.structure.title,
        url: deceptionResult.url,
        structure: deceptionResult.structure,
        timestamp: Date.now()
      });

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
          usedExtension: false,
          authenticated: credentials ? true : false,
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
          error: error.message,
          usedExtension: false
        },
        steps,
        confidence: 'LOW'
      };
    }
  }

  // WORKFLOWS HISTORY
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

  // USAGE STATS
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

  healthCheck() {
    return {
      success: true,
      status: 'healthy',
      database: 'connected',
      timestamp: Date.now()
    };
  }
}