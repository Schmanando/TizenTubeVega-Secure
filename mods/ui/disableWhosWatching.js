import { configChangeEmitter, configRead } from '../config.js';

configChangeEmitter.addEventListener('configChange', (event) => {
    const { key, value } = event.detail;
    if (key === 'enableWhoIsWatchingMenu') {
        disableWhosWatching(value);
    }
});

let interval;

function disableWhosWatching(value) {
    try {
        const rawRecurring = localStorage.getItem('yt.leanback.default::recurring_actions');
        if (!rawRecurring) {
            if (interval) clearInterval(interval);
            return;
        }
        const LeanbackRecurringActions = JSON.parse(rawRecurring);
        if (!LeanbackRecurringActions?.data?.data) {
            return;
        }
        const actionsData = LeanbackRecurringActions.data.data;
        const shouldPermanentlyEnable = configRead('permanentlyEnableWhoIsWatchingMenu');
        const date = new Date();
        if (!value) {
            // Setting it after 7 days should be enough, as it'll get executed every time the app launches.
            date.setDate(date.getDate() + 7);
            if (actionsData["startup-screen-account-selector-with-guest"]) {
                actionsData["startup-screen-account-selector-with-guest"].lastFired = date.getTime();
            }
            if (actionsData.whos_watching_fullscreen_zero_accounts) {
                actionsData.whos_watching_fullscreen_zero_accounts.lastFired = date.getTime();
            }
            if (actionsData["startup-screen-signed-out-welcome-back"]) {
                actionsData["startup-screen-signed-out-welcome-back"].lastFired = date.getTime();
            }
            localStorage.setItem('yt.leanback.default::recurring_actions', JSON.stringify(LeanbackRecurringActions));
        } else {
            // Do nothing if the last fired action is less than 2 hours ago.
            const lastFired = actionsData["startup-screen-account-selector-with-guest"]?.lastFired;
            if (lastFired && date.getTime() - lastFired > 0 && date.getTime() - lastFired < 2 * 60 * 60 * 1000
                && !shouldPermanentlyEnable) {
                return;
            }
            function setActions() {
                if (actionsData["startup-screen-account-selector-with-guest"]) {
                    actionsData["startup-screen-account-selector-with-guest"].lastFired = date.getTime();
                }
                if (actionsData.whos_watching_fullscreen_zero_accounts) {
                    actionsData.whos_watching_fullscreen_zero_accounts.lastFired = date.getTime();
                }
                if (actionsData["startup-screen-signed-out-welcome-back"]) {
                    actionsData["startup-screen-signed-out-welcome-back"].lastFired = date.getTime();
                }
                localStorage.setItem('yt.leanback.default::recurring_actions', JSON.stringify(LeanbackRecurringActions));
            }
            setActions();
            if (shouldPermanentlyEnable) {
                date.setDate(date.getDate() - 7);
                setActions();
                if (interval) clearInterval(interval);
                interval = setInterval(setActions, 60 * 1000);
            } else if (interval) clearInterval(interval);
        }
    } catch (err) {
        console.warn('disableWhosWatching skipped:', err);
    }
}

disableWhosWatching(configRead('enableWhoIsWatchingMenu'));