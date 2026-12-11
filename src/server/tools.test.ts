import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cosineSimilarity,
  inspectApprovedWorkspace,
  rankMemoriesByQuery,
  requiresHumanApprovalCheck,
  runStaticSecurityScan,
} from './tools.ts';
import type { MemoryRecord } from '../shared/types.ts';

test('runStaticSecurityScan detects hardcoded secrets, SQLi, XSS, and root containers', () => {
  const sample = [
    'const key = "AIzaSyD1234567890123456789012345";',
    'const q = `SELECT * FROM users WHERE id = ${userId}`;',
    'element.innerHTML = userInput;',
    'USER root',
  ].join('\n');

  const findings = runStaticSecurityScan(sample);
  const ids = new Set(findings.map((f) => f.ruleId));
  assert.ok(ids.has('SEC-001'), 'Should detect hardcoded API key');
  assert.ok(ids.has('SEC-002'), 'Should detect interpolated SQL query');
  assert.ok(ids.has('SEC-003'), 'Should detect innerHTML XSS sink');
  assert.ok(ids.has('SEC-006'), 'Should detect root container user');
});

test('requiresHumanApprovalCheck flags sensitive deployment and database actions', () => {
  assert.equal(requiresHumanApprovalCheck('Deploy to production immediately').required, true);
  assert.equal(requiresHumanApprovalCheck('git push origin main').required, true);
  assert.equal(requiresHumanApprovalCheck('Design a notification table migration').required, false);
});

test('inspectApprovedWorkspace blocks path traversal and sensitive files', () => {
  assert.throws(() => inspectApprovedWorkspace('../../etc/passwd'), /Access denied/);
  assert.throws(() => inspectApprovedWorkspace('.env'), /Access denied|ENOENT/);
  const rootListing = inspectApprovedWorkspace('');
  assert.ok(rootListing.files.length > 0, 'Should list approved workspace files');
  assert.equal(
    rootListing.files.some((f) => f.includes('firebase-applet-config.json')),
    false,
    'Should never expose config files'
  );
});

test('rankMemoriesByQuery ranks matching semantic vectors highest', () => {
  const memories: MemoryRecord[] = [
    {
      id: 'm1',
      scope: 'project',
      projectId: 'p1',
      agentId: '',
      category: 'schema',
      title: 'Notification History Table',
      content: 'Laravel notifications table with read_at index',
      validated: true,
      embedding: [0.9, 0.1, 0.0],
      createdAtMs: 1,
      updatedAtMs: 1,
    },
    {
      id: 'm2',
      scope: 'global',
      projectId: '',
      agentId: '',
      category: 'standards',
      title: 'Docker Style Guide',
      content: 'Always use multi-stage alpine builds',
      validated: true,
      embedding: [0.0, 0.1, 0.9],
      createdAtMs: 1,
      updatedAtMs: 1,
    },
  ];

  assert.ok(cosineSimilarity([1, 0], [1, 0]) > 0.99);
  const ranked = rankMemoriesByQuery(memories, 'Laravel notification schema', [0.92, 0.08, 0.0], 2);
  assert.equal(ranked[0].id, 'm1');
});
