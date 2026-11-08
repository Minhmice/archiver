import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personInput } from './auth.js';

test('accepts password with eight characters', () => {
  assert.equal(personInput.parse({ name: 'Minh', email: 'minh@example.test', password: 'minh2908' }).password, 'minh2908');
});
