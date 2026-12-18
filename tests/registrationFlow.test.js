import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowCompletionScreen } from '../src/utils/registrationFlow.js';

test('сохранённое завершение не открывается при одном лишь вводе кода', () => {
  assert.equal(shouldShowCompletionScreen({ summary: null, completedSummary: { score: 10 }, startRequested: false }), false);
});

test('сохранённое завершение показывается после явного нажатия кнопки запуска', () => {
  assert.equal(shouldShowCompletionScreen({ summary: null, completedSummary: { score: 10 }, startRequested: true }), true);
});

test('новый результат текущей сессии отображается без дополнительного флага', () => {
  assert.equal(shouldShowCompletionScreen({ summary: { score: 10 }, completedSummary: null, startRequested: false }), true);
});
