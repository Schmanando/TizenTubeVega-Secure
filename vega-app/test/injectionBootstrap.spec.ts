import {
  buildCodecProbeStatement,
  buildInjectionStatements,
} from '../src/injectionBootstrap';

describe('injectionBootstrap security checks', () => {
  it('builds a MediaSource.isTypeSupported probe for all 5 diagnostic codecs', () => {
    const probe = buildCodecProbeStatement();
    expect(probe).toContain('avc1.4d401f');
    expect(probe).toContain('vp9');
    expect(probe).toContain('av01.0.05M.08');
    expect(probe).toContain('mp4a.40.2');
    expect(probe).toContain('opus');
    expect(probe).toContain('[TT-CodecProbe]');
  });

  it('splits large scripts into bounded chunks with randomized staging key and cleanup', () => {
    const sampleScript = 'window.__ranTestPayload = 42;';
    const statements = buildInjectionStatements(sampleScript, 10, 'deadbeefcafe1234');

    // 1 init + 3 chunks (29 chars / 10) + 1 finalize = 5 statements
    expect(statements).toHaveLength(5);
    expect(statements[0]).toContain('__tt_buf_deadbeefcafe1234');
    expect(statements[0]).toContain('enumerable:false');

    const finalStatement = statements[statements.length - 1];
    expect(finalStatement).toContain('delete window[k]');
    expect(finalStatement).toContain('Blocked unauthorized TrustedScript');
  });

  it('executes payload once on valid HTTPS YouTube host, locks Trusted Types policy, and cleans up buffer', () => {
    const payload = 'globalThis.__testExecutedCount = (globalThis.__testExecutedCount || 0) + 1;';
    const statements = buildInjectionStatements(payload, 15, 'abcdef0123456789');

    let capturedPolicyRules: {createScript: (s: string) => string} | null = null;
    const fakeWindow: Record<string, any> = {
      trustedTypes: {
        createPolicy: (_name: string, rules: {createScript: (s: string) => string}) => {
          capturedPolicyRules = rules;
          return {
            createScript: (input: string) => rules.createScript(input),
          };
        },
      },
    };
    const fakeLocation = {
      protocol: 'https:',
      hostname: 'www.youtube.com',
    };

    (globalThis as any).__testExecutedCount = 0;

    for (const stmt of statements) {
      // eslint-disable-next-line no-new-func
      const fn = new Function('window', 'location', stmt);
      fn(fakeWindow, fakeLocation);
    }

    expect((globalThis as any).__testExecutedCount).toBe(1);
    expect(fakeWindow.__ttDone).toBe(true);
    expect(fakeWindow.__tt_buf_abcdef0123456789).toBeUndefined();

    // Verify single-use self-locking Trusted Types policy rejects any subsequent reuse!
    expect(capturedPolicyRules).not.toBeNull();
    expect(() => capturedPolicyRules!.createScript('alert(1)')).toThrow(TypeError);
    expect(() => capturedPolicyRules!.createScript(payload)).toThrow(TypeError);

    delete (globalThis as any).__testExecutedCount;
  });

  it('refuses execution and cleans up buffer on non-YouTube host', () => {
    const payload = 'globalThis.__shouldNotRun = true;';
    const statements = buildInjectionStatements(payload, 20, '1122334455667788');

    const fakeWindow: Record<string, any> = {};
    const fakeLocation = {
      protocol: 'https:',
      hostname: 'accounts.google.com',
    };

    for (const stmt of statements) {
      // eslint-disable-next-line no-new-func
      const fn = new Function('window', 'location', stmt);
      fn(fakeWindow, fakeLocation);
    }

    expect((globalThis as any).__shouldNotRun).toBeUndefined();
    expect(fakeWindow.__ttDone).toBeUndefined();
    expect(fakeWindow.__tt_buf_1122334455667788).toBeUndefined();
  });
});
