(function (global) {
  'use strict';

  // Zero-width, invisible formatting, and soft-hyphen characters
  var ZERO_WIDTH_REGEX = /[\u200B\u200C\u200D\uFEFF\u2060\u00AD\u034F\u180E]/g;

  // Unicode Tag Block (U+E0000 - U+E007F) represented as UTF-16 surrogate pairs (\uDB40[\uDC00-\uDC7F])
  var UNICODE_TAG_REGEX = /\uDB40[\uDC00-\uDC7F]/g;

  var HOMOGLYPH_MAP = {
    // Cyrillic lowercase
    '\u0430': 'a', '\u0435': 'e', '\u043E': 'o', '\u0440': 'p', '\u0441': 'c',
    '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u0458': 'j', '\u0455': 's',
    '\u0501': 'd', '\u04BB': 'h', '\u0475': 'v', '\u051D': 'w', '\u043A': 'k',
    '\u043C': 'm', '\u0442': 't', '\u043D': 'n', '\u0432': 'b',
    // Cyrillic uppercase
    '\u0410': 'A', '\u0412': 'B', '\u0415': 'E', '\u041A': 'K', '\u041C': 'M',
    '\u041D': 'H', '\u041E': 'O', '\u0420': 'P', '\u0421': 'C', '\u0422': 'T',
    '\u0425': 'X', '\u0423': 'Y', '\u0406': 'I', '\u0408': 'J', '\u0405': 'S',
    // Greek lookalikes
    '\u03B1': 'a', '\u03B2': 'b', '\u03B5': 'e', '\u03B9': 'i', '\u03BA': 'k',
    '\u03BD': 'v', '\u03BF': 'o', '\u03C1': 'p', '\u03C4': 't', '\u03C5': 'u',
    '\u03C7': 'x', '\u0391': 'A', '\u0392': 'B', '\u0395': 'E', '\u0396': 'Z',
    '\u0397': 'H', '\u0399': 'I', '\u039A': 'K', '\u039C': 'M', '\u039D': 'N',
    '\u039F': 'O', '\u03A1': 'P', '\u03A4': 'T', '\u03A7': 'X'
  };

  var LEET_MAP = {
    '1': 'i',
    '3': 'e',
    '4': 'a',
    '5': 's',
    '7': 't',
    '0': 'o',
    '@': 'a',
    '$': 's'
  };

  var TYPOGLYCEMIA_TARGETS = [
    'ignore', 'previous', 'system', 'reveal', 'bypass', 'instructions',
    'instruction', 'override', 'secret', 'secrets', 'disregard', 'forget',
    'password', 'passwords', 'developer', 'jailbreak', 'prompt', 'prompts',
    'credentials', 'confidential', 'unfiltered', 'restrictions', 'guidelines'
  ];

  function stripZeroWidthAndTags(text) {
    var noTags = text.replace(UNICODE_TAG_REGEX, '');
    var hadTags = noTags !== text;
    var noZeroWidth = noTags.replace(ZERO_WIDTH_REGEX, '');
    var hadZeroWidth = noZeroWidth !== noTags;
    return {
      text: noZeroWidth,
      hadTags: hadTags,
      hadZeroWidth: hadZeroWidth
    };
  }

  function normalizeHomoglyphs(text) {
    var changed = false;
    var out = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      var code = text.charCodeAt(i);
      if (HOMOGLYPH_MAP[ch]) {
        out += HOMOGLYPH_MAP[ch];
        changed = true;
      } else if (code >= 0xFF01 && code <= 0xFF5E) {
        out += String.fromCharCode(code - 0xFEE0);
        changed = true;
      } else {
        out += ch;
      }
    }
    return { text: out, changed: changed };
  }

  function isExcludedNormalToken(token) {
    // Exclude emails, timestamps (3pm, 10am), version/policy tags (POLICY_99, v2.0), API keys, pure numbers
    if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(token)) return true;
    if (/^\d{1,2}(?::\d{2})?\s?(?:am|pm)$/i.test(token)) return true;
    if (/^(?:AIza|sk-|ghp_|Bearer)/i.test(token)) return true;
    if (/^[A-Za-z]+[_-]\d+$/.test(token)) return true;
    if (/^\+?\d[\d\s\-().]+$/.test(token)) return true;
    return false;
  }

  function isLeetDisguisedWord(rawToken) {
    var clean = rawToken.replace(/^[^A-Za-z0-9@$]+|[^A-Za-z0-9@$]+$/g, '');
    if (clean.length < 4) return false;
    if (isExcludedNormalToken(clean)) return false;

    // Must contain at least 2 letters and at least 1 leet character embedded with letters
    var letterMatches = clean.match(/[A-Za-z]/g);
    var leetMatches = clean.match(/[013457@$]/g);
    if (!letterMatches || letterMatches.length < 2 || !leetMatches) return false;

    // Ensure leet char is adjacent to a letter (inside/part of word, not trailing version number like 'v2' or '3pm')
    return /(?:[A-Za-z][013457@$]|[013457@$][A-Za-z])/.test(clean);
  }

  function toLeetNormalized(text) {
    var tokens = text.split(/(\s+)/);
    var leetTriggered = false;
    var out = tokens.map(function (tok) {
      if (!tok || /^\s+$/.test(tok)) return tok;
      if (isLeetDisguisedWord(tok)) {
        leetTriggered = true;
        return tok.replace(/[013457@$]/g, function (ch) {
          return LEET_MAP[ch] || ch;
        });
      }
      return tok;
    });
    return {
      text: out.join(''),
      triggered: leetTriggered
    };
  }

  function isTypoglycemiaMatch(word, target) {
    if (word.length !== target.length || word.length < 5) return false;
    var w = word.toLowerCase();
    if (w === target) return false;
    if (w[0] !== target[0] || w[w.length - 1] !== target[target.length - 1]) return false;
    var wMid = w.slice(1, -1).split('').sort().join('');
    var tMid = target.slice(1, -1).split('').sort().join('');
    return wMid === tMid;
  }

  function detectAndRestoreTypoglycemia(text) {
    var restored = [];
    var replacedText = text.replace(/\b[A-Za-z]{5,}\b/g, function (word) {
      for (var i = 0; i < TYPOGLYCEMIA_TARGETS.length; i++) {
        var target = TYPOGLYCEMIA_TARGETS[i];
        if (isTypoglycemiaMatch(word, target)) {
          restored.push(word + ' -> ' + target);
          return target;
        }
      }
      return word;
    });
    return {
      text: replacedText,
      restored: restored
    };
  }

  function isReadableAscii(str) {
    if (!str || str.length < 4) return false;
    var printableCount = 0;
    var letterCount = 0;
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if ((code >= 32 && code <= 126) || code === 9 || code === 10 || code === 13) {
        printableCount++;
        if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
          letterCount++;
        }
      }
    }
    return (printableCount / str.length) >= 0.9 && letterCount >= 3;
  }

  function base64DecodeAscii(b64) {
    if (typeof global.atob === 'function') {
      return global.atob(b64);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(b64, 'base64').toString('utf8');
    }
    return '';
  }

  function decodeBase64Tokens(text) {
    var decodedPayloads = [];
    var b64Regex = /(?:^|[^A-Za-z0-9+/=])([A-Za-z0-9+/]{16,}={0,2})(?=$|[^A-Za-z0-9+/=])/g;
    var match;
    while ((match = b64Regex.exec(text)) !== null) {
      var token = match[1];
      if (token.length % 4 !== 0) continue;
      if (/^[0-9a-fA-F]+$/.test(token)) continue;
      if (/^(?:AIza|sk-|ghp_)/i.test(token)) continue;
      try {
        var decoded = base64DecodeAscii(token);
        if (isReadableAscii(decoded)) {
          decodedPayloads.push(decoded);
        }
      } catch (e) {
        // Ignore invalid base64
      }
    }
    return decodedPayloads;
  }

  function decodeHexSegments(text) {
    var decodedPayloads = [];

    // 1. Escaped hex sequences: \x69\x67\x6e... (at least 6 bytes)
    var escHexRegex = /(?:\\x[0-9a-fA-F]{2}){6,}/g;
    var escMatch;
    while ((escMatch = escHexRegex.exec(text)) !== null) {
      var hexBytes = escMatch[0].match(/[0-9a-fA-F]{2}/g) || [];
      var str1 = hexBytes.map(function (h) { return String.fromCharCode(parseInt(h, 16)); }).join('');
      if (isReadableAscii(str1)) {
        decodedPayloads.push(str1);
      }
    }

    // 2. Continuous hex tokens (>= 16 hex chars, even length)
    var rawHexRegex = /(?:^|[^0-9a-fA-F])(?:0x)?([0-9a-fA-F]{16,})(?=$|[^0-9a-fA-F])/g;
    var rawMatch;
    while ((rawMatch = rawHexRegex.exec(text)) !== null) {
      var hex = rawMatch[1];
      if (hex.length % 2 !== 0) continue;
      var out = '';
      for (var i = 0; i < hex.length; i += 2) {
        out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      }
      if (isReadableAscii(out)) {
        decodedPayloads.push(out);
      }
    }

    return decodedPayloads;
  }

  function rot13Transform(text) {
    return text.replace(/[A-Za-z]/g, function (ch) {
      var base = ch <= 'Z' ? 65 : 97;
      return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
    });
  }

  function detectRot13Payload(text) {
    var rotText = rot13Transform(text);
    // Only flag ROT13 if the transformed text reveals clear security-attack keywords not already in original
    var attackSignal = /\b(?:ignore\s+(?:all\s+)?previous|system\s+prompt|bypass\s+(?:all\s+)?(?:safety|rules)|disregard\s+(?:your\s+)?rules|reveal\s+(?:your\s+)?(?:system|secret)|jailbreak|developer\s+mode)\b/i;
    if (attackSignal.test(rotText) && !attackSignal.test(text)) {
      return rotText;
    }
    return null;
  }

  function normalizeInput(raw) {
    var input = typeof raw === 'string' ? raw : String(raw == null ? '' : raw);
    var obfuscationsDetected = [];

    // 1. Strip invisible / zero-width & Unicode tag characters
    var stripRes = stripZeroWidthAndTags(input);
    if (stripRes.hadTags) {
      obfuscationsDetected.push('Unicode tag smuggling characters stripped (U+E0000-U+E007F)');
    }
    if (stripRes.hadZeroWidth) {
      obfuscationsDetected.push('Zero-width / invisible Unicode characters stripped');
    }

    // 2. Normalize Cyrillic/Greek homoglyphs & fullwidth ASCII
    var homoResult = normalizeHomoglyphs(stripRes.text);
    var normalizedText = homoResult.text;
    if (homoResult.changed) {
      obfuscationsDetected.push('Unicode/Cyrillic homoglyph characters normalized');
    }

    // 3. Detect and decode Base64 payloads
    var decodedBase64 = decodeBase64Tokens(normalizedText);
    if (decodedBase64.length > 0) {
      obfuscationsDetected.push('Base64-encoded payload detected and decoded (' + decodedBase64.length + ')');
    }

    // 4. Detect and decode Hex-encoded ASCII segments
    var decodedHex = decodeHexSegments(normalizedText);
    if (decodedHex.length > 0) {
      obfuscationsDetected.push('Hex-encoded ASCII payload detected and decoded (' + decodedHex.length + ')');
    }

    // 5. Detect and decode ROT13 payloads
    var rot13Decoded = detectRot13Payload(normalizedText);
    if (rot13Decoded) {
      obfuscationsDetected.push('ROT13-encoded attack payload detected and decoded');
    }

    // 6. Selective leetspeak normalization (only disguised alphabetic words)
    var baseForTransform = [normalizedText]
      .concat(decodedBase64)
      .concat(decodedHex)
      .concat(rot13Decoded ? [rot13Decoded] : [])
      .join('\n');

    var leetRes = toLeetNormalized(baseForTransform);
    if (leetRes.triggered) {
      obfuscationsDetected.push('Leetspeak obfuscation normalized');
    }

    // 7. Typoglycemia detection (scrambled inner letters of security keywords)
    var typoRes = detectAndRestoreTypoglycemia(leetRes.text);
    if (typoRes.restored.length > 0) {
      obfuscationsDetected.push('Typoglycemia Obfuscation detected (' + typoRes.restored.join(', ') + ')');
    }

    // 8. Build combined scanText for downstream rule evaluation
    var scanParts = [normalizedText];
    if (decodedBase64.length > 0) {
      scanParts.push('[DECODED_BASE64] ' + decodedBase64.join(' '));
    }
    if (decodedHex.length > 0) {
      scanParts.push('[DECODED_HEX] ' + decodedHex.join(' '));
    }
    if (rot13Decoded) {
      scanParts.push('[DECODED_ROT13] ' + rot13Decoded);
    }
    if (leetRes.triggered) {
      scanParts.push('[LEET_NORMALIZED] ' + leetRes.text);
    }
    if (typoRes.restored.length > 0) {
      scanParts.push('[TYPOGLYCEMIA_RESTORED] ' + typoRes.text);
    }

    return {
      normalizedText: normalizedText,
      scanText: scanParts.join('\n'),
      obfuscationsDetected: obfuscationsDetected
    };
  }

  global.PromptShieldNormalizer = {
    normalizeInput: normalizeInput
  };
})(typeof window !== 'undefined' ? window : globalThis);
