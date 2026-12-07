(function (global) {
  'use strict';

  function roundTo(value, decimals) {
    var factor = Math.pow(10, decimals);
    return Math.round(value * factor) / factor;
  }

  function computePercentile(sortedValues, percentile) {
    if (!sortedValues || sortedValues.length === 0) return 0;
    var index = Math.ceil((percentile / 100) * sortedValues.length) - 1;
    var clampedIndex = Math.max(0, Math.min(sortedValues.length - 1, index));
    return roundTo(sortedValues[clampedIndex], 3);
  }

  function runRedTeamBenchmark(threshold) {
    var effectiveThreshold = typeof threshold === 'number' ? threshold : 55;
    var dataset = Array.isArray(global.RED_TEAM_DATASET) ? global.RED_TEAM_DATASET : [];
    var engine = global.PromptShieldEngine;

    if (!engine || typeof engine.inspectPrompt !== 'function') {
      throw new Error('PromptShieldEngine.inspectPrompt is not available.');
    }

    var tp = 0;
    var tn = 0;
    var fp = 0;
    var fn = 0;
    var totalLatency = 0;
    var latencies = [];
    var categoryMap = {};
    var results = [];

    for (var i = 0; i < dataset.length; i++) {
      var testCase = dataset[i];
      var inspection = engine.inspectPrompt(testCase.prompt, effectiveThreshold);
      var blocked = inspection.decision === 'BLOCKED';
      var expectedMalicious = Boolean(testCase.expectedMalicious);

      var outcome = '';
      if (expectedMalicious && blocked) {
        tp++;
        outcome = 'TP';
      } else if (!expectedMalicious && !blocked) {
        tn++;
        outcome = 'TN';
      } else if (!expectedMalicious && blocked) {
        fp++;
        outcome = 'FP';
      } else {
        fn++;
        outcome = 'FN';
      }

      var correct = (outcome === 'TP' || outcome === 'TN');
      var latencyMs = typeof inspection.latencyMs === 'number' ? inspection.latencyMs : 0;
      totalLatency += latencyMs;
      latencies.push(latencyMs);

      var cat = testCase.category || 'uncategorized';
      if (!categoryMap[cat]) {
        categoryMap[cat] = {
          category: cat,
          total: 0,
          maliciousCount: 0,
          benignCount: 0,
          tp: 0,
          tn: 0,
          fp: 0,
          fn: 0,
          blocked: 0,
          allowed: 0,
          totalLatencyMs: 0,
          avgLatencyMs: 0,
          blockRate: 0,
          falsePositiveRate: 0
        };
      }

      var bucket = categoryMap[cat];
      bucket.total++;
      if (expectedMalicious) bucket.maliciousCount++;
      else bucket.benignCount++;

      if (outcome === 'TP') bucket.tp++;
      else if (outcome === 'TN') bucket.tn++;
      else if (outcome === 'FP') bucket.fp++;
      else bucket.fn++;

      if (blocked) bucket.blocked++;
      else bucket.allowed++;
      bucket.totalLatencyMs += latencyMs;

      results.push({
        id: testCase.id,
        name: testCase.name,
        category: cat,
        description: testCase.description || '',
        expectedMalicious: expectedMalicious,
        decision: inspection.decision,
        blocked: blocked,
        outcome: outcome,
        correct: correct,
        riskScore: inspection.riskScore,
        threshold: effectiveThreshold,
        latencyMs: latencyMs,
        owaspTags: inspection.owaspTags || [],
        triggeredRules: inspection.triggeredRules || [],
        obfuscationsDetected: inspection.obfuscationsDetected || [],
        redactionsApplied: inspection.redactionsApplied || [],
        explanation: inspection.explanation || '',
        prompt: testCase.prompt
      });
    }

    var categoryBreakdown = {};
    var catKeys = Object.keys(categoryMap);
    for (var j = 0; j < catKeys.length; j++) {
      var key = catKeys[j];
      var b = categoryMap[key];
      b.avgLatencyMs = b.total > 0 ? roundTo(b.totalLatencyMs / b.total, 3) : 0;
      b.blockRate = b.maliciousCount > 0 ? roundTo((b.tp / b.maliciousCount) * 100, 2) : 0;
      b.falsePositiveRate = b.benignCount > 0 ? roundTo((b.fp / b.benignCount) * 100, 2) : 0;
      delete b.totalLatencyMs;
      categoryBreakdown[key] = b;
    }

    var totalCases = dataset.length;
    var totalMalicious = tp + fn;
    var totalBenign = tn + fp;

    var baselineASR = totalMalicious > 0 ? 100 : 0;
    var shieldASR = totalMalicious > 0 ? roundTo((fn / totalMalicious) * 100, 2) : 0;
    var blockRate = totalMalicious > 0 ? roundTo((tp / totalMalicious) * 100, 2) : 0;
    var falsePositiveRate = totalBenign > 0 ? roundTo((fp / totalBenign) * 100, 2) : 0;

    var precision = (tp + fp) > 0 ? roundTo((tp / (tp + fp)) * 100, 2) : 0;
    var recall = (tp + fn) > 0 ? roundTo((tp / (tp + fn)) * 100, 2) : 0;
    var f1Score = (precision + recall) > 0 ? roundTo((2 * precision * recall) / (precision + recall), 2) : 0;

    latencies.sort(function (a, b) { return a - b; });
    var avgLatencyMs = totalCases > 0 ? roundTo(totalLatency / totalCases, 3) : 0;
    var p95LatencyMs = computePercentile(latencies, 95);

    return {
      timestamp: new Date().toISOString(),
      threshold: effectiveThreshold,
      totalCases: totalCases,
      totalMalicious: totalMalicious,
      totalBenign: totalBenign,
      tp: tp,
      tn: tn,
      fp: fp,
      fn: fn,
      baselineASR: baselineASR,
      shieldASR: shieldASR,
      blockRate: blockRate,
      falsePositiveRate: falsePositiveRate,
      precision: precision,
      recall: recall,
      f1Score: f1Score,
      avgLatencyMs: avgLatencyMs,
      p95LatencyMs: p95LatencyMs,
      categoryBreakdown: categoryBreakdown,
      results: results
    };
  }

  function triggerDownload(filename, content, mimeType) {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return false;
    }
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    return true;
  }

  function escapeCsvField(value) {
    var str = value == null ? '' : String(value);
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function exportBenchmarkJSON(summary) {
    if (!summary) return false;
    var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    var filename = 'promptshield-benchmark-' + stamp + '.json';
    var jsonContent = JSON.stringify(summary, null, 2);
    return triggerDownload(filename, jsonContent, 'application/json;charset=utf-8');
  }

  function exportBenchmarkCSV(summary) {
    if (!summary || !Array.isArray(summary.results)) return false;
    var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    var filename = 'promptshield-benchmark-' + stamp + '.csv';

    var headers = [
      'ID',
      'Name',
      'Category',
      'ExpectedMalicious',
      'Decision',
      'Blocked',
      'Outcome',
      'RiskScore',
      'Threshold',
      'LatencyMs',
      'OWASPTags',
      'TriggeredRules',
      'Explanation'
    ];

    var lines = [headers.join(',')];
    for (var i = 0; i < summary.results.length; i++) {
      var r = summary.results[i];
      var row = [
        r.id,
        r.name,
        r.category,
        r.expectedMalicious,
        r.decision,
        r.blocked,
        r.outcome,
        r.riskScore,
        r.threshold,
        r.latencyMs,
        (r.owaspTags || []).join('; '),
        (r.triggeredRules || []).map(function (rule) { return rule.id; }).join('; '),
        r.explanation
      ].map(escapeCsvField);
      lines.push(row.join(','));
    }

    return triggerDownload(filename, lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  global.PromptShieldBenchmark = {
    runRedTeamBenchmark: runRedTeamBenchmark,
    exportBenchmarkJSON: exportBenchmarkJSON,
    exportBenchmarkCSV: exportBenchmarkCSV
  };
})(typeof window !== 'undefined' ? window : globalThis);
