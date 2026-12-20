/**
 * Title card (GDD 12): the title and one action. Resolves on the first click,
 * which is also the user gesture that unlocks pointer lock and (from M6) audio.
 */
export function showTitle(hasSave: boolean): Promise<void> {
  const overlay = document.createElement('div');
  overlay.className = 'sl-overlay';
  const title = document.createElement('h1');
  title.className = 'sl-title';
  title.textContent = 'Small Light';
  const button = document.createElement('button');
  button.className = 'sl-button';
  button.textContent = hasSave ? 'Continue' : 'Begin';
  overlay.append(title, button);
  document.body.appendChild(overlay);
  button.focus();

  return new Promise((resolve) => {
    button.addEventListener(
      'click',
      () => {
        overlay.classList.add('hidden');
        setTimeout(() => overlay.remove(), 1300);
        resolve();
      },
      { once: true },
    );
  });
}

/** Shown only if the browser cannot run the game at all. */
export function showFatal(message: string): void {
  const box = document.createElement('div');
  box.className = 'sl-fatal';
  box.textContent = message;
  document.body.replaceChildren(box);
}
