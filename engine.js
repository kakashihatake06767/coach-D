/* engine.js
 * Loads MediaPipe Pose (33 landmarks) with every binary asset served from this page's own files.
 * The published page cannot fetch other hosts, and its host serves only a fixed set of file types,
 * so the model, packed data and graph ship as base64 text and are handed to the engine from memory.
 */
(function (global) {
  'use strict';
  const MEM = Object.create(null); // file name -> ArrayBuffer
  const baseName = (u) => {
    let s = '';
    try { s = typeof u === 'string' ? u : (u && u.url) || String(u); } catch (e) { s = ''; }
    return s.split('#')[0].split('?')[0].split('/').pop();
  };

  function b64ToBuffer(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }

  let shimsInstalled = false;
  function installShims() {
    if (shimsInstalled) return;
    shimsInstalled = true;
    const nativeFetch = global.fetch.bind(global);
    global.fetch = function (u, o) {
      const n = baseName(u);
      if (n in MEM) {
        return Promise.resolve(new Response(MEM[n].slice(0), { status: 200, headers: { 'Content-Type': 'application/octet-stream' } }));
      }
      return nativeFetch(u, o);
    };
    const NativeXHR = global.XMLHttpRequest;
    function MemAwareXHR() {
      const real = new NativeXHR();
      let mem = null;
      const proxy = new Proxy(real, {
        get(t, k) {
          if (mem) {
            if (k === 'response') return mem.slice(0);
            if (k === 'status') return 200;
            if (k === 'statusText') return 'OK';
            if (k === 'readyState') return 4;
          }
          if (k === 'open') {
            return function (m, u) {
              const n = baseName(u);
              mem = n in MEM ? MEM[n] : null;
              if (mem) return undefined;
              return t.open.apply(t, arguments);
            };
          }
          if (k === 'send') {
            return function () {
              if (!mem) return t.send.apply(t, arguments);
              const buf = mem;
              setTimeout(() => {
                const ev = { loaded: buf.byteLength, total: buf.byteLength, lengthComputable: true, target: proxy, type: 'load' };
                if (typeof t.onprogress === 'function') t.onprogress.call(proxy, Object.assign({}, ev, { type: 'progress' }));
                if (typeof t.onreadystatechange === 'function') t.onreadystatechange.call(proxy, { target: proxy, type: 'readystatechange' });
                if (typeof t.onload === 'function') t.onload.call(proxy, ev);
              }, 0);
              return undefined;
            };
          }
          const v = t[k];
          return typeof v === 'function' ? v.bind(t) : v;
        },
        set(t, k, v) { t[k] = v; return true; }
      });
      return proxy;
    }
    global.XMLHttpRequest = MemAwareXHR;
  }

  async function fetchText(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Could not load ' + url + ' (HTTP ' + r.status + ')');
    return r.text();
  }

  /** Loads the pose engine. complexity 0 = lite model, 1 = full model. */
  async function loadEngine(opts) {
    opts = opts || {};
    const complexity = opts.complexity === 0 ? 0 : 1;
    const status = opts.onStatus || function () {};
    const root = opts.root || document.baseURI;
    const binUrl = (n) => new URL('bin/' + n + '.b64.txt', root).href;
    const mpBase = new URL('mp/', root).href;
    const modelName = complexity === 0 ? 'pose_landmark_lite.tflite' : 'pose_landmark_full.tflite';
    const names = ['pose_web.binarypb', 'pose_solution_packed_assets.data', modelName];
    // On an ordinary website the real binary files sit beside the page in mp/ and load normally.
    // Only a host that cannot serve those file types needs the base64 copies and the in-memory shims.
    const raw = opts.raw === true || global.LIFT_RAW_ASSETS === true;
    if (!raw) {
      installShims();
      for (let i = 0; i < names.length; i++) {
        if (names[i] in MEM) continue;
        status('Loading pose model (' + (i + 1) + ' of ' + names.length + ')');
        const txt = await fetchText(binUrl(names[i]));
        MEM[names[i]] = b64ToBuffer(txt);
      }
    } else {
      status('Loading pose model');
    }
    if (typeof global.Pose !== 'function') throw new Error('Pose library did not load');
    status('Starting pose engine');
    const pose = new global.Pose({ locateFile: (f) => mpBase + f });
    pose.setOptions({
      modelComplexity: complexity,
      smoothLandmarks: false,
      enableSegmentation: false,
      minDetectionConfidence: 0.4,
      minTrackingConfidence: 0.4,
      selfieMode: false
    });
    let last = null;
    pose.onResults((r) => { last = r; });
    await pose.initialize();
    return {
      complexity,
      /** Runs pose on a canvas, image or video frame. Returns {lm, world} or null. */
      async run(source) {
        last = null;
        await pose.send({ image: source });
        if (!last || !last.poseLandmarks) return null;
        return {
          lm: last.poseLandmarks.map((p) => [p.x, p.y, p.z, p.visibility == null ? 1 : p.visibility]),
          world: last.poseWorldLandmarks ? last.poseWorldLandmarks.map((p) => [p.x, p.y, p.z, p.visibility == null ? 1 : p.visibility]) : null
        };
      },
      reset() { try { pose.reset(); } catch (e) {} },
      close() { try { pose.close(); } catch (e) {} }
    };
  }

  global.LiftEngine = { load: loadEngine };
})(window);
