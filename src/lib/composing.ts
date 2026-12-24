// While a word is being put together (Japanese, or any Android keyboard) the text box must
// be left alone, or the word is written twice.
let composing = false;
let waiting: (() => void)[] = [];

document.addEventListener('compositionstart', () => (composing = true));
document.addEventListener('compositionend', () => {
  composing = false;
  // The text box still has to hear about the last letters itself.
  setTimeout(() => {
    if (composing) return;
    const ready = waiting;
    waiting = [];
    ready.forEach((go) => go());
  });
});

export const isComposing = () => composing;
export const whenWordIsDone = () =>
  composing ? new Promise<void>((go) => waiting.push(go)) : Promise.resolve();
