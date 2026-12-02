import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRichText } from '../src/modules/notifications/notification.service.js';

test('sanitizeRichText removes scripts and unsafe image attributes', () => {
  const result = sanitizeRichText('<p><strong>Safe</strong></p><script>alert(1)</script><img src=x onerror=alert(1)>');
  assert.equal(result, '<p><strong>Safe</strong></p>');
});

test('sanitizeRichText preserves safe links', () => {
  const result = sanitizeRichText('<a href="https://example.com">Example</a>');
  assert.equal(result, '<a href="https://example.com" target="_blank" rel="noopener noreferrer">Example</a>');
});
