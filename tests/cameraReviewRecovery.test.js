/* Synthetic DOM boundary tests of the actual shared viewer; no camera/network. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountReview } from '../src/camera-review.js';

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {};
    this.value = ''; this.hidden = false; this.textContent = ''; this.attributes = new Map();
    this.classList = { add() {}, toggle() {} };
  }
  get options() { return this.children; }
  replaceChildren(...children) {
    this.children = children;
    if (this.tagName === 'SELECT' && !children.some(child => child.value === this.value))
      this.value = children[0]?.value || '';
  }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  querySelector(selector) {
    return this.children.find(child => selector === 'strong'
      ? child.tagName === 'STRONG' : child.className === selector.slice(1));
  }
  getBoundingClientRect() { return { width: 400 }; }
  getContext() { return { fillRect() {} }; }
  click() { this.onclick?.({ target: this }); }
  closest() { return null; }
  contains() { return false; }
}

function rootFixture() {
  const root = new Element(), elements = new Map();
  root.querySelector = selector => {
    if (!elements.has(selector)) elements.set(selector, new Element(selector === '.camera' ? 'select' : 'div'));
    return elements.get(selector);
  };
  root.querySelectorAll = selector => selector === '.device' ? root.querySelector('.devices').children : [];
  root.querySelector('.screen img').hidden = true;
  root.querySelector('.notice').hidden = true;
  root.querySelector('.skip').checked = true;
  root.querySelector('.speed').value = '1';
  root.querySelector('.timeline').getBoundingClientRect = () => ({width: root.querySelector('.timeline-wrap').hidden ? 0 : 400});
  return root;
}

let dispose, root, state, frames, request;
async function settle() { for (let n = 0; n < 30; n++) await Promise.resolve(); }
async function poll() { await vi.advanceTimersByTimeAsync(3000); await settle(); }
function statusData() {
  const stamp = Date.now();
  return { server_time: stamp, recording: true,
    configured_cameras: state.empty ? [] : ['kitchen-2', 'kitchen-3', 'kitchen-5'],
    disabled_cameras: ['kitchen-2'],
    cameras: state.empty ? [] : ['kitchen-2', 'kitchen-3', 'kitchen-5'].map(id =>
      ({ id, last_frame: stamp, last_seen: stamp, error: null, observed_fps: 1 })),
    viewer_rotation: state.rotation??0, viewer_mirror: state.mirror??false, storage: { bytes: 0, quota_bytes: 1000000 } };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false, body: {}, documentElement: {},
    createElement: tag => new Element(tag), addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('Image', class { async decode() {} });
  root = rootFixture(); state = { offline: true, denied: false, empty: false }; frames = 0;
  request = vi.fn(async path => {
    if (state.denied) return new Response('denied', { status: 403 });
    if (state.offline) return new Response('offline', { status: 502 });
    if (path === '/api/status') return Response.json(statusData());
    if (path.startsWith('/api/frames?')) return Response.json({ frames: [], next: '' });
    if (path.startsWith('/api/live?')) return new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'Content-Type': 'image/jpeg', 'X-Frame-Id': 'synthetic-' + (++frames),
        'X-Frame-Timestamp': String(Date.now()) } });
    throw Error('Unexpected test API path: ' + path);
  });
});

afterEach(() => { dispose?.(); dispose = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('shared viewer reconnection', () => {
  it('keeps actionable connection guidance when reading a response body fails, then recovers',async()=>{
    const guidance='Recorder unreachable. Connect to MIT SECURE or MIT VPN. Retrying automatically.';
    const original=request.getMockImplementation();let broken=true;
    request=vi.fn(path=>broken?Promise.resolve(new Response(new ReadableStream({start(controller){controller.error(new TypeError('Failed to fetch'));}}))):original(path));
    dispose=mountReview(root,request,{connectionErrorMessage:guidance});await settle();
    expect(root.querySelector('.notice').textContent).toBe(guidance);
    state.offline=false;broken=false;await poll();
    expect(root.querySelector('.screen img').hidden).toBe(false);
    expect(root.querySelector('.notice').hidden).toBe(true);
  });

  it('uses the same connection guidance for a request timeout',async()=>{
    const guidance='Recorder unreachable. Connect to MIT SECURE or MIT VPN. Retrying automatically.';
    dispose=mountReview(root,()=>new Promise(()=>{}),{connectionErrorMessage:guidance});await settle();
    await vi.advanceTimersByTimeAsync(20001);await settle();
    expect(root.querySelector('.notice').textContent).toBe(guidance);
  });

  it('recovers from an offline first request without remounting or clicking a camera', async () => {
    dispose = mountReview(root, request); await settle();
    expect(root.querySelector('.empty').textContent).toBe('Waiting for recorder connection…');
    expect(root.querySelector('.notice').textContent).toContain('502');
    expect(frames).toBe(0);
    state.offline = false; await poll();
    expect(root.querySelector('.camera').value).toBe('kitchen-3');
    expect(root.querySelector('.screen img').hidden).toBe(false);
    expect(root.querySelector('.screen img').dataset.frameId).toMatch(/^synthetic-/);
    expect(root.querySelector('.notice').hidden).toBe(true);
    expect(root.querySelector('.devices').children.find(item => item.dataset.camera === 'kitchen-3').attributes.get('aria-pressed')).toBe('true');
  });

  it('keeps a manual camera choice and resumes fresh frames after another interruption', async () => {
    state.offline = false; dispose = mountReview(root, request); await settle();
    root.querySelector('.devices').children.find(item => item.dataset.camera === 'kitchen-5').click();
    await settle();
    state.offline = true; await poll();
    const last = root.querySelector('.screen img').dataset.frameId;
    expect(root.querySelector('.camera').value).toBe('kitchen-5');
    state.offline = false; await poll();
    expect(root.querySelector('.camera').value).toBe('kitchen-5');
    expect(root.querySelector('.screen img').dataset.frameId).not.toBe(last);
    expect(root.querySelector('.notice').hidden).toBe(true);
  });

  it('distinguishes a confirmed empty roster from an unreachable recorder', async () => {
    state.offline = false; state.empty = true; dispose = mountReview(root, request); await settle();
    expect(root.querySelector('.empty').textContent).toBe('No cameras set up.');
    expect(root.querySelector('.notice').hidden).toBe(true);
    state.empty = false; await poll();
    expect(root.querySelector('.camera').value).toBe('kitchen-3');
    expect(root.querySelector('.screen img').hidden).toBe(false);
  });

  it('keeps access denied fail-closed instead of treating it as a network outage', async () => {
    state.denied = true; dispose = mountReview(root, request); await settle();
    expect(root.querySelector('.empty').textContent).toContain('Access denied');
    expect(root.querySelector('.screen img').hidden).toBe(true);
    expect(frames).toBe(0);
  });
});


describe('orientation and event review', () => {
  it('applies recorder orientation across camera changes', async () => {
    state.offline=false;state.rotation=180;state.mirror=true;dispose=mountReview(root,request);await settle();
    expect(root.dataset.rotation).toBe('180');expect(root.dataset.mirror).toBe('true');
    root.querySelector('.devices').children.find(item=>item.dataset.camera==='kitchen-5').click();await settle();
    expect(root.dataset.rotation).toBe('180');expect(root.dataset.mirror).toBe('true');
    state.rotation=0;state.mirror=false;await poll();
    expect(root.dataset.rotation).toBe('0');expect(root.dataset.mirror).toBe('false');
  });

  it('filters quiet footage and preserves available lead-in', async () => {
    state.offline=false;
    const stamp=Date.now()-100000;
    const rows=[0,1000,5000,10000,14000,20000,24000,30000,50000,54000].map((offset,index)=>
      ({id:'frame-'+index,ts:stamp+offset,event:index===3||index===4||index===8}));
    request=vi.fn(async path=>{
      if(path==='/api/status')return Response.json(statusData());
      if(path.startsWith('/api/frames?'))return Response.json({frames:path.includes('latest=true')?[rows[rows.length-1]]:rows,next:''});
      if(path.startsWith('/api/frame/'))return new Response(new Uint8Array([1]));
      if(path.startsWith('/api/live?'))return new Response(null,{status:204,headers:{'X-Live-State':'waiting'}});
      throw Error(path);
    });
    dispose=mountReview(root,request);await settle();
    root.querySelector('.events-only').checked=true;root.querySelector('.events-only').onchange();
    root.querySelector('.scrub').onchange({target:{value:String(stamp+20000)}});await settle();
    expect(root.querySelector('.screen img').dataset.frameId).toBe('frame-4');
    root.querySelector('.scrub').onchange({target:{value:String(stamp+5000)}});await settle();
    expect(root.querySelector('.screen img').dataset.frameId).toBe('frame-2');
    root.querySelector('.events-only').checked=false;root.querySelector('.events-only').onchange();await settle();
    root.querySelector('.scrub').onchange({target:{value:String(stamp+20000)}});await settle();
    expect(root.querySelector('.screen img').dataset.frameId).toBe('frame-5');
  });
});


describe('timeline geometry across camera changes',()=>{
  it.each([false,true])('draws at visible width after switching cameras with Events only=%s',async eventsOnly=>{
    state.offline=false;
    const original=request.getMockImplementation();
    const stamp=Date.now()-700000;
    request=vi.fn(path=>path.startsWith('/api/frames?')
      ? Promise.resolve(Response.json({frames:[{id:'one',ts:stamp,event:true},{id:'two',ts:stamp+300000,event:true}],next:''}))
      : original(path));
    dispose=mountReview(root,request);await settle();
    root.querySelector('.events-only').checked=eventsOnly;root.querySelector('.events-only').onchange();
    expect(root.querySelector('.timeline').width).toBe(800);
    root.querySelector('.devices').children.find(item=>item.dataset.camera==='kitchen-5').click();await settle();
    expect(root.querySelector('.timeline-wrap').hidden).toBe(false);
    expect(root.querySelector('.timeline').width).toBe(800);
  });
});


it('redraws the ribbon when a previously hidden parent gains width and disconnects its observer',async()=>{
  state.offline=false;
  let visible=false,onResize;
  const disconnect=vi.fn();
  vi.stubGlobal('ResizeObserver',class{constructor(callback){onResize=callback;}observe(){}disconnect(){disconnect();}});
  root.querySelector('.timeline').getBoundingClientRect=()=>({width:visible?640:0});
  const original=request.getMockImplementation();
  request=vi.fn(path=>path.startsWith('/api/frames?')?Promise.resolve(Response.json({frames:[{id:'one',ts:Date.now()-10000,event:true}],next:''})):original(path));
  dispose=mountReview(root,request);await settle();
  expect(root.querySelector('.timeline').width).toBe(0);
  const requests=request.mock.calls.length;visible=true;onResize();
  expect(root.querySelector('.timeline').width).toBe(1280);
  expect(request.mock.calls.length).toBe(requests);
  dispose();dispose=undefined;expect(disconnect).toHaveBeenCalledOnce();
});
