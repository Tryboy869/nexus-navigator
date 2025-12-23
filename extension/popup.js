// popup.js - Nexus Connector Popup Logic

const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const loginSection = document.getElementById('loginSection');
const connectedSection = document.getElementById('connectedSection');
const tokenInput = document.getElementById('tokenInput');
const connectBtn = document.getElementById('connectBtn');
const disconnectBtn = document.getElementById('disconnectBtn');
const openDashboardBtn = document.getElementById('openDashboardBtn');
const tabsNumber = document.getElementById('tabsNumber');
const errorMsg = document.getElementById('errorMsg');

// Check current status
chrome.storage.local.get(['nexusToken', 'userId'], (result) => {
  if (result.nexusToken) {
    showConnected();
  } else {
    showDisconnected();
  }
});

// Connect button
connectBtn.addEventListener('click', async () => {
  const token = tokenInput.value.trim();
  
  if (!token) {
    showError('Please enter a token');
    return;
  }

  connectBtn.disabled = true;
  connectBtn.textContent = 'Connecting...';

  try {
    // Verify token with server
    const response = await fetch('https://nexus-navigator.onrender.com/api/health');
    
    if (response.ok) {
      // Save token
      chrome.storage.local.set({ nexusToken: token }, () => {
        showConnected();
        connectBtn.disabled = false;
        connectBtn.textContent = 'Connect to Nexus Navigator';
      });
    } else {
      showError('Could not connect to Nexus Navigator');
      connectBtn.disabled = false;
      connectBtn.textContent = 'Connect to Nexus Navigator';
    }
  } catch (error) {
    showError('Connection error: ' + error.message);
    connectBtn.disabled = false;
    connectBtn.textContent = 'Connect to Nexus Navigator';
  }
});

// Disconnect button
disconnectBtn.addEventListener('click', () => {
  chrome.storage.local.remove(['nexusToken', 'userId'], () => {
    showDisconnected();
  });
});

// Open dashboard button
openDashboardBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://nexus-navigator.onrender.com/chat.html' });
});

// Update tabs count
setInterval(async () => {
  const tabs = await chrome.tabs.query({});
  tabsNumber.textContent = tabs.length;
}, 1000);

function showConnected() {
  statusDot.classList.add('connected');
  statusText.textContent = 'Connected';
  loginSection.classList.remove('active');
  connectedSection.classList.add('active');
  errorMsg.classList.remove('active');
}

function showDisconnected() {
  statusDot.classList.remove('connected');
  statusText.textContent = 'Disconnected';
  loginSection.classList.add('active');
  connectedSection.classList.remove('active');
}

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.classList.add('active');
  setTimeout(() => {
    errorMsg.classList.remove('active');
  }, 5000);
}