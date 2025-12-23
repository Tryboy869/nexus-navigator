// content.js - Nexus Connector Content Script
// Injected in every page to enable AI control

console.log('[Nexus Connector] Content script loaded on', window.location.href);

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'extractContent') {
    const content = extractPageContent();
    sendResponse(content);
  }
  
  if (request.action === 'click') {
    const element = document.querySelector(request.selector);
    if (element) {
      element.click();
      sendResponse({ success: true });
    } else {
      sendResponse({ success: false, error: 'Element not found' });
    }
  }
  
  if (request.action === 'fillForm') {
    const element = document.querySelector(request.selector);
    if (element) {
      element.value = request.value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      sendResponse({ success: true });
    } else {
      sendResponse({ success: false, error: 'Element not found' });
    }
  }
  
  return true; // Keep channel open for async response
});

function extractPageContent() {
  function getText(el) {
    if (!el) return '';
    try {
      return el.innerText?.trim() || el.textContent?.trim() || '';
    } catch {
      return '';
    }
  }

  const navigation = [];
  document.querySelectorAll('nav, [role="navigation"], header').forEach(nav => {
    nav.querySelectorAll('a[href]').forEach((a, i) => {
      const text = getText(a);
      if (text && text.length < 100) {
        navigation.push({
          text,
          href: a.href
        });
      }
    });
  });

  const forms = [];
  document.querySelectorAll('form').forEach((form, i) => {
    if (i < 5) {
      const fields = [];
      form.querySelectorAll('input, select, textarea').forEach(field => {
        if (field.type !== 'hidden') {
          fields.push({
            type: field.type || field.tagName.toLowerCase(),
            name: field.name || '',
            label: field.placeholder || field.name || ''
          });
        }
      });

      if (fields.length > 0) {
        forms.push({
          action: form.action || window.location.href,
          method: form.method?.toUpperCase() || 'GET',
          fields
        });
      }
    }
  });

  return {
    title: document.title,
    url: window.location.href,
    navigation: navigation.slice(0, 25),
    forms: forms.slice(0, 5)
  };
}