import {useEffect} from 'react';
import type {Discoj, View} from '../discoj.ts';
import {offline} from '../lib/playback-status.ts';

const requestInput = () => document.getElementById('request-link') as HTMLInputElement | null;

// Keys only count when the viewer isn't typing, answering a question, or on a control that
// already uses the key (Space presses a focused button).
function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest('input, textarea, select, button, a, [contenteditable], dialog'));
}

// NH's bottom-right control guide (R6): cream pills with a round key badge. Discord has no
// A/B buttons, so each pill names a real key and also works as a button. One primary action
// (song request) is teal. See DESIGN-v2.md 4.6.
export function ButtonHints({view, app}: {view: View, app: Discoj}) {
  const playing = view.current?.state === 'playing';
  // Same rule as the player's play button.
  const canPlay = !offline(view.status) && view.status !== 'buffering' && !view.busy;
  const togglePlay = () => app.control(playing ? 'pause' : 'play');
  const request = () => requestInput()?.focus();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      // Physical key codes, so the shortcuts still work with the Korean input method on (N types ㅜ).
      if (event.code === 'Space' && (playing ? view.canControl : canPlay)) { event.preventDefault(); togglePlay(); }
      else if (event.code === 'KeyN' && view.canControl) { event.preventDefault(); app.control('next'); }
      else if (event.code === 'Slash' && view.canEdit) { event.preventDefault(); request(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (view.deleteTarget) {
    return (
      <footer className="hints" aria-hidden="true">
        <span className="hint"><kbd>↵</kbd>결정</span>
        <span className="hint"><kbd>Esc</kbd>취소</span>
      </footer>
    );
  }
  return (
    <footer className="hints" aria-label="키보드 단축키">
      <button type="button" className="hint" disabled={playing ? !view.canControl : !canPlay} onClick={togglePlay}><kbd>Space</kbd>{playing ? '일시정지' : '재생'}</button>
      <button type="button" className="hint" disabled={!view.canControl} onClick={() => app.control('next')}><kbd>N</kbd>다음 곡</button>
      <button type="button" className="hint primary" disabled={!view.canEdit} onClick={request}><kbd>/</kbd>곡 신청</button>
    </footer>
  );
}
