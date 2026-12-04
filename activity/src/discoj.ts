import {defaultAvatar} from './lib/requester.ts';
import {DiscordSDK} from '@discord/embedded-app-sdk';
import {FreshRead} from './lib/fresh-read.ts';
import {PlaybackConnection} from './lib/playback-connection.ts';
import {PlaybackTransition, type PendingTrack} from './lib/playback-transition.ts';
import {playbackStatus, sceneOf, type Status} from './lib/playback-status.ts';
import type {Current, Scene, Snapshot, Track} from './lib/types.ts';
import {displayTitle} from './lib/title.ts';

const clientId = '1562673893205086288';

export interface Notice { text: string; error: boolean; temporary: boolean }

// A short K.K. line after a request or removal; `highlight` is the song title inside it.
export interface Reaction { text: string; highlight?: string; quiet?: boolean }

const addLines = ['오, %s! 좋은 곡이네. 상자에 넣어둘게요.', '%s? 센스 있는데요! 곧 틀어볼게요.', '%s 신청 받았어요. 다들 좋아하겠어요!'];
const pick = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)];
function reaction(template: string, title: string): Reaction {
  const highlight = `'${displayTitle(title)}'`;
  return {text: template.replace('%s', highlight), highlight};
}

export interface Fan { id: string; name: string; avatar: string | null }

interface Participant { id: string; username: string; bot: boolean; avatar?: string | null; global_name?: string | null; nickname?: string }

function toFan(user: Participant): Fan {
  const avatar = user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
    : defaultAvatar(user.id);
  return {id: user.id, name: user.nickname || user.global_name || user.username, avatar};
}

export interface View {
  authenticated: boolean;
  online: boolean;
  needsReconnect: boolean;
  snapshot: Snapshot | null;
  current: Current | null;
  loading: PendingTrack | null;
  status: Status;
  scene: Scene;
  canControl: boolean;
  canEdit: boolean;
  busy: boolean;
  adding: boolean;
  deleting: boolean;
  moving: boolean;
  volume: number;
  connection: string;
  connected: boolean;
  notice: Notice;
  reaction: Reaction | null;
  deleteTarget: (Track & {requestId: string}) | null;
  deleteError: string;
  crowd: Fan[];
}

interface ControlResult { ok: boolean; message: string }

// All server coordination lives here; React only renders the published View.
export class Discoj {
  private sdk: DiscordSDK | null = null;
  private session: string | null = null;
  private snapshot: Snapshot | null = null;
  private online = false;
  private busy = false;
  private adding = false;
  private deleting = false;
  private moving = false;
  private needsReconnect = false;
  private starting = false;
  private loading: PendingTrack | null = null;
  private volumeDraft: number | null = null;
  private volumeQueued = false;
  private notice: Notice = {text: 'Discord 인증 중…', error: false, temporary: false};
  private deleteTarget: View['deleteTarget'] = null;
  private deleteError = '';
  private crowd: Fan[] = [];
  private followingCrowd = false;
  private timer?: ReturnType<typeof setTimeout>;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private reaction: Reaction | null = null;
  private reactionTimer?: ReturnType<typeof setTimeout>;
  private pollGeneration = 0;
  private liveGeneration = 0;
  private liveConnection: AbortController | null = null;
  private lastPlaybackAt = -1;
  private lastLiveAt = 0;
  private connectionHealth = new PlaybackConnection();
  private healthTimer?: ReturnType<typeof setTimeout>;
  private transition = new PlaybackTransition();
  private stateRead = this.createStateRead();
  private listeners = new Set<() => void>();
  private view: View = this.compute();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getView = () => this.view;

  private emit() {
    this.view = this.compute();
    this.listeners.forEach(listener => listener());
  }

  private compute(): View {
    const current = this.snapshot?.current ?? null;
    const authenticated = Boolean(this.session);
    const pending = Boolean(this.transition?.pending);
    const status = playbackStatus({authenticated, needsReconnect: this.needsReconnect, online: this.online, current, loading: this.loading, items: this.snapshot?.items});
    return {
      authenticated, online: this.online, needsReconnect: this.needsReconnect,
      snapshot: this.snapshot, current, loading: this.loading,
      status, scene: sceneOf(status),
      canControl: Boolean(authenticated && this.online && current && !this.busy && !pending),
      canEdit: Boolean(authenticated && this.online),
      busy: this.busy, adding: this.adding, deleting: this.deleting, moving: this.moving,
      volume: this.volumeDraft ?? current?.volume ?? 100,
      connection: !authenticated ? '인증 필요' : !this.online ? '연결 확인 필요' : pending ? '곡 전환 중…' : this.busy ? '조작 중…' : current ? '연결됨' : '재생 탭 확인 필요',
      connected: Boolean(authenticated && this.online && (current || pending)),
      notice: this.notice, reaction: this.reaction, deleteTarget: this.deleteTarget, deleteError: this.deleteError, crowd: this.crowd,
    };
  }

  private setNotice(text: string, error = false, temporary = false) {
    clearTimeout(this.noticeTimer);
    this.notice = {text, error, temporary: temporary && !error};
    if (temporary && text && !error) this.noticeTimer = setTimeout(() => this.setNotice(''), 3000);
    this.emit();
  }

  private react(next: Reaction | null) {
    clearTimeout(this.reactionTimer);
    this.reaction = next;
    if (next) this.reactionTimer = setTimeout(() => this.react(null), 6000);
    this.emit();
  }

  private async api<T>(path: string, body?: object, authenticated = true): Promise<T> {
    const session = this.session;
    const response = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: {...(body ? {'Content-Type': 'application/json'} : {}), ...(authenticated ? {Authorization: 'Bearer ' + session} : {})},
      ...(body ? {body: JSON.stringify(body)} : {}), signal: AbortSignal.timeout(path === 'control' || path === 'move' ? 45000 : 20000),
    });
    if ([401, 403].includes(response.status) && authenticated && session && session === this.session) this.invalidateConnection();
    let data;
    try { data = await response.json(); } catch { throw new Error('서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요.'); }
    if (!response.ok) {
      throw Object.assign(new Error(data.message || '요청을 처리하지 못했어요.'), {status: response.status});
    }
    return data as T;
  }

  dismissNotice = () => { if (!this.needsReconnect) this.setNotice(''); };

  async openYouTube(url: string | undefined) {
    if (!url || !this.sdk) return;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.youtube.com') return;
      await this.sdk.commands.openExternalLink({url});
    } catch { this.setNotice('유튜브 링크를 열지 못했어요.', true); }
  }

  private render(data: Snapshot) {
    if (data.observedAt !== undefined && data.observedAt < this.lastPlaybackAt && this.snapshot) data = {...data, current: this.snapshot.current};
    else if (data.observedAt !== undefined) this.lastPlaybackAt = data.observedAt;
    this.snapshot = data;
    const {loading, expired} = this.transition.update(data.current);
    this.loading = loading;
    if (expired) this.setNotice('선택한 곡의 재생을 확인하지 못했어요. 재생 탭 연결을 확인해주세요.', true);
    this.emit();
  }

  private createStateRead() {
    return new FreshRead(() => this.api<Snapshot>(Date.now() - this.lastLiveAt < 25000 ? 'state?queueOnly=1' : 'state'));
  }

  private invalidateConnection() {
    this.session = null; this.needsReconnect = true;
    ++this.liveGeneration; this.liveConnection?.abort(); this.lastLiveAt = 0;
    this.connectionHealth.reset(); clearTimeout(this.healthTimer);
    this.online = false; this.setNotice('인증 또는 채널 권한을 다시 확인해주세요.', true);
  }

  private confirmConnection() {
    this.connectionHealth.received(); this.online = true;
    clearTimeout(this.healthTimer);
    this.healthTimer = setTimeout(() => {
      if (!this.connectionHealth.healthy) { this.online = false; this.emit(); }
    }, this.connectionHealth.grace);
  }

  private async refresh(manual = false, force = false) {
    const session = this.session;
    if (!session) return;
    try {
      const data = await this.stateRead.run(manual || force);
      if (session !== this.session) return;
      if (data.observedAt !== undefined) this.confirmConnection();
      else this.online = Boolean(this.session && this.connectionHealth.healthy);
      this.render({...this.snapshot, ...data} as Snapshot);
      if (manual) this.setNotice('');
    } catch (error) {
      if (session !== this.session) return;
      this.online = Boolean(this.session && this.connectionHealth.healthy);
      if (!this.online) this.transition.clear();
      if (this.snapshot) this.render(this.snapshot);
      // A queue failure must not mark a healthy shared player as disconnected.
      if (manual || !this.online) this.setNotice((error as Error).message, true);
    }
  }

  private async poll() {
    const generation = ++this.pollGeneration;
    clearTimeout(this.timer);
    await this.refresh();
    if (this.session && generation === this.pollGeneration) this.timer = setTimeout(() => this.poll(), document.hidden ? 10000 : 2000);
  }

  private async followPlayback(generation: number) {
    while (this.session && generation === this.liveGeneration) {
      const controller = new AbortController();
      this.liveConnection = controller;
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      const watch = () => { clearTimeout(watchdog); watchdog = setTimeout(() => controller.abort(), 25000); };
      watch();
      try {
        const response = await fetch('/api/playback-events', {
          headers: {Authorization: 'Bearer ' + this.session}, cache: 'no-store', signal: controller.signal,
        });
        if (generation !== this.liveGeneration) return;
        if ([401, 403].includes(response.status)) {
          this.invalidateConnection();
          return;
        }
        if (!response.ok || !response.body) throw new Error('재생 상태 연결을 확인해주세요.');
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let buffer = '';
        while (generation === this.liveGeneration) {
          const {value, done} = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, {stream: true});
          let end;
          while ((end = buffer.indexOf('\n')) >= 0) {
            const update = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
            if (generation === this.liveGeneration) {
              this.lastLiveAt = Date.now(); watch();
              if (this.snapshot) {
                this.confirmConnection();
                if (update.heartbeat) this.emit();
                else this.render({...this.snapshot, ...update});
              }
            }
          }
        }
      } catch {
        if (generation === this.liveGeneration && this.snapshot) {
          this.lastLiveAt = 0;
          this.online = Boolean(this.session && this.connectionHealth.healthy);
          this.render(this.snapshot);
          await new Promise(resolve => setTimeout(resolve, 3000));
        }
      } finally { clearTimeout(watchdog); }
    }
  }

  control = async (action: string, value?: number | 'all' | 'one') => {
    if (this.busy || this.transition.pending || !this.online || !this.session || (action !== 'play' && !this.snapshot?.current)) return false;
    if (action === 'select') {
      const track = this.snapshot?.items.find(track => track.number === value);
      if (track && this.snapshot?.current) { this.transition.begin(track, this.snapshot.current.url); this.render(this.snapshot); }
    }
    this.busy = true; this.setNotice('');
    try {
      const result = await this.api<ControlResult>('control', {action, ...(value === undefined ? {} : {value}), requestId: crypto.randomUUID()});
      if (action === 'volume' && this.volumeDraft === value) this.volumeDraft = null;
      if (!result.ok) this.transition.clear();
      this.lastLiveAt = 0; await this.refresh(false, true);
      if (!result.ok) this.setNotice(result.message, true);
      return result.ok;
    } catch (error) {
      this.transition.clear();
      if (this.snapshot) this.render(this.snapshot);
      this.setNotice((error as Error).name === 'TimeoutError' ? '응답이 늦어 조작 결과를 확인하지 못했어요. 현재 상태를 확인해주세요.' : (error as Error).message, true);
      return false;
    } finally {
      this.busy = false; this.emit();
      if (this.volumeQueued) { this.volumeQueued = false; void this.commitVolume(); }
    }
  };

  setVolumeDraft = (volume: number) => { this.volumeDraft = volume; this.emit(); };

  cancelVolumeDraft = () => { this.volumeDraft = null; this.emit(); };

  // Volume applies on release; a change made during another command waits for it.
  commitVolume = async () => {
    if (this.volumeDraft === null) return;
    if (this.busy || this.transition.pending) { this.volumeQueued = true; return; }
    await this.control('volume', this.volumeDraft);
  };

  add = async (link: string): Promise<boolean> => {
    if (this.adding || !this.session || !this.online || !link) return false;
    this.adding = true; this.setNotice('');
    let added = false;
    try {
      const result = await this.api<ControlResult>('add', {link, requestId: crypto.randomUUID()});
      added = result.ok;
      const before = new Set(this.snapshot?.items.map(track => track.url));
      this.lastLiveAt = 0; await this.refresh(false, true);
      const fresh = this.snapshot?.items.find(track => !before.has(track.url));
      if (result.ok && fresh) this.react(reaction(pick(addLines), fresh.title));
      this.setNotice(result.ok ? '신청곡 받았어요! 레코드 상자에 넣었어요.' : result.message, !result.ok, result.ok);
    } catch (error) {
      this.setNotice((error as Error).name === 'TimeoutError' ? '추가 결과를 확인하지 못했어요. 다시 추가하기 전에 목록을 확인해주세요.' : (error as Error).message, true);
    } finally { this.adding = false; this.emit(); }
    return added;
  };

  manualRefresh = () => this.refresh(true);

  move = async (number: number, targetNumber: number) => {
    if (this.moving || this.adding || this.deleting || !this.session || !this.online || number === targetNumber) return;
    if (this.session === 'preview' && this.snapshot) {
      const items = [...this.snapshot.items];
      const source = items.findIndex(item => item.number === number);
      const target = items.findIndex(item => item.number === targetNumber);
      if (source < 0 || target < 0) return;
      items.splice(target, 0, ...items.splice(source, 1));
      this.render({...this.snapshot, items});
      this.react({text: '재생목록 순서를 바꿨어요.', quiet: true});
      return;
    }
    this.moving = true; this.setNotice('');
    try {
      const result = await this.api<ControlResult>('move', {number, targetNumber, requestId: crypto.randomUUID()});
      await this.refresh(false, true);
      if (result.ok) this.react({text: result.message, quiet: true});
      else this.setNotice(result.message, true);
    } catch (error) {
      this.setNotice((error as Error).name === 'TimeoutError'
        ? '순서 변경 결과를 확인하지 못했어요. 현재 목록을 확인해주세요.'
        : (error as Error).message, true);
    } finally { this.moving = false; this.emit(); }
  };

  askDelete = (track: Track) => {
    if (this.deleting) return;
    this.deleteTarget = {...track, requestId: crypto.randomUUID()};
    this.deleteError = '';
    this.emit();
  };

  cancelDelete = () => {
    if (this.deleting) return;
    this.deleteTarget = null; this.emit();
  };

  confirmDelete = async () => {
    const target = this.deleteTarget;
    if (this.deleting || !target || !this.session) return;
    this.deleting = true; this.deleteError = ''; this.emit();
    try {
      const result = await this.api<ControlResult>('delete', {number: target.number, requestId: target.requestId});
      if (result.ok) { this.deleteTarget = null; this.react(reaction('%s, 상자에서 빼뒀어요. 다음에 또 만나요!', target.title)); this.setNotice('레코드를 상자에서 뺐어요.', false, true); }
      else this.deleteError = result.message;
      this.lastLiveAt = 0; await this.refresh(false, true);
    } catch (error) {
      this.deleteError = (error as Error).name === 'TimeoutError' ? '삭제 결과를 확인하지 못했어요. 취소 후 목록을 확인해주세요.' : (error as Error).message;
    } finally { this.deleting = false; this.emit(); }
  };

  // Everyone in this Activity instance shows up in the booth's crowd.
  private async followCrowd() {
    if (this.followingCrowd || !this.sdk) return;
    this.followingCrowd = true;
    const update = ({participants}: {participants: Participant[]}) => {
      this.crowd = participants.filter(user => !user.bot).map(toFan);
      this.emit();
    };
    try {
      update(await this.sdk.commands.getInstanceConnectedParticipants());
      await this.sdk.subscribe('ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE', update);
    } catch { this.followingCrowd = false; }
  }

  resume = () => { if (this.session && this.session !== 'preview') void this.poll(); };

  start = async () => {
    if (this.starting) return;
    this.transition.clear(); this.loading = null;
    this.connectionHealth.reset(); clearTimeout(this.healthTimer);
    ++this.liveGeneration; this.liveConnection?.abort(); this.lastPlaybackAt = -1; this.lastLiveAt = 0;
    ++this.pollGeneration; clearTimeout(this.timer); this.session = null; this.online = false;
    this.stateRead = this.createStateRead();
    this.needsReconnect = false;
    if (!new URLSearchParams(location.search).has('frame_id')) {
      this.setNotice('Discord의 앱 → 디스코제이 → 실행으로 열어주세요.'); return;
    }
    this.starting = true;
    this.setNotice('Discord 사용자 인증 중…');
    try {
      this.sdk ||= new DiscordSDK(clientId);
      await timeout(this.sdk.ready(), 15000, 'Discord 연결 응답이 없어요. Activity를 다시 열어주세요.');
      const {code} = await timeout(this.sdk.commands.authorize({client_id: clientId, response_type: 'code', state: crypto.randomUUID(), prompt: 'none', scope: ['identify']}), 60000, '인증 시간이 지났어요. 다시 연결해주세요.');
      const data = await this.api<{session: string, accessToken: string}>('session', {code}, false);
      await timeout(this.sdk.commands.authenticate({access_token: data.accessToken}), 15000, 'Discord 인증 응답이 없어요. 다시 연결해주세요.');
      this.session = data.session; this.setNotice('');
      void this.followCrowd();
      await this.poll();
      void this.followPlayback(this.liveGeneration);
    } catch (error) {
      this.session = null; this.needsReconnect = true;
      this.setNotice((error as Error).message || '인증을 완료하지 못했어요.', true);
    } finally { this.starting = false; }
  };

  // Lets the dev preview render without Discord; never used inside the Activity.
  previewNotice(text: string, error = false, temporary = false) { this.setNotice(text, error, temporary); }
  previewReaction(title: string) { this.react(reaction(addLines[0], title)); }
  previewCrowd(crowd: Fan[]) { this.crowd = crowd; this.emit(); }
  previewReconnect() { this.needsReconnect = true; this.setNotice('인증을 완료하지 못했어요. 다시 연결해 주세요.', true); }

  // Seek to a position in seconds; resolves false when it was not applied.
  seek = async (seconds: number): Promise<boolean> => {
    const current = this.snapshot?.current;
    if (!current || !Number.isFinite(seconds) || seconds < 0 || !current.duration ||
        seconds > current.duration || current.live || current.ad) return false;
    if (this.session !== 'preview') return await this.control('seek', seconds);
    await new Promise(resolve => setTimeout(resolve, 700));
    if (new URLSearchParams(location.search).has('seekfail')) return false;
    this.render({...this.snapshot!, current: {...current, position: seconds, positionAt: Date.now()}});
    return true;
  };

  // Preview stand-in for the periodic playback report (re-reads the advancing position).
  previewReport() {
    const current = this.snapshot?.current;
    if (!current || current.position === undefined) return;
    const now = Date.now();
    const elapsed = current.state === 'playing' && current.positionAt ? (now - current.positionAt) / 1000 : 0;
    const position = Math.min(current.duration ?? Infinity, current.position + elapsed);
    this.render({...this.snapshot!, current: {...current, position, positionAt: now}});
  }

  preview(snapshot: Snapshot, loading?: Track) {
    this.session = 'preview'; this.online = true; this.notice = {text: '', error: false, temporary: false};
    if (loading) this.transition.begin(loading, snapshot.current?.url);
    this.render(snapshot);
  }
}

function timeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let handle: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([promise, new Promise<never>((_, reject) => { handle = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(handle));
}
