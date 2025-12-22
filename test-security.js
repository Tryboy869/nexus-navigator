// test-security.js - NEXUS NAVIGATOR - Tests de Sécurité

const BASE_URL = 'http://localhost:3000';

async function testRateLimit() {
  console.log('\n=== TEST RATE LIMITING ===\n');
  
  let blocked = false;
  
  for (let i = 1; i <= 120; i++) {
    try {
      const response = await fetch(`${BASE_URL}/api/health`);
      
      if (response.status === 403) {
        console.log(`[PASS] Rate limit activated at request ${i}`);
        blocked = true;
        break;
      }
      
      if (i % 20 === 0) {
        console.log(`[INFO] ${i} requests sent, status: ${response.status}`);
      }
    } catch (error) {
      console.log(`[ERROR] Request ${i} failed:`, error.message);
    }
  }
  
  if (!blocked) {
    console.log('[FAIL] Rate limit not triggered after 120 requests');
  }
}

async function testSQLInjection() {
  console.log('\n=== TEST SQL INJECTION DETECTION ===\n');
  
  const maliciousPayloads = [
    "'; DROP TABLE users; --",
    "1' OR '1'='1",
    "admin'--",
    "' UNION SELECT * FROM passwords--",
    "1; DELETE FROM users WHERE 1=1--"
  ];
  
  let allBlocked = true;
  
  for (const payload of maliciousPayloads) {
    try {
      const response = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          email: payload, 
          password: 'test123' 
        })
      });
      
      if (response.status === 403) {
        console.log(`[PASS] SQL injection blocked: ${payload.substring(0, 30)}...`);
      } else {
        console.log(`[FAIL] SQL injection NOT blocked: ${payload.substring(0, 30)}...`);
        allBlocked = false;
      }
    } catch (error) {
      console.log(`[ERROR] Test failed for payload: ${payload.substring(0, 30)}...`);
    }
  }
  
  if (allBlocked) {
    console.log('\n[PASS] All SQL injection attempts blocked');
  } else {
    console.log('\n[FAIL] Some SQL injections not blocked');
  }
}

async function testXSS() {
  console.log('\n=== TEST XSS DETECTION ===\n');
  
  const xssPayloads = [
    "<script>alert('XSS')</script>",
    "<img src=x onerror=alert('XSS')>",
    "javascript:alert('XSS')",
    "<iframe src='evil.com'></iframe>",
    "<body onload=alert('XSS')>"
  ];
  
  let allBlocked = true;
  
  for (const payload of xssPayloads) {
    try {
      const response = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          email: `test@example.com`, 
          password: payload 
        })
      });
      
      if (response.status === 403) {
        console.log(`[PASS] XSS blocked: ${payload.substring(0, 30)}...`);
      } else {
        console.log(`[FAIL] XSS NOT blocked: ${payload.substring(0, 30)}...`);
        allBlocked = false;
      }
    } catch (error) {
      console.log(`[ERROR] Test failed for payload: ${payload.substring(0, 30)}...`);
    }
  }
  
  if (allBlocked) {
    console.log('\n[PASS] All XSS attempts blocked');
  } else {
    console.log('\n[FAIL] Some XSS not blocked');
  }
}

async function testLargePayload() {
  console.log('\n=== TEST LARGE PAYLOAD PROTECTION ===\n');
  
  const largePayload = 'A'.repeat(11 * 1024 * 1024); // 11MB
  
  try {
    const response = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        email: 'test@example.com', 
        password: largePayload 
      })
    });
    
    if (response.status === 403) {
      console.log('[PASS] Large payload blocked (11MB)');
    } else {
      console.log('[FAIL] Large payload NOT blocked');
    }
  } catch (error) {
    console.log('[PASS] Large payload rejected by network layer');
  }
}

async function testHealthEndpoint() {
  console.log('\n=== TEST HEALTH ENDPOINT ===\n');
  
  try {
    const response = await fetch(`${BASE_URL}/api/health`);
    const data = await response.json();
    
    if (data.success && data.status === 'healthy') {
      console.log('[PASS] Health endpoint working');
      console.log('[INFO] Response:', JSON.stringify(data, null, 2));
    } else {
      console.log('[FAIL] Health endpoint not healthy');
    }
  } catch (error) {
    console.log('[FAIL] Health endpoint unreachable:', error.message);
  }
}

async function runAllTests() {
  console.log('\n╔═══════════════════════════════════════════════╗');
  console.log('║  NEXUS NAVIGATOR - SECURITY TESTS            ║');
  console.log('╚═══════════════════════════════════════════════╝');
  
  await testHealthEndpoint();
  await testRateLimit();
  await testSQLInjection();
  await testXSS();
  await testLargePayload();
  
  console.log('\n╔═══════════════════════════════════════════════╗');
  console.log('║  TESTS COMPLETED                              ║');
  console.log('╚═══════════════════════════════════════════════╝\n');
}

// Run tests
runAllTests().catch(console.error);