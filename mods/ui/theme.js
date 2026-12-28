import { configRead } from '../config.js';

const style = document.createElement('style');
style.id = 'tizentube-theme-style';
const THEME_START = '/*__tt_theme_start__*/';
const THEME_END = '/*__tt_theme_end__*/';

function sanitizeCssColor(value, fallback) {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
        return trimmed;
    }
    if (/^(?:rgb|rgba|hsl|hsla)\(\s*[0-9]{1,3}%?\s*(?:,\s*[0-9.]{1,6}%?\s*){2,3}\)$/.test(trimmed)) {
        return trimmed;
    }
    if (/^[a-zA-Z]{3,20}$/.test(trimmed)) {
        return trimmed;
    }
    return fallback;
}

function updateStyle() {
    const focusColor = sanitizeCssColor(configRead('focusContainerColor'), '#0f0f0f');
    const routeColor = sanitizeCssColor(configRead('routeColor'), '#0f0f0f');
    const cssBlock = `${THEME_START}
    ytlr-guide-response yt-focus-container {
        background-color: ${focusColor};
    }

    #container {
        background-color: ${routeColor} !important;
    }
${THEME_END}`;

    const existingStyle = document.querySelector('style[nonce]');
    if (existingStyle) {
        const current = existingStyle.textContent || '';
        const startIdx = current.indexOf(THEME_START);
        const endIdx = current.indexOf(THEME_END);
        if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
            existingStyle.textContent =
                current.slice(0, startIdx) + cssBlock + current.slice(endIdx + THEME_END.length);
        } else {
            existingStyle.textContent = current + '\n' + cssBlock;
        }
    } else {
        if (!style.isConnected && document.head) {
            document.head.appendChild(style);
        }
        style.textContent = cssBlock;
    }
}

if (document.head) {
    document.head.appendChild(style);
}
updateStyle();
export default updateStyle;