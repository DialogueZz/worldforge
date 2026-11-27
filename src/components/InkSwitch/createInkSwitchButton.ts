import { inkButtonLabel, type InkMode } from './inkTransition';

export function createInkSwitchButton(target: InkMode, activate: (button: HTMLButtonElement) => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ink-switch-button';
  button.dataset.inkSwitch = '';
  button.dataset.inkTarget = target;
  button.textContent = inkButtonLabel(target);
  button.title = button.textContent;
  button.onclick = () => activate(button);
  return button;
}
