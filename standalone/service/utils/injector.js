// The TizenBrew-way of TizenTube. Uses CDP and SDB to inject the userscript.

const adbhost = require('adbhost');
const CDP = require('chrome-remote-interface');
const fetch = require('node-fetch');

const PINNED_TIZENTUBE_VERSION = '1.15.2';
const SAFE_QUERY_ARGS_RE = /^[A-Za-z0-9_=&%-]{0,512}$/;

var isConnecting = false;
const isTizen3 = tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version').startsWith('3.0');

function sanitizeArgs(args) {
    if (typeof args !== 'string' || !SAFE_QUERY_ARGS_RE.test(args)) {
        return '';
    }
    return args;
}

function connectToDebugger(host, port, args, attempt = 0) {
    if (!Number.isInteger(port) || port <= 0 || port > 65535 || attempt > 100) {
        isConnecting = false;
        return;
    }
    const safeArgs = sanitizeArgs(args);
    fetch(`http://${host}:${port}`).then(_ => {
        CDP({ host, port, local: true }, client => {
            isConnecting = false;
            client.Runtime.enable();
            client.Page.enable();

            client.on('Runtime.executionContextCreated', m => {
                fetch(`https://cdn.jsdelivr.net/npm/@foxreis/tizentube@${PINNED_TIZENTUBE_VERSION}/dist/userScript.js`).then(res => {
                    if (!res.ok) throw new Error('CDN HTTP ' + res.status);
                    return res.text();
                }).then(modFile => {
                    client.Runtime.evaluate({ expression: modFile, contextId: m.context.id });
                }).catch(_e => {
                    client.Runtime.evaluate({ expression: 'console.error("Failed to load TizenTube script from CDN.")', contextId: m.context.id });
                });
            });

            client.Page.navigate({ url: `https://youtube.com/tv?additionalDataUrl=http%3A%2F%2Flocalhost%3A8085%2Fdial%2Fapps%2FYouTube${safeArgs ? `&${safeArgs}` : ''}` });

            client.Page.setBypassCSP({ enabled: true });
        });
    }).catch(_e => {
        return setTimeout(() => connectToDebugger(host, port, safeArgs, attempt + 1), 100);
    });
}

function canConnectToDaemon(attempt = 0) {
    return fetch('http://127.0.0.1:8001/api/v2/').then(res => res.json())
        .then(json => {
            return { canConnectToDaemon: (json.device.developerIP === '127.0.0.1' || json.device.developerIP === '1.0.0.127') && json.device.developerMode === '1', ip: json.device.ip, isConnecting };
        }).catch(_e => {
            if (attempt >= 5) {
                return { canConnectToDaemon: false, ip: '127.0.0.1', isConnecting: false };
            }
            return new Promise(resolve => setTimeout(() => resolve(canConnectToDaemon(attempt + 1)), 200));
        });
}

function startDebugger(args) {
    const safeArgs = sanitizeArgs(args);
    return canConnectToDaemon().then(res => {
        if (!res.canConnectToDaemon) return false;
        const packageId = tizen.application.getAppInfo().packageId;
        if (!/^[A-Za-z0-9._-]+$/.test(packageId)) {
            return false;
        }
        const client = adbhost.createConnection({ host: '127.0.0.1', port: 26101 });

        client._stream.on('connect', () => {
            isConnecting = true;
            const shellCmd = client.createStream(`shell:0 debug ${packageId}.TizenTubeStandalone${isTizen3 ? ' 0' : ''}`);
            shellCmd.on('data', (data) => {
                const dataString = data.toString();
                if (dataString.includes('debug')) {
                    const port = Number(dataString.substr(dataString.indexOf(':') + 1, 6).replace(' ', ''));
                    connectToDebugger(res.ip, port, safeArgs);
                    setTimeout(() => client._stream.end(), 1000);
                }
            });
        });

        return true;
    });
}

module.exports = {
    startDebugger,
    canConnectToDaemon
};