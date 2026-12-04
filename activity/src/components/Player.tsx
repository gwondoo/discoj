import {useEffect, useRef, useState} from 'react';
import type {Discoj, View} from '../discoj.ts';
import {DjBooth} from './DjBooth.tsx';
import {Dialogue} from './Dialogue.tsx';
import {Choices} from './Choices.tsx';
import {Progress} from './Progress.tsx';
import {displayTitle, splitPlaylist} from '../lib/title.ts';
import {Icon} from './icons.tsx';
import {Volume} from './Volume.tsx';
import {requesterOf} from '../lib/requester.ts';
import {offline as isOffline, type Status} from '../lib/playback-status.ts';

// connecting and error say nothing here: the notice carries their message.
const statusLines: Record<Status, string> = {
  connecting: '',
  error: '',
  disconnected: '서버랑 연결이 끊겼어요. 다시 연결하는 중이에요.',
  buffering: '레코드 찾는 중…',
  'needs-host': '어? 재생 탭이 안 보여요. Mac mini 유튜브 탭을 확인해주세요.',
  empty: '틀 곡이 없어요. 유튜브 링크로 하나 신청해 줄래요?',
  playing: '오늘의 선곡, 신나게 틀고 있어요!',
  paused: '잠깐 쉬는 중… 재생을 눌러 깨워주세요.',
};


export function Player({view, app}: {view: View, app: Discoj}) {
  const [more, setMore] = useState(false);
  const transport = useRef<HTMLDivElement>(null);
  // Same closing rules as the volume pop-up: a press outside or Escape.
  useEffect(() => {
    if (!more) return;
    const outside = (event: PointerEvent) => { if (!transport.current?.contains(event.target as Node)) setMore(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) setMore(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [more]);
  const {current, loading, status, scene, canControl, notice} = view;
  const disconnected = status === 'disconnected';
  // Short confirmations go to the phone toast; the dialogue keeps statuses and errors.
  const spoken = notice.temporary ? '' : notice.text;
  const reaction = !spoken && !disconnected ? view.reaction : null;
  const requester = !loading && current ? requesterOf(view.snapshot?.items.find(item => item.url === current.url), view.crowd) : null;
  // K.K. names the requester while playing; the name gets NH's person color (DESIGN-v2.md 1.3).
  const credit = status === 'playing' && requester ? `${requester.name}님 신청곡, 신나게 틀고 있어요!` : '';
  const line = spoken || (disconnected ? statusLines.disconnected : reaction ? reaction.text : credit || statusLines[status]);
  const title = loading ? displayTitle(loading.title, '선택한 곡') : current ? displayTitle(current.title) : '연결된 유튜브 재생 탭이 없어요';
  const heading = splitPlaylist(title);
  const playing = current?.state === 'playing';
  const repeatOne = current?.repeatMode === 'one';
  const quiet = !spoken && (!reaction || reaction.quiet) && (status === 'playing' || status === 'paused');
  const confirmation = Boolean(quiet && reaction?.quiet);
  const dialogue = (
    <Dialogue speaker="K.K." text={line} quiet={quiet} highlight={reaction?.highlight ?? (line === credit ? requester?.name : undefined)} person={line === credit}
      system={isOffline(status) || (notice.error && Boolean(spoken))}
      onDismiss={notice.error && !view.needsReconnect ? app.dismissNotice : undefined}>
      {view.needsReconnect && <Choices label="다시 연결" choices={[{label: '다시 연결할게!', onSelect: app.start}]} autoFocus={false}/>}
    </Dialogue>
  );


  // Small windows hide K.K.'s everyday line; anything worth saying (a problem, or a 6-second
  // reaction to a request or delete) marks the card so the line shows anyway.
  return (
    <section className="card player" aria-labelledby="now-heading" data-attention={notice.error || view.needsReconnect || !view.authenticated || (status !== 'playing' && status !== 'paused') || Boolean(reaction && !confirmation)}>
      <div className="card-head">
        {/* No status pill: K.K. says the status, the play button and record show the rest (DESIGN-v2.md 9). */}
        <h2 id="now-heading"><Icon name="disc"/>지금 듣는 곡</h2>
      </div>
      <DjBooth scene={scene} crowd={view.crowd} star={requester?.id}/>
      {confirmation ? <div className="player-confirmation">{dialogue}</div> : dialogue}
      <div className="now" aria-busy={Boolean(loading)}>
        {/* "Watch on YouTube" belongs to the song, so it sits at the end of the title. */}
        <div className="now-title">
          <h3 title={title}>{heading.playlist && <span className="plist"><span aria-hidden="true">플리</span><span className="sr-only">플레이리스트</span></span>}{heading.text}</h3>
          {current && !loading && <button className="yt-link" onClick={() => app.openYouTube(current.url)} aria-label="유튜브에서 보기" title="유튜브에서 보기"><Icon name="external"/></button>}
        </div>
        {requester && <p className="now-by"><img src={requester.avatar} alt="" draggable={false}/><span><b>{requester.name}</b>님 신청곡</span></p>}
        <p className="mini-meta" aria-hidden="true"><Icon name={view.volume === 0 ? 'mute' : 'volume'}/>{view.volume}%<span>· 눌러서 열면 조작할 수 있어요</span></p>
      </div>
      <Progress view={view} app={app}/>
      {/* First-class actions are previous/play/next (DESIGN-v2.md 1.2). Repeat and volume sit at the row's
          ends on wide screens and fold into ⋯ on narrow ones (2.2). */}
      <div className="transport" ref={transport} role="group" aria-label="재생 컨트롤">
        <button className="round" disabled={!canControl} onClick={() => app.control('previous')} aria-label="이전곡" title="이전곡"><Icon name="previous"/></button>
        {playing
          ? <button className="round main" disabled={!canControl} onClick={() => app.control('pause')} aria-label="일시정지" title="일시정지"><Icon name="pause"/></button>
          : <button className="round main" disabled={isOffline(status) || status === 'buffering' || view.busy} onClick={() => app.control('play')} aria-label={view.busy ? '연결 및 재생 처리 중' : '재생'} title="재생"><Icon name="play"/></button>}
        <button className="round" disabled={!canControl} onClick={() => app.control('next')} aria-label="다음곡" title="다음곡"><Icon name="next"/></button>
        <button className="round side more-toggle" aria-expanded={more} aria-controls="more-items" aria-label="반복·음량" title="반복·음량"
          onClick={() => setMore(!more)}><Icon name="more"/></button>
        <div className="more-items" id="more-items" data-open={more || undefined}>
          <button className="round side repeat" disabled={!canControl} aria-pressed={repeatOne}
            onClick={() => app.control('repeat', repeatOne ? 'all' : 'one')}
            aria-label={repeatOne ? '한 곡 반복 중' : '전체 반복 중'} title={repeatOne ? '한 곡 반복 중 · 누르면 전체 반복' : '전체 반복 중 · 누르면 한 곡 반복'}>
            <Icon name="repeat"/>{repeatOne && <b className="repeat-one" aria-hidden="true">1</b>}
          </button>
          <Volume view={view} app={app}/>
        </div>
      </div>
    </section>
  );
}
