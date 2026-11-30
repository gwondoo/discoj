// NH's white glove cursor, pointing right. Decoration only: focus rings still mark focus.
export function Pointer({className = ''}: {className?: string}) {
  return (
    <svg className={'pointer ' + className} viewBox="0 0 40 26" aria-hidden="true">
      <path d="M3 9.5c0-2 1.6-3.4 3.6-3.2l6.3.6c1.4-2.4 3.6-4.2 6.3-4.4h15.3a3 3 0 0 1 0 6H25.6l.2 1.2h2.4a2.6 2.6 0 0 1 .6 5.1 2.5 2.5 0 0 1-.9 4.4 2.4 2.4 0 0 1-1.6 3.9h-9c-3.6 0-6.4-1.8-7.6-4.4L6.6 18A3.6 3.6 0 0 1 3 14.4z"/>
      <path d="M25.6 14.5h2.6M25 19h2.3" fill="none"/>
    </svg>
  );
}
