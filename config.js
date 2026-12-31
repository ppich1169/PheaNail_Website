// Site-wide switches. Loaded before every other script.

// Accounts on/off.
//   false: demo mode. No sign-in, sign-up, profile or password screens, and every
//          feature works without logging in. Likes and the chosen salon last only
//          until the browser tab is closed.
//   true:  accounts are back, exactly as before.
const ACCOUNTS_ENABLED = false;

// Lets styles.css show or hide account-only parts before the page first paints.
document.documentElement.classList.toggle('accounts-off', !ACCOUNTS_ENABLED);

// Demo mode's short-term memory, so likes and the salon survive moving between pages.
const demoStore = {
    get(key) {
        try { return JSON.parse(sessionStorage.getItem('demo_' + key)); } catch (e) { return null; }
    },
    set(key, value) {
        try { sessionStorage.setItem('demo_' + key, JSON.stringify(value)); } catch (e) {}
    }
};
