import {useEffect, useState} from 'react';
import type {Scene} from '../lib/types.ts';
import type {Fan} from '../discoj.ts';
import {defaultAvatar} from '../lib/requester.ts';

export type Sky = 'morning' | 'day' | 'evening' | 'night';

// Ranges follow the office day so the team actually sees the sky change:
// All four moods appear during 09:00–18:00; off-hours keep the night sky.
export function skyAt(hour: number): Sky {
  if (hour >= 9 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 14) return 'day';
  if (hour >= 14 && hour < 16) return 'evening';
  return 'night';
}

// Like the island, the stage's sky follows the viewer's local clock.
function useSky(): Sky {
  const forced = import.meta.env.DEV ? new URLSearchParams(location.search).get('sky') as Sky | null : null;
  const [sky, setSky] = useState(() => skyAt(new Date().getHours()));
  useEffect(() => {
    const timer = setInterval(() => setSky(skyAt(new Date().getHours())), 60000);
    return () => clearInterval(timer);
  }, []);
  return forced ?? sky;
}

// A render layer graded by the sky: a multiply tint plus side light, clipped to its own pixels.
function Lit({src, className}: {src: string, className: string}) {
  return (
    <div className={'lit ' + className} style={{'--src': `url(${src})`} as React.CSSProperties}>
      <img src={src} alt="" draggable={false}/>
      <i className="tint"/>
      <i className="light"/>
    </div>
  );
}

// Official New Horizons scenery icons, trimmed to their pixels (see assets/dj/build-scene.py).
function Prop({name, className = name}: {name: string, className?: string}) {
  return <img className={'prop ' + className} src={`/scene/${name}.webp`} alt="" draggable={false}/>;
}

const weekdays = ['일', '월', '화', '수', '목', '금', '토'];

// NH's on-screen clock (R8): big time with a small 오전/오후, a thin rule, then the date
// with only the weekday in a pill. No card behind it; it sits on the scene like the game HUD.
function HudClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);
  const hour = now.getHours() % 12 || 12;
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return (
    <time className="hud-clock" dateTime={now.toISOString()}>
      <span className="hud-time">{hour}<i>:</i>{minutes}<small>{now.getHours() < 12 ? '오전' : '오후'}</small></span>
      <span className="hud-date">{now.getMonth() + 1}월 {now.getDate()}일 <b>{weekdays[now.getDay()]}</b></span>
    </time>
  );
}

// Everyone with the Activity open sits in front of the stage; the current song's requester
// is in the front row with a sparkle (DESIGN-v2.md 1.3). More than seven become "+N".
function Audience({crowd, star}: {crowd: Fan[], star?: string}) {
  if (!crowd.length) return null;
  const seated = [...crowd].sort((a, b) => Number(b.id === star) - Number(a.id === star));
  const shown = seated.slice(0, seated.length > 7 ? 6 : 7);
  const names = crowd.map(fan => fan.name).join(', ');
  return (
    <ul className="audience" aria-label={`같이 듣는 사람 ${crowd.length}명: ${names}`}>
      {shown.map(fan => (
        <li key={fan.id} data-star={fan.id === star || undefined} title={fan.name}>
          <img src={fan.avatar ?? defaultAvatar(fan.id)} alt="" draggable={false}/>
        </li>
      ))}
      {shown.length < seated.length && <li className="more" aria-hidden="true">+{seated.length - shown.length}</li>}
    </ul>
  );
}

export function DjBooth({scene, crowd = [], star}: {scene: Scene, crowd?: Fan[], star?: string}) {
  const sky = useSky();
  return (
    <div className="booth" data-scene={scene} data-sky={sky}>
      <div className="sky" aria-hidden="true">
        <i className="cloud c1"/><i className="cloud c2"/>
        <i className="star s1"/><i className="star s2"/><i className="star s3"/>
      </div>
      <div className="sea" aria-hidden="true"/>
      <div className="island" aria-hidden="true">
        <Prop name="hardwood-tree" className="hardwood-tree near"/><Prop name="hardwood-tree"/><Prop name="hardwood-tree" className="hardwood-tree far"/>
        <div className="ground"/>
        <Prop name="streetlamp"/><Prop name="garden-lantern"/>
        <Prop name="azalea-bush"/><Prop name="hibiscus-bush"/>
        <Prop name="cosmos"/><Prop name="tulips"/>
      </div>
      <div className="glows" aria-hidden="true"><i className="glow streetlamp"/><i className="glow garden-lantern"/></div>
      <div className="rig" aria-hidden="true">
        <Lit src="/dj/kk-dog.webp" className="kk-dog"/>
        <Lit src="/dj/kk-console.webp" className="kk-console"/>
        <img src="/dj/kk-leds.webp" alt="" className="kk-leds" draggable={false}/>
        <i className="kk-logo"/>
        <i className="sheen left"><b/></i>
        <i className="sheen right"><b/></i>
      </div>
      {/* Flowers at the front corners stay visible however wide the console gets. */}
      <div className="foreground" aria-hidden="true">
        <Prop name="windflowers"/><Prop name="pansies"/>
      </div>
      <HudClock/>
      <Audience crowd={crowd} star={star}/>
      <div className="fx" aria-hidden="true">
        <span className="note n1">♪</span><span className="note n2">♫</span>
        <span className="zzz z1">z</span><span className="zzz z2">z</span><span className="zzz z3">Z</span>
        <span className="huh">?</span>
        <i className="bubble b2"/><i className="bubble b4"/><i className="bubble b6"/>
        {/* Butterflies by day, fireflies after dusk (shown per sky in CSS). */}
        <i className="critter butterfly f1"/><i className="critter butterfly f2"/>
        <i className="critter firefly ff1"/><i className="critter firefly ff2"/><i className="critter firefly ff3"/><i className="critter firefly ff4"/>
      </div>
    </div>
  );
}
