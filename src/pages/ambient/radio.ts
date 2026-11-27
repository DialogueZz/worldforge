import car from './车.mp3';
import midday from './午间.mp3';
import heart from './心游.mp3';
import snowfall from './雪.mp3';
import rain from './雨.mp3';

const tracks = {
  car: { preset: '车', source: car },
  midday: { preset: '午间', source: midday },
  heart: { preset: '心游', source: heart },
  snowfall: { preset: '雪', source: snowfall },
  rain: { preset: '雨', source: rain },
};
type Track = keyof typeof tracks;
const trackOrder = Object.keys(tracks) as Track[];

const preferenceKey = 'worldforge.ambient-radio';
const isTrack = (value: unknown): value is Track =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(tracks, value);

function readPreferences(): { selection: Track; volume: number } {
  try {
    const stored = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null');
    if (stored) {
      return {
        selection: isTrack(stored.selection) ? stored.selection : 'car',
        volume: Number.isFinite(stored.volume) ? Math.max(0, Math.min(100, stored.volume)) : 30,
      };
    }
  } catch {}
  return { selection: 'car', volume: 30 };
}

const preferences = readPreferences();
const listeners = new Set<() => void>();
let audio: HTMLAudioElement | undefined;
let loadedTrack: Track | undefined;
let playing = false;
let failed = false;
let playRequest = 0;

function notify() {
  for (const update of listeners) update();
}

function savePreferences() {
  try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)); } catch {}
}

function failPlayback(request: number) {
  if (request !== playRequest || !playing) return;
  audio?.pause();
  loadedTrack = undefined;
  playing = false;
  failed = true;
  notify();
}

function playAmbientRadio() {
  if (!audio) {
    audio = new Audio();
    audio.loop = true;
    audio.addEventListener('error', () => {
      if (audio?.error) failPlayback(playRequest);
    });
  }
  const request = ++playRequest;
  const track = preferences.selection;
  playing = true;
  failed = false;
  if (loadedTrack !== track) {
    audio.src = tracks[track].source;
    loadedTrack = track;
  }
  audio.volume = preferences.volume / 100;
  void audio.play().catch(() => failPlayback(request));
  notify();
}

export function pauseAmbientRadio() {
  ++playRequest;
  audio?.pause();
  playing = false;
  notify();
}

const radioIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 13-5"/><rect x="3" y="8" width="18" height="13" rx="3"/><circle cx="9" cy="14.5" r="2.5"/><path d="M14 13h4m-4 4h4"/></svg>';
const controlIcon = (path: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

export function mountAmbientRadio(host: HTMLElement) {
  host.innerHTML = `
    <button type="button" class="ambient-trigger" aria-label="背景音" aria-expanded="false" popovertarget="ambient-radio-panel"
      aria-controls="ambient-radio-panel">${radioIcon}</button>
    <div id="ambient-radio-panel" class="ambient-panel" popover="auto" role="group" aria-label="背景音">
      <div class="ambient-presets" role="group" aria-label="背景音曲目">
        ${trackOrder.map(id => `<button type="button" data-preset="${id}">${tracks[id].preset}</button>`).join('')}
      </div>
      <div class="ambient-dial" aria-hidden="true">
        <span class="ambient-dial-label">调谐</span><div class="ambient-scale"><span></span></div>
      </div>
      <div class="ambient-readout" role="status">
        <span class="ambient-channel" aria-hidden="true"></span>
        <div class="ambient-station"><strong></strong></div>
        <span class="ambient-details"></span>
      </div>
      <div class="ambient-controls">
        <button type="button" class="ambient-play ambient-control">${controlIcon('M12 3v8m-5-6a8 8 0 1 0 10 0')}</button>
        <label class="ambient-volume">
          ${controlIcon('M4 9v6h4l5 4V5L8 9Zm12 0a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10')}
          <input type="range" min="0" max="100" step="1" aria-label="背景音音量"><output></output>
        </label>
        <div class="ambient-tuning" role="group" aria-label="切换曲目">
          <button type="button" class="ambient-control" data-step="-1" aria-label="上一首" title="上一首">${controlIcon('m15 6-6 6 6 6')}</button>
          <button type="button" class="ambient-control" data-step="1" aria-label="下一首" title="下一首">${controlIcon('m9 6 6 6-6 6')}</button>
        </div>
      </div>
    </div>`;
  const trigger = host.querySelector<HTMLButtonElement>('.ambient-trigger')!;
  const panel = host.querySelector<HTMLElement>('.ambient-panel')!;
  const play = host.querySelector<HTMLButtonElement>('.ambient-play')!;
  const presets = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-preset]'));
  const dial = panel.querySelector<HTMLElement>('.ambient-dial')!;
  const channel = panel.querySelector<HTMLElement>('.ambient-channel')!;
  const station = panel.querySelector<HTMLElement>('.ambient-station strong')!;
  const volume = host.querySelector<HTMLInputElement>('input')!;
  const output = host.querySelector<HTMLOutputElement>('output')!;
  const details = host.querySelector<HTMLElement>('.ambient-details')!;

  function update() {
    const track = preferences.selection;
    const index = trackOrder.indexOf(track);
    trigger.toggleAttribute('data-playing', playing);
    trigger.title = playing ? '背景音 · 正在播放' : '背景音';
    panel.toggleAttribute('data-playing', playing);
    play.title = playing ? '暂停背景音' : '播放背景音';
    play.setAttribute('aria-label', play.title);
    for (const preset of presets) preset.setAttribute('aria-pressed', String(preset.dataset.preset === preferences.selection));
    dial.style.setProperty('--tuning-position', `${(index + .5) / trackOrder.length * 100}%`);
    const number = String(index + 1).padStart(2, '0');
    const status = failed ? '播放失败' : playing ? '播放中' : '已暂停';
    if (channel.textContent !== number) channel.textContent = number;
    if (station.textContent !== tracks[track].preset) station.textContent = tracks[track].preset;
    if (details.textContent !== status) details.textContent = status;
    details.title = failed ? '无法播放背景音，请按电源按钮重试。' : '';
    details.toggleAttribute('data-failed', failed);
    volume.value = String(preferences.volume);
    output.value = `${preferences.volume}%`;
  }

  function positionPanel() {
    if (!panel.matches(':popover-open')) return;
    const anchor = trigger.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(anchor.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8))}px`;
    panel.style.top = `${anchor.bottom + 6}px`;
    panel.style.maxHeight = `${Math.max(44, innerHeight - anchor.bottom - 14)}px`;
  }

  let focusPlayer = false;
  trigger.onclick = event => {
    if (panel.matches(':popover-open')) return;
    focusPlayer = event.detail === 0;
  };
  panel.ontoggle = () => {
    const open = panel.matches(':popover-open');
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) return;
    positionPanel();
    if (focusPlayer) play.focus();
  };
  host.onkeydown = event => {
    if (event.key !== 'Escape' || !panel.matches(':popover-open')) return;
    event.preventDefault();
    event.stopPropagation();
    panel.hidePopover();
    trigger.focus();
  };
  play.onclick = () => playing ? pauseAmbientRadio() : playAmbientRadio();
  function selectPreset(selection: Track) {
    if (selection === preferences.selection) return;
    preferences.selection = selection;
    failed = false;
    savePreferences();
    if (playing) playAmbientRadio();
    else notify();
  }
  presets.forEach((button, index) => {
    button.onclick = () => selectPreset(trackOrder[index]);
  });
  panel.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(button => {
    button.onclick = () => {
      const index = trackOrder.indexOf(preferences.selection);
      selectPreset(trackOrder[(index + Number(button.dataset.step) + trackOrder.length) % trackOrder.length]);
    };
  });
  volume.oninput = () => {
    preferences.volume = volume.valueAsNumber;
    if (audio) audio.volume = preferences.volume / 100;
    savePreferences();
    notify();
  };
  listeners.add(update);
  window.addEventListener('resize', positionPanel);
  update();
  return () => {
    listeners.delete(update);
    window.removeEventListener('resize', positionPanel);
    host.onkeydown = null;
    host.replaceChildren();
  };
}
