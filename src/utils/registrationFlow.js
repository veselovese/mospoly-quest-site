// Локальное завершение не должно менять стартовый экран во время ввода кода.
export function shouldShowCompletionScreen({ summary, completedSummary, startRequested }) {
  return Boolean(summary || (startRequested && completedSummary));
}
