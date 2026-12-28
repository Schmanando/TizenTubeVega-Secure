import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const builtScriptPath = path.join(rootDir, 'dist', 'userScript.js');
const outputTsPath = path.join(rootDir, 'vega-app', 'src', 'tizenTubeScript.ts');
const versionPath = path.join(rootDir, 'vega-app', 'tizentube.version');
const rootPkgPath = path.join(rootDir, 'package.json');

const scriptContent = fs.readFileSync(builtScriptPath, 'utf8');
if (!scriptContent || scriptContent.length < 1000) {
  throw new Error('Built userScript.js appears empty or truncated');
}

for (const forbiddenSink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
  if (scriptContent.includes(forbiddenSink)) {
    throw new Error(`Security gate failed: forbidden DOM XSS sink "${forbiddenSink}" found in built userScript.js`);
  }
}

const sha256 = crypto.createHash('sha256').update(scriptContent, 'utf8').digest('hex');
const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
const version = String(rootPkg.version || '1.15.2').trim();

const tsOutput = `// Auto-generated from local audited mods/ source.
// Version: ${version} | SHA-256: ${sha256}
export const TIZENTUBE_SCRIPT_SHA256 = '${sha256}';
export const TIZENTUBE_SCRIPT: string = ${JSON.stringify(scriptContent)};
`;

fs.writeFileSync(outputTsPath, tsOutput, 'utf8');
fs.writeFileSync(versionPath, `${version}\n`, 'utf8');
console.log(`Synced userScript.js (${scriptContent.length} bytes, sha256=${sha256}) -> vega-app/src/tizenTubeScript.ts`);
