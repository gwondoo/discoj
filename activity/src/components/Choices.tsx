import {useEffect, useRef, useState} from 'react';
import {Pointer} from './Pointer.tsx';

export interface Choice {
  label: string;
  onSelect: () => void;
  // Esc picks this one. NH puts the "never mind" answer last.
  cancel?: boolean;
  disabled?: boolean;
}

// NH answer choices: one pale-yellow blob, a pointing glove and a yellow band under the
// selected line. See DESIGN-v2.md 4.3 (reference R3).
export function Choices({choices, label, autoFocus = true}: {choices: Choice[], label: string, autoFocus?: boolean}) {
  const [selected, setSelected] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => { if (autoFocus) buttons.current[0]?.focus(); }, [autoFocus]);

  const move = (to: number) => {
    const next = (to + choices.length) % choices.length;
    setSelected(next);
    buttons.current[next]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); move(selected + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(selected - 1); }
    else if (event.key === 'Escape') {
      const cancel = choices.find(choice => choice.cancel && !choice.disabled);
      if (cancel) { event.preventDefault(); event.stopPropagation(); cancel.onSelect(); }
    }
  };

  return (
    <div className="choices" role="group" aria-label={label} onKeyDown={onKeyDown}>
      {choices.map((choice, index) => (
        <button key={index} ref={element => { buttons.current[index] = element; }} type="button" className="choice"
          aria-current={index === selected || undefined} disabled={choice.disabled}
          onMouseEnter={() => setSelected(index)} onFocus={() => setSelected(index)} onClick={choice.onSelect}>
          {index === selected && <Pointer/>}
          <span>{choice.label}</span>
        </button>
      ))}
    </div>
  );
}
