// background.js - Nexus Connector Service Worker

const SERVER_URL = 'wss://nexus-navigator.onrender.com';
let ws = null;
let reconnectTimeout = null;
let isAuthenticated = false;

// WebSocket Connection
function connectToServer() {
  chrome.storage.local.get(['nexusToken'], (result) => {
    if (!result.nexusToken) {
      console.log('[Nexus Connector] No token found, waiting for authentication');
      return;
    }

    try {
      ws = new WebSocket(SERVER_URL);

      ws.onopen = () => {
        console.log('[Nexus Connector] Connected to Nexus Navigator');
        
        // Authenticate
        ws.send(JSON.stringify({
          type: 'auth',
          token: result.nexusToken
        }));

        // Send tabs list every 5 seconds
        startTabsSync();
      };

      ws.onmessage = async (event) => {
        const data = JSON.parse(event.data);
        await handleServerMessage(data);
      };

      ws.onerror = (error) => {
        console.error('[Nexus Connector] WebSocket error:', error);
      };

      ws.onclose = () => {
        console.log('[Nexus Connector] Disconnected, reconnecting in 5s...');
        isAuthenticated = false;
        stopTabsSync();
        
        reconnectTimeout = setTimeout(() => {
          connectToServer();
        }, 5000);
      };
    } catch (error) {
      console.error('[Nexus Connector] Connection error:', error);
    }
  });
}

// Handle messages from server
async function handleServerMessage(data) {
  console.log('[Nexus Connector] Received:', data.type);

  switch (data.type) {
    case 'authSuccess':
      isAuthenticated = true;
      console.log('[Nexus Connector] Authenticated as:', data.userId);
      chrome.storage.local.set({ userId: data.userId });
      break;

    case 'authFailed':
      console.error('[Nexus Connector] Authentication failed');
      chrome.storage.local.remove(['nexusToken', 'userId']);
      break;

    case 'extractContent':
      // Extract content from specific tab
      await extractContentFromTab(data);
      break;

    case 'click':
      // Click element in tab
      await clickElementInTab(data);
      break;

    case 'fillForm':
      // Fill form in tab
      await fillFormInTab(data);
      break;

    case 'navigate':
      // Navigate to URL
      await navigateTab(data);
      break;
  }
}

// Sync tabs list
let tabsSyncInterval = null;

function startTabsSync() {
  if (tabsSyncInterval) return;
  
  sendTabsList(); // Send immediately
  
  tabsSyncInterval = setInterval(() => {
    sendTabsList();
  }, 5000); // Every 5 seconds
}

function stopTabsSync() {
  if (tabsSyncInterval) {
    clearInterval(tabsSyncInterval);
    tabsSyncInterval = null;
  }
}

async function sendTabsList() {
  if (!ws || ws.readyState !== WebSocket.OPEN || !isAuthenticated) return;

  const tabs = await chrome.tabs.query({});
  
  const simplifiedTabs = tabs.map(tab => ({
    id: tab.id,
    title: tab.title,
    url: tab.url,
    favIconUrl: tab.favIconUrl,
    active: tab.active
  }));

  ws.send(JSON.stringify({
    type: 'tabs',
    tabs: simplifiedTabs
  }));
}

// Extract content from tab
async function extractContentFromTab(data) {
  try {
    const tab = await chrome.tabs.get(data.tabId);
    
    // Inject content script if needed and extract
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: data.tabId },
      func: extractPageStructure
    });

    // Send result back to server
    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: result.result
    }));
  } catch (error) {
    console.error('[Nexus Connector] Extract error:', error);
    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: { error: error.message }
    }));
  }
}

// Function to inject in page for extraction
function extractPageStructure() {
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

  const structure = {
    title: document.title || 'Untitled',
    url: window.location.href,
    navigation: navigation.slice(0, 25),
    mainContent: mainContent.slice(0, 15),
    forms: forms.slice(0, 5)
  };

  // Build LMDOM
  let lmdom = `# ${structure.title}\n\n`;
  lmdom += `## META\n- URL: ${structure.url}\n\n`;
  
  if (structure.navigation.length > 0) {
    lmdom += `## NAVIGATION\n`;
    structure.navigation.forEach(link => {
      lmdom += `- [${link.text}](${link.href})\n`;
    });
    lmdom += `\n`;
  }
  
  if (structure.mainContent.length > 0) {
    lmdom += `## MAIN CONTENT\n\n`;
    structure.mainContent.forEach(section => {
      const prefix = '#'.repeat(Math.min(section.level + 1, 6));
      lmdom += `${prefix} ${section.title}\n`;
      if (section.content) {
        lmdom += `${section.content}\n`;
      }
      lmdom += `\n`;
    });
  }

  return {
    title: structure.title,
    url: structure.url,
    lmdom,
    structure
  };
}

// Click element in tab
async function clickElementInTab(data) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: data.tabId },
      func: (selector) => {
        const element = document.querySelector(selector);
        if (element) {
          element.click();
          return { success: true };
        }
        return { success: false, error: 'Element not found' };
      },
      args: [data.selector]
    });

    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: { success: true }
    }));
  } catch (error) {
    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: { error: error.message }
    }));
  }
}

// Fill form in tab
async function fillFormInTab(data) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: data.tabId },
      func: (selector, value) => {
        const element = document.querySelector(selector);
        if (element) {
          element.value = value;
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
          return { success: true };
        }
        return { success: false, error: 'Element not found' };
      },
      args: [data.selector, data.value]
    });

    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: { success: true }
    }));
  } catch (error) {
    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: { error: error.message }
    }));
  }
}

// Navigate tab
async function navigateTab(data) {
  try {
    await chrome.tabs.update(data.tabId, { url: data.url });
    
    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: { success: true }
    }));
  } catch (error) {
    ws.send(JSON.stringify({
      type: 'response',
      commandId: data.commandId,
      result: { error: error.message }
    }));
  }
}

// Listen for storage changes (token updates)
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.nexusToken) {
    if (changes.nexusToken.newValue) {
      // Token added, connect
      connectToServer();
    } else {
      // Token removed, disconnect
      if (ws) {
        ws.close();
        ws = null;
      }
    }
  }
});

// Initialize on install
chrome.runtime.onInstalled.addListener(() => {
  console.log('[Nexus Connector] Extension installed');
  connectToServer();
});

// Start connection on startup
connectToServer();