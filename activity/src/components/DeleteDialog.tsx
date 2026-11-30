import {useEffect, useRef} from 'react';
import type {Discoj, View} from '../discoj.ts';
import {displayTitle} from '../lib/title.ts';
import {Dialogue} from './Dialogue.tsx';
import {Choices} from './Choices.tsx';

// An NH conversation, not a confirm box: K.K.'s question at the bottom with answer
// choices beside it, and the screen behind left undimmed (DESIGN-v2.md 4.3).
export function DeleteDialog({view, app}: {view: View, app: Discoj}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const target = view.deleteTarget;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (target && !element.open) element.showModal();
    if (!target && element.open) element.close();
  }, [target]);

  const title = `'${displayTitle(target?.title)}'`;
  const playingNow = target && view.current?.url === target.url;
  const line = view.deleteError || `${title}, 상자에서 뺄까요?${playingNow ? ' 지금 나오는 곡은 끝까지 틀어줄게요.' : ''}`;
  return (
    <dialog ref={dialog} aria-labelledby="delete-line"
      onCancel={event => { event.preventDefault(); if (!view.deleting) app.cancelDelete(); }}
      onClose={() => { if (view.deleteTarget && !view.deleting) app.cancelDelete(); }}>
      {target && (
        <Dialogue speaker="K.K." id="delete-line" text={line} highlight={view.deleteError ? undefined : title} system={Boolean(view.deleteError)}>
          <Choices label="레코드 빼기" choices={[
            {label: view.deleting ? '빼는 중…' : '응, 빼줘', onSelect: app.confirmDelete, disabled: view.deleting},
            {label: '아니, 그냥 둘래', onSelect: app.cancelDelete, cancel: true, disabled: view.deleting},
          ]}/>
        </Dialogue>
      )}
    </dialog>
  );
}
