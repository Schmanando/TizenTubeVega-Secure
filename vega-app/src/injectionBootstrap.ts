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
  // Fallback if Web Crypto is unavailable in test environment
  let fallback = '';
  for (let i = 0; i < 4; i++) {
    fallback += Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
  }
  return fallback;
}

export function buildInjectionStatements(
  script: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
  nonce: string = createInjectionNonce(),
): string[] {
  if (!script || chunkSize <= 0) {
    return [];
  }

  const safeNonce = nonce.replace(/[^a-fA-F0-9]/g, '').slice(0, 32) || '00000000';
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

  // 3. Verify origin + chunk count + exact byte/char length, execute via single-use self-locking
  //    Trusted Types policy (never exposing createHTML/createScriptURL), and scrub staging memory.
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
      `var rules={createScript:function(input){if(locked||input!==code){throw new TypeError("Blocked unauthorized TrustedScript");}locked=true;return input;}};` +
      `var policy=null;` +
      `try{policy=window.trustedTypes.createPolicy(${JSON.stringify(
        `tt-${policySuffix}`,
      )},rules);}catch(_e1){` +
      `try{policy=window.trustedTypes.createPolicy("tt",rules);}catch(_e2){` +
      `policy=window.trustedTypes.createPolicy("default",rules);` +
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
