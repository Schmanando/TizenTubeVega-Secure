const DEFAULT_CHUNK_SIZE = 48000;

declare const globalThis: {
  crypto?: {
    getRandomValues?: (array: Uint8Array) => Uint8Array;
  };
};

export function createInjectionNonce(): string {
  const cryptoObj =
    typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
  let fallback = '';
  for (let i = 0; i < 4; i++) {
    fallback += Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
  }
  return fallback;
}

export function buildCodecProbeStatement(): string {
  return (
    `(function(){` +
    `try{` +
    `var types=[` +
    `'video/mp4; codecs="avc1.4d401f"',` +
    `'video/webm; codecs="vp9"',` +
    `'video/mp4; codecs="av01.0.05M.08"',` +
    `'audio/mp4; codecs="mp4a.40.2"',` +
    `'audio/webm; codecs="opus"'` +
    `];` +
    `var hasMSE=typeof window.MediaSource!=='undefined'&&typeof window.MediaSource.isTypeSupported==='function';` +
    `var hasEME=typeof navigator!=='undefined'&&typeof navigator.requestMediaKeySystemAccess==='function';` +
    `var report={hasMSE:hasMSE,hasEME:hasEME,mse:{}};` +
    `for(var i=0;i<types.length;i++){` +
    `var t=types[i];` +
    `report.mse[t]=hasMSE?Boolean(window.MediaSource.isTypeSupported(t)):false;` +
    `}` +
    `console.info('[TT-CodecProbe] '+JSON.stringify(report));` +
    `}catch(e){` +
    `console.warn('[TT-CodecProbe] failed:',e&&e.message?e.message:String(e));` +
    `}` +
    `})(); true;`
  );
}

export function buildInjectionStatements(
  script: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
  nonce: string = createInjectionNonce(),
): string[] {
  if (!script || chunkSize <= 0) {
    return [];
  }

  const safeNonce =
    nonce.replace(/[^a-fA-F0-9]/g, '').slice(0, 32) || '00000000';
  const bufferKey = `__tt_buf_${safeNonce}`;
  const keyLiteral = JSON.stringify(bufferKey);
  const policySuffix = safeNonce.slice(0, 8);

  const chunks: string[] = [];
  for (let i = 0; i < script.length; i += chunkSize) {
    chunks.push(script.slice(i, i + chunkSize));
  }

  const statements: string[] = [];

  // 1. Initialize a non-enumerable, non-writable staging array only if not yet injected.
  statements.push(
    `(function(){if(window.__ttDone)return;try{Object.defineProperty(window,${keyLiteral},{value:[],writable:false,enumerable:false,configurable:true});}catch(_){}})(); true;`,
  );

  // 2. Append chunks safely into the staging array.
  for (const chunk of chunks) {
    statements.push(
      `(function(){var b=window[${keyLiteral}];if(Array.isArray(b))b.push(${JSON.stringify(
        chunk,
      )});})(); true;`,
    );
  }

  // 3. Verify origin + chunk count + exact length, execute via single-use named Trusted Types
  //    policy (and if CSP forces 'default' fallback, keep 'default' compatible with YouTube's
  //    MSE Web Workers so video playback is never blocked), and scrub staging memory.
  statements.push(
    `(function(){` +
      `var k=${keyLiteral};` +
      `var b=window[k];` +
      `try{` +
      `delete window[k];` +
      `if(window.__ttDone)return;` +
      `var h=(location.hostname||"").toLowerCase();` +
      `if(location.protocol!=="https:"||(h!=="youtube.com"&&!h.endsWith(".youtube.com"))||h==="accounts.youtube.com")return;` +
      `if(!Array.isArray(b)||b.length!==${chunks.length})return;` +
      `var code=b.join("");` +
      `b.length=0;` +
      `if(code.length!==${script.length})return;` +
      `window.__ttDone=true;` +
      `var executable=code;` +
      `if(window.trustedTypes&&typeof window.trustedTypes.createPolicy==="function"){` +
      `var locked=false;` +
      `var strictRules={createScript:function(input){if(locked||input!==code){throw new TypeError("Blocked unauthorized TrustedScript");}locked=true;return input;}};` +
      `var policy=null;` +
      `try{policy=window.trustedTypes.createPolicy(${JSON.stringify(
        `tt-${policySuffix}`,
      )},strictRules);}catch(_e1){` +
      `try{policy=window.trustedTypes.createPolicy("tt",strictRules);}catch(_e2){` +
      `policy=window.trustedTypes.createPolicy("default",{createHTML:function(x){return x;},createScript:function(x){return x;},createScriptURL:function(x){return x;}});` +
      `}}` +
      `executable=policy.createScript(code);` +
      `}` +
      `(0,eval)(executable);` +
      `}catch(err){` +
      `if(typeof console!=="undefined"&&console.error){console.error("[TizenTube] Bootstrap failed:",err&&err.message?err.message:String(err));}` +
      `}finally{` +
      `try{delete window[k];}catch(_){}` +
      `}` +
      `})(); true;`,
  );

  return statements;
}
