require('../../src/normalizer.js');
require('../../src/firewallEngine.js');

var CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8'
};

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: CORS_HEADERS,
      body: ''
    };
  }

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'Method Not Allowed. Use POST with a JSON body.' })
    };
  }

  var payload;
  try {
    payload = event.body ? JSON.parse(event.body) : {};
  } catch (err) {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'Invalid JSON request body.' })
    };
  }

  if (typeof payload.prompt !== 'string') {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'Missing required string field: "prompt".' })
    };
  }

  var threshold = typeof payload.threshold === 'number' ? payload.threshold : 55;
  var customBlockedTerms = Array.isArray(payload.customBlockedTerms) ? payload.customBlockedTerms : [];

  var result = globalThis.PromptShieldEngine.inspectPrompt(
    payload.prompt,
    threshold,
    customBlockedTerms
  );

  return {
    statusCode: 200,
    headers: CORS_HEADERS,
    body: JSON.stringify({
      decision: result.decision,
      riskScore: result.riskScore,
      threshold: result.threshold,
      owaspTags: result.owaspTags,
      redactionsApplied: result.redactionsApplied,
      sanitizedPrompt: result.sanitizedPrompt,
      obfuscationsDetected: result.obfuscationsDetected,
      triggeredRules: result.triggeredRules,
      latencyMs: result.latencyMs,
      explanation: result.explanation
    })
  };
};
