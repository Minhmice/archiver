import assert from 'node:assert/strict';
import test from 'node:test';
import { feedback, imageName, imageSource, parseOutcome, pickTarget, sendFailure, type ImageSource } from '../utils/image';

const BASE = 'https://www.pinterest.com/pin/1/';
const size = (width: number, height: number) => ({ width, height });

test('the hovered image is saved, not the first image in the document', () => {
  const first: ImageSource & { id: string; w: number } = { id: 'first', w: 400, src: 'https://i.example/first.jpg' };
  const hovered: ImageSource & { id: string; w: number } = { id: 'hovered', w: 400, currentSrc: 'https://i.example/hovered.jpg', src: 'https://i.example/small.jpg' };
  const document = [first, hovered];
  const stack = [hovered, first];
  const target = pickTarget(stack, node => size(node.w, node.w), BASE);
  assert.equal(target?.node.id, 'hovered');
  assert.equal(target?.source, 'https://i.example/hovered.jpg');
  assert.notEqual(target?.node, document[0]);
});

test('icons, avatars and unusable sources are never offered for saving', () => {
  const avatar: ImageSource & { w: number } = { w: 32, src: 'https://i.example/avatar.png' };
  const inline: ImageSource & { w: number } = { w: 300, src: 'data:image/png;base64,AAAA' };
  const real: ImageSource & { w: number } = { w: 300, src: '/real.jpg' };
  assert.equal(pickTarget([avatar, inline], node => size(node.w, node.w), BASE), null);
  assert.equal(pickTarget([avatar, inline, real], node => size(node.w, node.w), BASE)?.source, 'https://www.pinterest.com/real.jpg');
  assert.equal(pickTarget([], () => size(500, 500), BASE), null);
});

test('source resolution prefers the rendered url and resolves relative paths', () => {
  assert.equal(imageSource({ currentSrc: 'https://i.example/x.jpg', src: 'https://i.example/y.jpg' }, BASE), 'https://i.example/x.jpg');
  assert.equal(imageSource({ dataset: { src: '//cdn.example/lazy.jpg' } }, BASE), 'https://cdn.example/lazy.jpg');
  assert.equal(imageSource({ srcset: 'https://i.example/s.jpg 236w, https://i.example/l.jpg 736w' }, BASE), 'https://i.example/l.jpg');
  assert.equal(imageSource({ src: 'javascript:void(0)' }, BASE), null);
});

test('target names are short and readable', () => {
  assert.equal(imageName('https://i.example/a%20b.jpg?x=1'), 'a b.jpg');
  assert.equal(imageName('https://i.example/'), 'i.example');
  assert.ok(imageName(`https://i.example/${'a'.repeat(80)}.jpg`).length <= 36);
});

test('feedback is honest about sent, queued and failed saves', () => {
  const sent = feedback(parseOutcome({ ok: true, id: '1', status: 'sent', error: null, projectName: 'Summer' }), 'a.jpg');
  assert.deepEqual(sent, { label: 'Sent', text: 'Sent a.jpg to Summer.', failed: false });
  const queued = feedback(parseOutcome({ ok: true, id: '2', status: 'queued', error: 'Could not reach the server: offline', projectName: 'Summer' }), 'a.jpg');
  assert.equal(queued.label, 'Queued');
  assert.equal(queued.failed, true);
  assert.match(queued.text, /offline/);
  assert.match(queued.text, /retry/);
  const failed = feedback(parseOutcome({ ok: false, error: 'Save queue is full' }), 'a.jpg');
  assert.deepEqual(failed, { label: 'Try again', text: 'Not saved: Save queue is full', failed: true });
});

test('a missing or malformed background reply is a failure, never a success', () => {
  for (const reply of [undefined, null, {}, { ok: true }, { ok: true, id: 3, status: 'sent' }, { ok: true, id: 'x', status: 'saved' }]) {
    assert.equal(parseOutcome(reply).ok, false);
  }
});

test('extension lifecycle errors become actionable text', () => {
  assert.match(sendFailure(new Error('Extension context invalidated.')), /Reload this page/);
  assert.match(sendFailure(new Error('Could not establish connection. Receiving end does not exist.')), /Reload the extension/);
  assert.equal(sendFailure(new Error('boom')), 'boom');
});
