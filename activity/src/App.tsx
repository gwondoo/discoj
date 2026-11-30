import {useEffect, useSyncExternalStore} from 'react';
import type {Discoj} from './discoj.ts';
import {Player} from './components/Player.tsx';
import {Crate} from './components/Crate.tsx';
import {DeleteDialog} from './components/DeleteDialog.tsx';
import {ButtonHints} from './components/ButtonHints.tsx';
import {Icon} from './components/icons.tsx';

export function App({app}: {app: Discoj}) {
  const view = useSyncExternalStore(app.subscribe, app.getView);

  useEffect(() => {
    const resume = () => { if (!document.hidden) app.resume(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
    };
  }, [app]);

  return (
    <>
      {/* NH app screen header: the app's name on the left, balance-style counts on the right. */}
      <header className="topbar">
        <h1><Icon name="disc"/>K.K. 라디오</h1>
        <div className="counts">
          {view.crowd.length > 0 && <span className="count-pill" title="같이 듣는 사람"><Icon name="headphones"/>{view.crowd.length}<small>명</small></span>}
          {view.snapshot && <span className="count-pill" title="레코드 상자"><Icon name="queue"/>{view.snapshot.items.length}<small>곡</small></span>}
        </div>
      </header>
      {/* NH friend-message banner (R7): a small name tag over a translucent cream capsule. */}
      {view.notice.temporary && view.notice.text && (
        <div className="banner" role="status" key={view.notice.text}>
          <span className="banner-tag">K.K. 라디오</span>
          <p>{view.notice.text}</p>
        </div>
      )}
      <main className="workspace">
        <Player view={view} app={app}/>
        <Crate view={view} app={app}/>
      </main>
      <ButtonHints view={view} app={app}/>
      <DeleteDialog view={view} app={app}/>
    </>
  );
}
