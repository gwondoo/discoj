import {useEffect, useRef, useState} from 'react';
import type {Discoj, View} from '../discoj.ts';
import {Icon} from './icons.tsx';
import {thumbnailUrl} from '../lib/thumbnail.ts';
import {displayTitle, splitPlaylist} from '../lib/title.ts';
import {Pointer} from './Pointer.tsx';
import {requesterOf} from '../lib/requester.ts';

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
  const [reordering, setReordering] = useState(false);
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
  const canMove = view.canEdit && !view.adding && !view.deleting && items.length > 1;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await app.add(link.trim())) setLink('');
  };

  return (
    <section className="card crate" aria-labelledby="crate-heading">
      <div className="card-head">
        <h2 id="crate-heading"><Icon name="queue"/>레코드 상자</h2>
        <div className="crate-actions">
          <button className="text-button" aria-pressed={reordering} disabled={view.moving || (!reordering && !canMove)}
            onClick={() => setReordering(!reordering)}>{view.moving ? '이동 중…' : reordering ? '완료' : '순서 변경'}</button>
          <button className="text-button" disabled={!view.authenticated || view.busy} onClick={app.manualRefresh}><Icon name="refresh"/>새로고침</button>
        </div>
      </div>
      <form className="request" ref={form} onSubmit={submit}>
        <Icon name="link"/>
        <input id="request-link" type="url" value={link} onChange={event => setLink(event.target.value)}
          aria-label="신청할 유튜브 영상 링크" placeholder="유튜브 링크로 곡 신청"
          maxLength={2048} autoComplete="off" required disabled={!view.canEdit || view.adding || view.moving}/>
        <button disabled={!view.canEdit || view.adding || view.moving}><Icon name="plus"/>{view.adding ? '신청 중…' : '신청'}</button>
      </form>
      {items.length > 0 ? (
        <ol className="tracks" aria-busy={view.moving}>
          {items.map(track => {
            const title = displayTitle(track.title);
            const {playlist, text} = splitPlaylist(title);
            const active = current?.url === track.url;
            const by = requesterOf(track, view.crowd);
            return (
              <li key={track.number} className={active ? 'active' : undefined} data-state={active ? current?.state : undefined}>
                <Sleeve key={track.url} title={title} url={track.url}/>
                <button className="track-play" disabled={!view.canControl} onClick={() => app.control('select', track.number)} aria-label={title + ' 재생'}><span className="track-text">{playlist && <span className="plist" aria-hidden="true">플리</span>}{text}</span>{by && <span className="by"><img src={by.avatar} alt="" loading="lazy" draggable={false}/>{by.name}</span>}</button>
                {/* The label and the (still or spinning) record mark the current song; K.K. says its state. */}
                {!reordering && !active && <span className="play-hint" aria-hidden="true">재생</span>}
                {!reordering && active && <Pointer/>}
                {reordering
                  ? <select className="track-position" aria-label={title + ' 재생 순서'} value={track.number}
                      disabled={!canMove || view.moving}
                      onChange={event => void app.move(track.number, Number(event.currentTarget.value))}>
                      {items.map((target, index) => <option key={target.number} value={target.number}>{index + 1}번째</option>)}
                    </select>
                  : <button className="track-delete" disabled={!view.canEdit || view.deleting} onClick={() => app.askDelete(track)} aria-label={title + ' 삭제'} title="삭제"><Icon name="trash"/></button>}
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
