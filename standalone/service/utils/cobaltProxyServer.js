"use strict";

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const ogHttps = require('https');
const https = require('./https.js');
const net = require('net');
const tls = require('tls');
const forge = require('node-forge');
const url = require('url');

const proxyPort = 8101;
const PINNED_TIZENTUBE_VERSION = '1.15.2';

function isLoopbackAddress(address) {
    if (!address || typeof address !== 'string') return false;
    return (
        address === '127.0.0.1' ||
        address === '::1' ||
        /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(address) ||
        /^::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/i.test(address)
    );
}

function isSafeExternalHostname(hostname) {
    if (!hostname || typeof hostname !== 'string' || hostname.length > 253) return false;
    const lower = hostname.toLowerCase();
    if (
        lower === 'localhost' ||
        lower.endsWith('.localhost') ||
        lower.endsWith('.local') ||
        /^127\./.test(lower) ||
        /^10\./.test(lower) ||
        /^192\.168\./.test(lower) ||
        /^169\.254\./.test(lower) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(lower) ||
        /^0\./.test(lower) ||
        lower.includes(':')
    ) {
        return false;
    }
    return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(lower);
}

function startServer() {
    const caCertificate = forge.pki.certificateFromPem(
        fs.readFileSync('/home/owner/share/tizentube-ca.crt', 'utf8')
    );

    const caPrivateKey = forge.pki.privateKeyFromPem(
        fs.readFileSync('/home/owner/share/tizentube-ca.key', 'utf8')
    );

    function createHostCertificate(hostname) {
        const keys = forge.pki.rsa.generateKeyPair(2048);
        const certificate = forge.pki.createCertificate();

        const serialBytes = crypto.randomBytes(16);
        serialBytes[0] = (serialBytes[0] & 0x7f) || 1;
        certificate.publicKey = keys.publicKey;
        certificate.serialNumber = serialBytes.toString('hex');
        certificate.validity.notBefore = new Date();
        certificate.validity.notAfter = new Date();
        certificate.validity.notAfter = new Date(
            certificate.validity.notBefore.getTime() + 397 * 24 * 60 * 60 * 1000
        );

        certificate.setSubject([{ name: 'commonName', value: hostname }]);
        certificate.setIssuer(caCertificate.subject.attributes);
        certificate.setExtensions([
            { name: 'basicConstraints', cA: false, critical: true },
            {
                name: 'keyUsage',
                digitalSignature: true,
                keyEncipherment: true,
                critical: true
            },
            { name: 'extKeyUsage', serverAuth: true },
            {
                name: 'subjectAltName',
                altNames: [{ type: 2, value: hostname }]
            },
            { name: 'subjectKeyIdentifier' },
            {
                name: 'authorityKeyIdentifier',
                keyIdentifier: caCertificate.generateSubjectKeyIdentifier().getBytes()
            }
        ]);

        certificate.sign(caPrivateKey, forge.md.sha256.create());

        return {
            key: forge.pki.privateKeyToPem(keys.privateKey),
            cert: forge.pki.certificateToPem(certificate) + forge.pki.certificateToPem(caCertificate)
        };
    }

    function tunnel(hostname, port, clientSocket, initialData) {
        const targetSocket = net.connect(port, hostname, () => {
            clientSocket.write(
                'HTTP/1.1 200 Connection Established\r\n\r\n'
            );

            if (initialData.length) {
                targetSocket.write(initialData);
            }

            clientSocket.pipe(targetSocket);
            targetSocket.pipe(clientSocket);
        });

        targetSocket.on('error', () => clientSocket.destroy());
        clientSocket.on('error', () => targetSocket.destroy());
    }

    const ytCertWWW = createHostCertificate('www.youtube.com');
    const ytCert = createHostCertificate('youtube.com');

    function mitm(hostname, port, clientSocket, initialData) {
        clientSocket.write(
            'HTTP/1.1 200 Connection Established\r\n\r\n'
        );

        const tlsServer = new tls.Server(
            hostname === 'www.youtube.com' ? ytCertWWW : ytCert
        );

        tlsServer.on('secureConnection', clientTlsSocket => {
            const httpServer = http.createServer(
                (request, response) => {
                    const isTvPath =
                        request.url === '/tv' ||
                        request.url.startsWith('/tv?');

                    const reqHeaders = Object.assign({}, request.headers);

                    if (isTvPath) reqHeaders['accept-encoding'] = 'identity';

                    const httpsModule = parseInt(process.version.split('.')[0].replace('v', '')) >= 13 ? ogHttps : https;

                    const targetRequest = httpsModule.request({
                        hostname,
                        port,
                        method: request.method,
                        path: request.url,
                        headers: reqHeaders,
                        servername: hostname,
                        rejectUnauthorized: true,
                        maxHeaderSize: 1024 * 1024
                    }, targetResponse => {
                        const headers = Object.assign({}, targetResponse.headers);

                        if (!isTvPath) {
                            response.writeHead(
                                targetResponse.statusCode,
                                headers
                            );

                            return targetResponse.pipe(response);
                        }

                        delete headers['content-security-policy'];
                        delete headers['content-security-policy-report-only'];
                        headers['content-security-policy'] = [
                            "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
                            'img-src * https://dearrow-thumb.ajay.app data: blob:',
                            'media-src * data: blob:',
                            "script-src * https://cdn.jsdelivr.net https://sponsor.ajay.app data: blob: 'unsafe-inline' 'unsafe-eval'",
                            "style-src * data: blob: 'unsafe-inline'",
                            'connect-src * https://cdn.jsdelivr.net https://sponsor.ajay.app https://dearrow-thumb.ajay.app',
                            'font-src * data:'
                        ].join('; ');

                        const chunks = [];

                        targetResponse.on('data', chunk => chunks.push(chunk));

                        targetResponse.on('end', () => {
                            let body = Buffer.concat(chunks).toString('utf8');

                            delete headers['content-length'];
                            delete headers['transfer-encoding'];
                            delete headers['content-encoding'];
                            delete headers['connection'];

                            body = body.replace(
                                /<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy(?:-Report-Only)?["'][^>]*>/gi,
                                ''
                            );

                            body = body.replace('</body>', `<script src="https://cdn.jsdelivr.net/npm/@foxreis/tizentube@${PINNED_TIZENTUBE_VERSION}/dist/userScript.js"></script></body>`);

                            headers['content-length'] = Buffer.byteLength(body, 'utf8');
                            headers['connection'] = 'close';
                            headers['content-encoding'] = 'identity';

                            response.writeHead(
                                targetResponse.statusCode,
                                headers
                            );

                            response.end(body);
                        });
                    });

                    targetRequest.on('error', error => {
                        response.destroy();
                    });

                    request.pipe(targetRequest);
                }
            );

            httpServer.emit('connection', clientTlsSocket);
        });

        tlsServer.on('tlsClientError', () => {
            clientSocket.destroy();
        });

        if (initialData && initialData.length) {
            clientSocket.unshift(initialData);
        }

        tlsServer.emit('connection', clientSocket);
    }

    const proxyServer = http.createServer((request, response) => {
        if (!isLoopbackAddress(request.socket && request.socket.remoteAddress)) {
            response.destroy();
            return;
        }
        const targetUrl = url.parse(request.url);
        const targetPort = Number(targetUrl.port || 80);
        if (!isSafeExternalHostname(targetUrl.hostname) || (targetPort !== 80 && targetPort !== 443)) {
            response.writeHead(403, { 'Content-Type': 'text/plain' });
            response.end('Forbidden proxy target');
            return;
        }

        const targetRequest = http.request({
            hostname: targetUrl.hostname,
            port: targetPort,
            method: request.method,
            path: (targetUrl.pathname || '/') + (targetUrl.search || ''),
            headers: request.headers
        }, targetResponse => {
            response.writeHead(
                targetResponse.statusCode,
                targetResponse.headers
            );

            targetResponse.pipe(response);
        });

        targetRequest.on('error', () => response.destroy());
        request.pipe(targetRequest);
    });

    proxyServer.on('connection', socket => {
        if (!isLoopbackAddress(socket.remoteAddress)) {
            socket.destroy();
        }
    });

    proxyServer.on('connect', (request, clientSocket, initialData) => {
        if (!isLoopbackAddress(clientSocket.remoteAddress)) {
            clientSocket.destroy();
            return;
        }
        const reqUrl = String(request.url || '').split(':');
        const hostname = (reqUrl[0] || '').toLowerCase();
        const port = Number(reqUrl[1] || 443);

        if (port !== 443 || !isSafeExternalHostname(hostname)) {
            clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            clientSocket.destroy();
            return;
        }

        if (hostname !== 'youtube.com' && !hostname.endsWith('.youtube.com')) {
            return tunnel(
                hostname,
                port,
                clientSocket,
                initialData
            );
        }

        mitm(
            hostname,
            port,
            clientSocket,
            initialData
        );
    });

    proxyServer.listen(proxyPort, '0.0.0.0');
}

module.exports = startServer;