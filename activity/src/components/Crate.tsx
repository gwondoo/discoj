import {useEffect, useRef, useState, type PointerEvent} from 'react';
import type {Discoj, View} from '../discoj.ts';
import {Icon} from './icons.tsx';
import {thumbnailUrl} from '../lib/thumbnail.ts';
import {displayTitle, splitPlaylist} from '../lib/title.ts';
import {Pointer} from './Pointer.tsx';
import {requesterOf} from '../lib/requester.ts';

type Drag = {source: number; pointer: number; x: number; y: number; startY: number; moved: boolean; frame: number};

// Each title gets a stable sleeve color so the crate reads like a shelf of records.
function sleeveHue(title: string) {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

// The video thumbnail is printed on the jacket. While it loads, or if it fails,
// the title-colored jacket underneath shows instead.
function Sleeve({title, url}: {title: string, url: string}) {
  const src = thumbnailUrl(url);
  const [cover, setCover] = useState<'loading' | 'loaded' | 'failed'>(src ? 'loading' : 'failed');
  return (
    <span className="sleeve" data-cover={cover} style={{'--hue': sleeveHue(title)} as React.CSSProperties} aria-hidden="true">
      <i/>
      {src && cover !== 'failed' && <img className="cover" src={src} alt="" loading="lazy" decoding="async" draggable={false}
        // A missing video still answers with YouTube's 120px grey placeholder; treat that as a failure.
        onLoad={event => setCover(event.currentTarget.naturalWidth > 120 ? 'loaded' : 'failed')}
        onError={() => setCover('failed')}/>}
    </span>
  );
}

export function Crate({view, app}: {view: View, app: Discoj}) {
  const [link, setLink] = useState('');
  const [drop, setDrop] = useState<{source: number; target: number | null} | null>(null);
  const drag = useRef<Drag | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // The pinned mobile button stands in for the form only while the form is off screen, and
  // steps aside while the transport row is on screen so it never covers play.
  const [anchorInView, setAnchorInView] = useState(true);
  useEffect(() => {
    const targets = [form.current, document.querySelector('.player .transport')].filter(Boolean) as Element[];
    if (!targets.length || !('IntersectionObserver' in window)) return;
    const seen = new Map<Element, boolean>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) seen.set(entry.target, entry.isIntersecting);
      setAnchorInView([...seen.values()].some(Boolean));
    });
    targets.forEach(target => observer.observe(target));
    return () => observer.disconnect();
  }, []);
  const openRequest = () => {
    form.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
    form.current?.querySelector('input')?.focus({preventScroll: true});
  };
  const items = view.snapshot?.items ?? [];
  const current = view.current;
  const canMove = view.canEdit && !view.adding && !view.deleting && !view.moving && items.length > 1;

  const rowAt = (x: number, y: number) => {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('li[data-track]');
    return row && row.parentElement === list.current ? Number(row.dataset.track) : null;
  };

  const cancelDrag = () => {
    if (drag.current) cancelAnimationFrame(drag.current.frame);
    drag.current = null;
    setDrop(null);
  };
  useEffect(() => { if (!canMove) cancelDrag(); }, [canMove]);
  useEffect(() => () => { if (drag.current) cancelAnimationFrame(drag.current.frame); }, []);

  const startDrag = (event: PointerEvent<HTMLButtonElement>, source: number) => {
    if (!canMove || event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const gesture: Drag = {
      source, pointer: event.pointerId, x: event.clientX, y: event.clientY, startY: event.clientY, moved: false, frame: 0,
    };
    drag.current = gesture;
    const update = () => {
      const tracks = list.current;
      if (drag.current !== gesture || !tracks) return;
      if (gesture.moved || Math.abs(gesture.y - gesture.startY) >= 5) {
        gesture.moved = true;
        const rect = tracks.getBoundingClientRect();
        const scrolls = getComputedStyle(tracks).overflowY === 'auto';
        const top = scrolls ? Math.max(0, rect.top) : 0;
        const bottom = scrolls ? Math.min(window.innerHeight, rect.bottom) : window.innerHeight;
        if (gesture.x >= rect.left && gesture.x <= rect.right && gesture.y >= top && gesture.y <= bottom) {
          const delta = gesture.y < top + 36 ? -8 : gesture.y > bottom - 36 ? 8 : 0;
          if (delta && scrolls) tracks.scrollTop += delta;
          else if (delta) window.scrollBy(0, delta);
        }
        const target = rowAt(gesture.x, gesture.y);
        setDrop(previous => previous?.target === target ? previous : {source, target});
      }
      gesture.frame = requestAnimationFrame(update);
    };
    gesture.frame = requestAnimationFrame(update);
  };

  const updateDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const gesture = drag.current;
    if (gesture?.pointer !== event.pointerId) return;
    gesture.x = event.clientX;
    gesture.y = event.clientY;
  };

  const finishDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const gesture = drag.current;
    if (gesture?.pointer !== event.pointerId) return;
    const moved = gesture.moved || Math.abs(event.clientY - gesture.startY) >= 5;
    const target = moved ? rowAt(event.clientX, event.clientY) : null;
    cancelDrag();
    if (canMove && target !== null && target !== gesture.source) void app.move(gesture.source, target);
  };
  const sourceIndex = drop ? items.findIndex(item => item.number === drop.source) : -1;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await app.add(link.trim())) setLink('');
  };

  return (
    <section className="card crate" aria-labelledby="crate-heading">
      <div className="card-head">
        <h2 id="crate-heading"><Icon name="queue"/>레코드 상자</h2>
        <button className="text-button" disabled={!view.authenticated || view.busy} onClick={app.manualRefresh}><Icon name="refresh"/>새로고침</button>
      </div>
      <form className="request" ref={form} onSubmit={submit}>
        <Icon name="link"/>
        <input id="request-link" type="url" value={link} onChange={event => setLink(event.target.value)}
          aria-label="신청할 유튜브 영상 링크" placeholder="유튜브 링크로 곡 신청"
          maxLength={2048} autoComplete="off" required disabled={!view.canEdit || view.adding || view.moving}/>
        <button disabled={!view.canEdit || view.adding || view.moving}><Icon name="plus"/>{view.adding ? '신청 중…' : '신청'}</button>
      </form>
      {items.length > 0 ? (
        <ol className="tracks" ref={list} aria-busy={view.moving}>
          {items.map((track, index) => {
            const title = displayTitle(track.title);
            const {playlist, text} = splitPlaylist(title);
            const active = current?.url === track.url;
            const by = requesterOf(track, view.crowd);
            return (
              <li key={track.number} className={active ? 'active' : undefined} data-state={active ? current?.state : undefined}
                data-track={track.number} data-dragging={drop?.source === track.number || undefined}
                data-drop={drop?.target === track.number && drop.source !== track.number
                  ? (sourceIndex < index ? 'after' : 'before') : undefined}>
                <Sleeve key={track.url} title={title} url={track.url}/>
                <button className="track-play" disabled={!view.canControl} onClick={() => app.control('select', track.number)} aria-label={title + ' 재생'}><span className="track-text">{playlist && <span className="plist" aria-hidden="true">플리</span>}{text}</span>{by && <span className="by"><img src={by.avatar} alt="" loading="lazy" draggable={false}/>{by.name}</span>}</button>
                {/* The label and the (still or spinning) record mark the current song; K.K. says its state. */}
                {active && <Pointer/>}
                {items.length > 1 && <button type="button" className="track-grip" aria-disabled={!canMove}
                  aria-label={title + ' 순서 이동 (위·아래 방향키)'} title="끌어서 순서 이동"
                  onPointerDown={event => startDrag(event, track.number)} onPointerMove={updateDrag} onPointerUp={finishDrag}
                  onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
                  onKeyDown={event => {
                    if (event.key === 'Escape') cancelDrag();
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    const target = items[index + (event.key === 'ArrowUp' ? -1 : 1)];
                    if (canMove && !drag.current && target && !event.repeat) void app.move(track.number, target.number);
                  }}><Icon name="grip"/></button>}
                <button className="track-delete" disabled={!view.canEdit || view.deleting || view.moving} onClick={() => app.askDelete(track)} aria-label={title + ' 삭제'} title="삭제"><Icon name="trash"/></button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="empty">상자가 비어 있어요. 첫 신청곡을 넣어주세요!</p>
      )}
      <button type="button" className="request-fab" hidden={anchorInView || !view.canEdit} onClick={openRequest}><Icon name="plus"/>곡 신청</button>
      {view.snapshot && <div className="crate-foot"><button className="text-button playlist-link" onClick={() => app.openYouTube(view.snapshot?.playlistUrl)}>유튜브 재생목록 열기 <Icon name="external"/></button></div>}
    </section>
  );
}
