"use strict";

// TizenTube Standalone service

const express = require('express');
const app = express();
const PORT = 8100;
const PINNED_TIZENTUBE_VERSION = '1.15.2';
const ALLOWED_LOCAL_ORIGINS = new Set([
    `http://localhost:${PORT}`,
    `http://127.0.0.1:${PORT}`,
    'http://localhost:8099',
    'https://www.youtube.com',
    'https://youtube.com'
]);
const ALLOWED_PROXY_DOMAINS = [
    'youtube.com',
    'googlevideo.com',
    'gstatic.com',
    'google.com',
    'googleapis.com',
    'googleusercontent.com',
    'ggpht.com',
    'ytimg.com',
    'ajay.app'
];
const SAFE_QUERY_ARGS_RE = /^[A-Za-z0-9_=&%-]{0,512}$/;
let debuggerPollInterval = null;

function isAllowedProxyTarget(targetUrl) {
    try {
        const parsed = new URL.URL(targetUrl);
        if (parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        return ALLOWED_PROXY_DOMAINS.some(d => host === d || host.endsWith('.' + d));
    } catch (_) {
        return false;
    }
}

const fetch = require('node-fetch');
const cobaltSetup = require('./utils/cobaltSetup.js');
const startServer = require('./utils/cobaltProxyServer.js');
const URL = require('url');
const path = require('path');
const injector = require('./utils/injector.js');

app.use((req, res, next) => {
    const reqOrigin = req.headers.origin;
    if (reqOrigin && ALLOWED_LOCAL_ORIGINS.has(reqOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
    } else if (!reqOrigin) {
        res.setHeader('Access-Control-Allow-Origin', `http://localhost:${PORT}`);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, PATCH, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Range');
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }
    next();
});

app.get('/tizentube/getState', (req, res) => {
    const reqOrigin = req.headers.origin;
    if (reqOrigin && !ALLOWED_LOCAL_ORIGINS.has(reqOrigin)) {
        return res.status(403).json({ error: 'Forbidden origin' });
    }
    injector.canConnectToDaemon().then(r => {
        res.json(r);
    }).catch(() => {
        res.status(503).json({ canConnectToDaemon: false });
    });
});

app.get('/tizentube/debugger', (req, res) => {
    const reqOrigin = req.headers.origin;
    if (reqOrigin && !ALLOWED_LOCAL_ORIGINS.has(reqOrigin)) {
        return res.status(403).json({ error: 'Forbidden origin' });
    }
    const rawArgs = req.originalUrl.split('?')[1] || '';
    if (!SAFE_QUERY_ARGS_RE.test(rawArgs)) {
        return res.status(400).json({ error: 'Invalid query parameters' });
    }
    if (debuggerPollInterval) {
        return res.status(202).json({ status: 'already_polling' });
    }
    let attempts = 0;
    debuggerPollInterval = setInterval(() => {
        attempts++;
        if (attempts > 600) {
            clearInterval(debuggerPollInterval);
            debuggerPollInterval = null;
            return;
        }
        tizen.application.getAppsContext((appsContext) => {
            const packageId = tizen.application.getAppInfo().packageId;
            const runningApp = appsContext.find(a => a.appId === `${packageId}.TizenTubeStandalone`);
            if (!runningApp) {
                clearInterval(debuggerPollInterval);
                debuggerPollInterval = null;
                injector.startDebugger(rawArgs);
            }
        });
    }, 50);
    res.status(202).json({ status: 'scheduled' });
});

app.all('*', (req, res) => {
    const isCorsBypass = req.path.indexOf('/cors-bypass/') === 0;

    let targetUrl;
    if (isCorsBypass) {
        const rawTarget = req.url.substring('/cors-bypass/'.length);
        targetUrl = rawTarget.indexOf('https://') === 0
            ? rawTarget
            : rawTarget.indexOf('http://') === 0
                ? rawTarget.replace(/^http:\/\//i, 'https://')
                : `https://${rawTarget}`;
        if (!isAllowedProxyTarget(targetUrl)) {
            return res.status(403).send('Blocked disallowed proxy target');
        }
    } else {
        targetUrl = `https://www.youtube.com${req.url}`;
    }

    const headers = {};
    for (const key in req.headers) {
        if (Object.prototype.hasOwnProperty.call(req.headers, key)) {
            if (key === 'cookie') {
                headers[key] = req.headers[key]
                    .replace(/__LocalSecure-/g, '__Secure-')
                    .replace(/__LocalHost-/g, '__Host-');
                continue;
            }
            headers[key] = req.headers[key]
        }
    }

    try {
        const parsedUrl = URL.parse(targetUrl);
        headers['host'] = parsedUrl.host;
    } catch (e) {
        headers['host'] = isCorsBypass ? 'www.youtube.com' : 'www.youtube.com';
    }

    headers['origin'] = 'https://www.youtube.com';
    if (headers['referer']) {
        headers['referer'] = 'https://www.youtube.com/tv';
    }

    headers['accept-encoding'] = 'gzip, deflate';

    const hasBody = ['POST', 'PUT', 'PATCH'].indexOf(req.method) !== -1;
    const fetchOptions = {
        method: req.method,
        headers: headers,
        body: hasBody ? req : undefined,
        redirect: 'manual'
    };

    fetch(targetUrl, fetchOptions)
        .then((response) => {
            if (req.method === 'OPTIONS') {
                res.status(200);
            } else {
                res.status(response.status);
            }

            const headerKeys = response.headers.raw();
            for (const key in headerKeys) {
                if (Object.prototype.hasOwnProperty.call(headerKeys, key)) {
                    const lowerKey = key.toLowerCase();
                    const skipHeaders = ['content-encoding', 'content-length', 'transfer-encoding', 'content-security-policy', 'alt-svc'];
                    if (isCorsBypass) skipHeaders.push('access-control-allow-origin');

                    if (skipHeaders.indexOf(lowerKey) !== -1) continue;

                    const value = response.headers.get(key);
                    if (lowerKey === 'set-cookie') {
                        const rawCookies = headerKeys[key];
                        if (Array.isArray(rawCookies)) {
                            const modifiedCookies = rawCookies.map(cookieStr => {
                                return cookieStr
                                    .replace(/^__Secure-/i, '__LocalSecure-')
                                    .replace(/^__Host-/i, '__LocalHost-')
                                    .replace(/Domain=[^;]+/i, 'Domain=localhost')
                                    .replace(/;\s*Secure/i, '')
                                    .replace(/;\s*SameSite=None/i, '')
                                    .replace(/;\s*;/g, ';')
                                    .replace(/;\s*$/, '');
                            });
                            res.setHeader('Set-Cookie', modifiedCookies);
                            continue;
                        }
                    }

                    res.setHeader(key, value);
                }
            }

            const reqOrigin = req.headers.origin;
            if (reqOrigin && ALLOWED_LOCAL_ORIGINS.has(reqOrigin)) {
                res.setHeader('Access-Control-Allow-Origin', reqOrigin);
            } else {
                res.setHeader('Access-Control-Allow-Origin', `http://localhost:${PORT}`);
            }

            const contentType = response.headers.get('content-type') || '';

            if (contentType.indexOf('text/html') !== -1 ||
                contentType.indexOf('application/json') !== -1 ||
                contentType.indexOf('javascript') !== -1 ||
                contentType.indexOf('text/css') !== -1) {

                return response.text().then((text) => {
                    if (req.url.indexOf('/tv') === 0 && req.url.indexOf('/tv_config') === -1) {
                        // Insert the pinned userscript for TizenTube
                        text += `<script src="https://cdn.jsdelivr.net/npm/@foxreis/tizentube@${PINNED_TIZENTUBE_VERSION}/dist/userScript.js"></script>`;
                    }

                    const proxyPrefix = `http://localhost:${PORT}/cors-bypass/`;

                    // Rewrite rules for replacing URLs so CORS and presumably YT is happy.
                    text = text.replace(/https:\/\/([a-zA-Z0-9-.]+)\.googlevideo\.com/g, `${proxyPrefix}https://$1.googlevideo.com`);
                    text = text.replace(/https:\\\/\\\/([a-zA-Z0-9-.]+)\.googlevideo\.com/g, `http:\\\/\\\/localhost:${PORT}\\\/cors-bypass\\\/https:\\\/\\\/$1.googlevideo.com`);
                    text = text.replace(/"\/\/([a-zA-Z0-9-.]+)\.googlevideo\.com/g, `"${proxyPrefix}https://$1.googlevideo.com`);

                    text = text.replace(/https:\/\/www\.gstatic\.com/g, `${proxyPrefix}https://www.gstatic.com`);
                    text = text.replace(/http:\/\/www\.gstatic\.com/g, `${proxyPrefix}https://www.gstatic.com`);
                    text = text.replace(/"\/\/www\.gstatic\.com/g, `"${proxyPrefix}https://www.gstatic.com`);
                    text = text.replace(/\(\/\/www\.gstatic\.com/g, `(${proxyPrefix}https://www.gstatic.com`);

                    text = text.replace(/https:\/\/yt3\.ggpht\.com/g, `${proxyPrefix}https://yt3.ggpht.com`);

                    text = text.replace(/https:\/\/clients1\.google\.com/g, `${proxyPrefix}https://clients1.google.com`);
                    text = text.replace(/http:\/\/clients1\.google\.com/g, `${proxyPrefix}https://clients1.google.com`);
                    text = text.replace(/"\/\/clients1\.google\.com/g, `"${proxyPrefix}https://clients1.google.com`);

                    text = text.replace('Set(["www.youtube.com","accounts.google.com"]);', 'Set(["www.youtube.com", "accounts.google.com", "localhost"]);');
                    text = text.replace(/:document\.location\.toString\(\)/g, `:document.location.toString().replace("http://localhost:${PORT}", "https://www.youtube.com")`);
                    text = text.replace(/euri:[^,]+,/g, `euri:document.location.toString().replace("http://localhost:${PORT}", "https://www.youtube.com"),`);
                    text = text.replace(/https:\/\/s\.youtube\.com/g, `${proxyPrefix}https://s.youtube.com`);
                    text = text.replace(/redirector.googlevideo.com/g, `${proxyPrefix}https://redirector.googlevideo.com`);
                    text = text.replace(/this.scheme="https"/, 'this.scheme="http"');
                    text = text.replace(/https\:\/\/jnn-pa.googleapis.com/g, `${proxyPrefix}https://jnn-pa.googleapis.com`);
                    text = text.replace(/https:\/\/yt3\.googleusercontent\.com/g, `${proxyPrefix}https://yt3.googleusercontent.com`);
                    text = text.replace(/"\/\/yt3\.googleusercontent\.com/g, `"${proxyPrefix}https://yt3.googleusercontent.com`);

                    // In order to fix history not working
                    text = text.replace(/=window\.location\.href;/, `=window.location.href.replace("http://localhost:${PORT}", "https://www.youtube.com");`);
                    text = text.replace(/=document\.location\.href/, `=document.location.href.replace("http://localhost:${PORT}", "https://www.youtube.com")`);

                    res.send(text);
                });
            } else {
                if (response.body) {
                    response.body.pipe(res);
                } else {
                    res.end();
                }
            }
        })
        .catch((error) => {
            console.error(`Proxy Error for [${targetUrl}]: ${error}`);
            console.error(error.stack)
            if (!res.headersSent) {
                res.status(500).send('Proxy Connection Broken');
            }
        });
});

app.listen(PORT, '127.0.0.1');


if (cobaltSetup()) {
    startServer();
} else {
    // Start the DIAL server
    global.isTizenTube = true;
    require(path.join(__dirname, '../../../dist/service.js'));
}

// To avoid issues on newer versions of Tizen.
module.exports = {
    onStart: () => {},
    onRequest: () => {},
    onStop: () => {}
};