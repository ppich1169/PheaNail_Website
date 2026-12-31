// ------------------------------------------------
// SUPABASE INITIALIZATION
// ------------------------------------------------

// Replace with your Supabase project's URL and anon key
const SUPABASE_URL = 'https://rgpulmdddddiqghywjru.supabase.co';
const SUPABASE_KEY = 'sb_publishable_KyeelcK5jHgrRJENADF99A_Pimquomh';

// IMPORTANT: this assumes supabase-js is loaded globally (window.supabase)
// Use a unique client variable name to avoid clashing with the global `supabase` UMD export
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ------------------------------------------------
// Handle email confirmation link from confirmation email
// ------------------------------------------------
async function handleEmailConfirmation() {
    if (!ACCOUNTS_ENABLED) return;
    const hash = window.location.hash.substring(1);
    const params = new URLSearchParams(hash);

    // Check for confirmation_token (custom template) - using verifyOtp approach
    const confirmationToken = params.get('confirmation_token');
    const type = params.get('type');

    if (confirmationToken && type) {
        try {
            const { data, error } = await supabaseClient.auth.verifyOtp({
                token_hash: confirmationToken,
                type: type === 'recovery' ? 'email' : type
            });

            if (error) {
                console.error('[Email Confirm] Error verifying OTP:', error.message);
                alert('Error confirming email. Please try again or contact support.');
            } else {
                // Clear the hash from URL
                window.history.replaceState({}, document.title, window.location.pathname);
            }
        } catch (err) {
            console.error('[Email Confirm] Unexpected error:', err);
        }
    }
}
// ------------------------------------------------


// ------------------------------------------------
// SUPABASE AUTH & DATA FUNCTIONS
// ------------------------------------------------

/**
 * Signs up a new user and creates their profile.
 * @param {string} email
 * @param {string} password
 * @param {string} name
 * @param {string} phone
 * @param {string} preferredSalon - Optional salon name
 * @returns {Promise<object>} The user object or an error.
 */
async function signUp(email, password, name, phone, preferredSalon = null) {
    const { data: { user }, error } = await supabaseClient.auth.signUp({
        email,
        password,
        options: {
            data: {
                name,
                phone,
            }
        }
    });

    if (error) {
        console.error('Error signing up:', error.message);
        return { error };
    }

    // Store signup data in localStorage - we'll update profile when user authenticates
    if (user) {
        localStorage.setItem('pendingProfileUpdate', JSON.stringify({
            userId: user.id,
            name: name || '',
            phone: phone || '',
            preferred_salon: preferredSalon || null
        }));
    }

    return { user };
}

/**
 * Signs in an existing user.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<object>} The user session object or an error.
 */
async function signIn(email, password) {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
        email,
        password,
    });

    if (error) {
        console.error('Error signing in:', error.message);
        return { error };
    }
    return data;
}

/**
 * Signs out the current user.
 */
async function signOut() {
    const { error } = await supabaseClient.auth.signOut();
    if (error) {
        console.error('Error signing out:', error.message);
    }
}

/**
 * Gets the current authenticated user.
 * @returns {Promise<object|null>} The user object or null.
 */
async function getCurrentUser() {
    if (!ACCOUNTS_ENABLED) return null; // ignores sessions left over from before the pause
    const { data: { user } } = await supabaseClient.auth.getUser();
    return user;
}

/**
 * Gets the profile for the current authenticated user.
 * @returns {Promise<object|null>} The user profile object or null.
 */
async function getCurrentUserProfile() {
    const user = await getCurrentUser();
    if (!user) return null;

    const { data, error } = await supabaseClient
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();

    if (error) {
        console.error('Error fetching profile:', error.message);
        return null;
    }
    return data;
}

/**
 * Updates the current user's profile.
 * @param {object} updates - An object with the fields to update.
 * @returns {Promise<object>} The updated profile data or an error.
 */
async function updateUserProfile(updates) {
    const user = await getCurrentUser();
    if (!user) return { error: { message: 'No user logged in.' } };

    const { data, error } = await supabaseClient
        .from('profiles')
        .update(updates)
        .eq('id', user.id)
        .select()
        .single();

    if (error) {
        console.error('Error updating profile:', error.message);
    }
    return { data, error };
}

/**
 * Updates the account info display with user profile data.
 * @param {object} profile - The user profile object or null
 * @param {object} user - The user object or null
 */
function updateAccountInfo(profile, user, likedCountOverride = null) {
    const nameEl = document.getElementById('account-name');
    const emailEl = document.getElementById('account-email');
    const phoneEl = document.getElementById('account-phone');
    const likedCountEl = document.getElementById('account-liked-count');

    if (user && profile) {
        nameEl.textContent = profile.name || 'N/A';
        emailEl.textContent = user.email || 'N/A';
        phoneEl.textContent = profile.phone || 'N/A';
        const likedCount = likedCountOverride !== null && likedCountOverride !== undefined
            ? likedCountOverride
            : profile.liked_colors?.length || 0;
        likedCountEl.textContent = `${likedCount} ${likedCount === 1 ? 'color' : 'colors'}`;
    } else {
        nameEl.textContent = 'User Name';
        emailEl.textContent = 'user@example.com';
        phoneEl.textContent = '(555) 123-4567';
        likedCountEl.textContent = '0 colors';
    }
}

// ------------------------------------------------
// ANALYTICS HELPERS (NEW TABLES)
// ------------------------------------------------

const brandCache = new Map();
const polishCache = new Map();
let cachedUserLikesCount = null;

const analyticsSessionId = (() => {
    try {
        const existing = localStorage.getItem('analytics_session_id');
        if (existing) return existing;
        const canGenerateUuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function';
        const fresh = canGenerateUuid ? crypto.randomUUID() : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        localStorage.setItem('analytics_session_id', fresh);
        return fresh;
    } catch (err) {
        console.warn('Could not persist analytics session id:', err?.message || err);
        return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }
})();

let lastSearchLog = { term: '', source: '', at: 0 };

function normalizeHex(hex) {
    if (!hex) return null;
    const trimmed = hex.trim();
    if (!trimmed) return null;
    return trimmed.startsWith('#') ? trimmed.toUpperCase() : `#${trimmed.toUpperCase()}`;
}

function getHueBucketFromHex(hex) {
    const normalized = normalizeHex(hex) || '#000000';
    const hsl = hexToHsl(normalized);
    const hue = hsl.h;
    const light = hsl.l;

    if (light < 18) return 'black';
    if ((hue >= 350 && hue <= 360) || (hue >= 0 && hue < 15)) return 'red';
    if (hue >= 15 && hue < 50) return 'orange';
    if (hue >= 50 && hue < 70) return 'yellow';
    if (hue >= 70 && hue < 170) return 'green';
    if (hue >= 170 && hue < 220) return 'blue';
    if (hue >= 220 && hue < 255) return 'purple';
    if (hue >= 255 && hue < 310) return 'purple';
    if (hue >= 310 && hue < 350) return 'pink';
    return 'neutral';
}

async function logEvent(eventName, properties = {}, userIdOverride = null) {
    try {
        const user = userIdOverride ? { id: userIdOverride } : await getCurrentUser();
        const { data, error } = await supabaseClient.from('events').insert({
            user_id: user ? user.id : null,
            event_name: eventName,
            properties: properties || {},
            session_id: analyticsSessionId,
            platform: 'web'
        });
        if (!error) {
            console.log('[Analytics] Event inserted', { event: eventName, user_id: user?.id || null });
        }
    } catch (err) {
        console.warn('logEvent failed:', err?.message || err);
    }
}

async function ensureBrand(brandName) {
    if (!brandName) return null;
    if (brandCache.has(brandName)) return brandCache.get(brandName);
    try {
        const { data, error } = await supabaseClient
            .from('brands')
            .upsert({ name: brandName }, { onConflict: 'name' })
            .select('id')
            .single();
        if (error) {
            console.warn('ensureBrand failed:', error.message);
            return null;
        }
        console.log('[Analytics] Brand upserted', { name: brandName, id: data.id });
        brandCache.set(brandName, data.id);
        return data.id;
    } catch (err) {
        console.warn('ensureBrand error:', err?.message || err);
        return null;
    }
}

async function ensurePolishRecord(color) {
    if (!color) return null;
    const cacheKey = `${color.brand || 'unknown'}::${color.name || 'unknown'}::${color.hexcode || color.hex || ''}`;
    if (polishCache.has(cacheKey)) return polishCache.get(cacheKey);

    const hex = normalizeHex(color.hexcode || color.hex || '#000000');
    const hsl = hexToHsl(hex || '#000000');
    const polishPayload = {
        brand_id: await ensureBrand(color.brand || 'Unknown'),
        name: color.name || 'Unnamed Color',
        hex: hex,
        image_url: color.image_url || null,
        product_url: color.product_url || null,
        hue: Math.round(hsl.h || 0),
        sat: Math.round(hsl.s || 0),
        light: Math.round(hsl.l || 0),
        hue_bucket: getHueBucketFromHex(hex),
        finish: color.finish || null,
        line: color.line || null,
        type: color.type || null,
        opacity: color.opacity || null
    };

    if (!polishPayload.brand_id) return null;

    try {
        const { data, error } = await supabaseClient
            .from('polishes')
            .upsert(polishPayload, { onConflict: 'brand_id,name,hex' })
            .select('id')
            .single();

        if (error) {
            console.warn('ensurePolishRecord failed:', error.message);
            return null;
        }
        console.log('[Analytics] Polish upserted', { name: polishPayload.name, brand_id: polishPayload.brand_id, id: data.id });
        polishCache.set(cacheKey, data.id);
        return data.id;
    } catch (err) {
        console.warn('ensurePolishRecord error:', err?.message || err);
        return null;
    }
}

async function syncUserLikeRecord(color, source, action) {
    try {
        const user = await getCurrentUser();
        if (!user) return;
        const polishId = await ensurePolishRecord(color);
        if (!polishId) return;

        if (action === 'like') {
            const { error } = await supabaseClient
                .from('user_likes')
                .upsert({ user_id: user.id, polish_id: polishId, source: source || 'grid' }, { onConflict: 'user_id,polish_id' });
            if (!error) {
                console.log('[Analytics] user_likes upserted', { user_id: user.id, polish_id: polishId, source: source || 'grid' });
            }
            cachedUserLikesCount = (cachedUserLikesCount ?? 0) + 1;
            await logEvent('color_liked', {
                polish_id: polishId,
                color_id: color.id,
                hex: normalizeHex(color.hexcode || color.hex || ''),
                brand: color.brand || null,
                source: source || 'grid',
                salon_id: selectedSalon?.id || null,
                salon_name: selectedSalon?.name || null
            }, user.id);
        } else {
            const { error } = await supabaseClient
                .from('user_likes')
                .delete()
                .eq('user_id', user.id)
                .eq('polish_id', polishId);
            if (!error) {
                console.log('[Analytics] user_likes deleted', { user_id: user.id, polish_id: polishId, source: source || 'grid' });
            }
            cachedUserLikesCount = Math.max(0, (cachedUserLikesCount ?? 1) - 1);
            await logEvent('color_unliked', {
                polish_id: polishId,
                color_id: color.id,
                hex: normalizeHex(color.hexcode || color.hex || ''),
                brand: color.brand || null,
                source: source || 'grid',
                salon_id: selectedSalon?.id || null,
                salon_name: selectedSalon?.name || null
            }, user.id);
        }
    } catch (err) {
        console.warn('syncUserLikeRecord failed:', err?.message || err);
    }
}

async function recordColorPick(hex, options = {}) {
    const normalizedHex = normalizeHex(hex);
    if (!normalizedHex) return;
    const hsl = hexToHsl(normalizedHex);
    const hueBucket = getHueBucketFromHex(normalizedHex);
    const source = options.source || 'camera';
    const context = options.context || {};

    const user = await getCurrentUser();
    if (user) {
        try {
            const { error } = await supabaseClient.from('user_color_picks').insert({
                user_id: user.id,
                hex: normalizedHex,
                hue: Math.round(hsl.h || 0),
                sat: Math.round(hsl.s || 0),
                light: Math.round(hsl.l || 0),
                source,
                context
            });
            if (!error) {
                console.log('[Analytics] user_color_picks inserted', { user_id: user.id, hex: normalizedHex, source });
            }
        } catch (err) {
            console.warn('recordColorPick insert failed:', err?.message || err);
        }
    }

    await logEvent('color_picked', {
        hex: normalizedHex,
        hue: Math.round(hsl.h || 0),
        sat: Math.round(hsl.s || 0),
        light: Math.round(hsl.l || 0),
        hue_bucket: hueBucket,
        source,
        context
    }, user?.id || null);
}

async function fetchAndCacheUserLikesCount() {
    try {
        const user = await getCurrentUser();
        if (!user) return 0;
        const { count, error } = await supabaseClient
            .from('user_likes')
            .select('polish_id', { count: 'exact', head: true })
            .eq('user_id', user.id);
        if (error) {
            console.warn('getUserLikesCount error:', error.message);
            return 0;
        }
        cachedUserLikesCount = typeof count === 'number' ? count : 0;
        return cachedUserLikesCount;
    } catch (err) {
        console.warn('getUserLikesCount failed:', err?.message || err);
        return 0;
    }
}

function logSearchEventIfNeeded(term, resultCount, source = 'main') {
    const normalized = (term || '').trim().toLowerCase();
    if (!normalized) return;
    const now = Date.now();
    if (lastSearchLog.term === normalized && lastSearchLog.source === source && (now - lastSearchLog.at) < 1500) {
        return;
    }
    lastSearchLog = { term: normalized, source, at: now };
    logEvent('search_performed', {
        term: normalized,
        result_count: resultCount,
        source
    }).catch(() => {});
}

// Helper function to convert hex to RGB
function hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
    } : null;
}

// Helper function to convert RGB to HSL
function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    
    if (max === min) {
        h = s = 0;
    } else {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    
    return { h: h * 360, s: s * 100, l: l * 100 };
}

// Helper function to get HSL from hex
function hexToHsl(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return { h: 0, s: 0, l: 0 };
    return rgbToHsl(rgb.r, rgb.g, rgb.b);
}

// Helper function to sort colors by hexcode (gradient)
function sortColorsByGradient(colors) {
    return [...colors].sort((a, b) => {
        const hslA = hexToHsl(a.hexcode);
        const hslB = hexToHsl(b.hexcode);
        
        // First sort by hue (0-360) for rainbow gradient
        if (Math.abs(hslA.h - hslB.h) > 0.1) {
            return hslA.h - hslB.h;
        }
        
        // If hues are similar, sort by lightness
        if (Math.abs(hslA.l - hslB.l) > 1) {
            return hslA.l - hslB.l;
        }
        
        // If lightness is similar, sort by saturation
        return hslA.s - hslB.s;
    });
}

/**
 * Handles changes in authentication state (login/logout).
 */
async function handleAuthStateChange() {
    if (!ACCOUNTS_ENABLED) return;
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
        const loginButton = document.getElementById('login-button');
        const authModal = document.getElementById('auth-modal');
        const onboardingModal = document.getElementById('onboarding-modal');
        const onboardingClose = document.getElementById('onboarding-close');
        const onboardingGotIt = document.getElementById('onboarding-got-it');

        async function userHasAnyActions(userId) {
            try {
                if (!userId) return false;
                // Check likes
                const { count: likesCount, error: likesErr } = await supabaseClient
                    .from('user_likes')
                    .select('polish_id', { count: 'exact', head: true })
                    .eq('user_id', userId);
                if (!likesErr && likesCount && likesCount > 0) return true;

                // Check color picks
                const { count: picksCount, error: picksErr } = await supabaseClient
                    .from('user_color_picks')
                    .select('id', { count: 'exact', head: true })
                    .eq('user_id', userId);
                if (!picksErr && picksCount && picksCount > 0) return true;

                // Check any events
                const { count: eventsCount, error: eventsErr } = await supabaseClient
                    .from('events')
                    .select('id', { count: 'exact', head: true })
                    .eq('user_id', userId);
                if (!eventsErr && eventsCount && eventsCount > 0) return true;

                return false;
            } catch (err) {
                console.warn('userHasAnyActions check failed:', err?.message || err);
                return false;
            }
        }

        async function maybeShowOnboarding(userId) {
            try {
                if (!userId || !onboardingModal) return;
                const hasActions = await userHasAnyActions(userId);
                if (!hasActions) {
                    onboardingModal.classList.add('show');
                    const dismiss = () => {
                        onboardingModal.classList.remove('show');
                    };
                    if (onboardingClose) onboardingClose.onclick = dismiss;
                    if (onboardingGotIt) onboardingGotIt.onclick = dismiss;
                    onboardingModal.addEventListener('click', (e) => {
                        if (e.target === onboardingModal) dismiss();
                    }, { once: true });
                }
            } catch (e) {
                console.error('Onboarding modal error:', e);
            }
        }
        
        if (event === 'SIGNED_IN') {
            // Close the auth modal if it's open
            if (authModal) {
                authModal.classList.remove('show');
            }
            
            // Check if there's pending profile data from signup to apply
            const pendingUpdate = localStorage.getItem('pendingProfileUpdate');
            if (pendingUpdate) {
                const { name, phone, preferred_salon: preferredSalon } = JSON.parse(pendingUpdate);
                // Wait a moment for trigger to ensure profile exists
                await new Promise(resolve => setTimeout(resolve, 500));
                
                const { error: updateError } = await supabaseClient
                    .from('profiles')
                    .update({ 
                        name,
                        phone,
                        preferred_salon: preferredSalon
                    })
                    .eq('id', session.user.id);
                
                if (updateError) {
                    console.error('Error applying pending profile update:', updateError.message);
                } else {
                    localStorage.removeItem('pendingProfileUpdate');
                }
            }
            
            // Fetch profile and update UI
            const profile = await getCurrentUserProfile();
            if (profile) {
                // Load liked colors from Supabase profile
                likedColors = profile.liked_colors || [];
                updateLikedColorsBar();
                const likesCount = await fetchAndCacheUserLikesCount();
                const effectiveLikes = (likesCount !== null && likesCount !== undefined)
                    ? likesCount
                    : profile.liked_colors?.length || 0;
                updateAccountInfo(profile, session.user, effectiveLikes);
                
                // Load preferred salon if set
                if (profile.preferred_salon) {
                    // Find the salon from allSalons and set it
                    const foundSalon = allSalons.find(s => s.name === profile.preferred_salon);
                    if (foundSalon) {
                        selectedSalon = foundSalon;
                        updateHeaderSalonDisplay();
                    }
                }
                
                // Hide login button when logged in
                if (loginButton) {
                    loginButton.style.display = 'none';
                }
                
                // Refresh the main grid to update heart icons
                if (allColors && allColors.length > 0) {
                    const sortedColors = sortColorsByGradient(allColors);
                    populateColumns(sortedColors);
                }

                // Show onboarding once for this user
                maybeShowOnboarding(session.user.id);
            }
        } else if (event === 'INITIAL_SESSION' && session && session.user) {
            // Page load with existing session: consider onboarding if not seen
            maybeShowOnboarding(session.user.id);
        } else if (event === 'SIGNED_OUT') {
            // Clear liked colors from memory
            likedColors = [];
            updateLikedColorsBar();
            updateAccountInfo(null, null, 0);
            
            // Show login button when logged out
            if (loginButton) {
                loginButton.style.display = 'flex';
            }
            
            // Refresh the main grid to remove all heart icons
            if (allColors && allColors.length > 0) {
                const sortedColors = sortColorsByGradient(allColors);
                populateColumns(sortedColors);
            }
        }
    });
}


// ------------------------------------------------
// END SUPABASE AUTH & DATA FUNCTIONS
// ------------------------------------------------

// ------------------------------------------------
// TOUCH / SELECTION GUARDS (iOS long-press prevention)
// ------------------------------------------------
(function installTouchGuards(){
    try {
        const isLikelyInteractive = (el) => {
            if (!el || !el.closest) return false;
            return !!el.closest('.grid-color-item, .scroll-item, .color-item, .main-grid-container, .liked-colors-bar, .action-buttons-container');
        };
        // Prevent text selection starting in interactive color areas
        document.addEventListener('selectstart', (e) => {
            if (isLikelyInteractive(e.target)) {
                e.preventDefault();
            }
        });
        // Suppress context menu triggered by long-press in interactive areas
        document.addEventListener('contextmenu', (e) => {
            if (isLikelyInteractive(e.target)) {
                e.preventDefault();
            }
        });
    } catch (err) {
        console.warn('Touch guard setup failed:', err?.message || err);
    }
})();

// Load and populate color data
// Load colors from static JSON file (pre-exported from Supabase)
async function loadColors() {
    try {
        console.log('Loading colors from local colors.json...');
        const response = await fetch('colors.json');
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        const colors = data.colors || [];
        
        console.log(`✓ Loaded ${colors.length} colors from colors.json`);
        console.log(`(Exported: ${data.version})`);
        
        // Map to expected format (ensure all fields present)
        return colors.map(p => ({
            id: p.id,
            name: p.name,
            brand: p.brand,
            image_url: p.image_url,
            hexcode: p.hexcode,
            glitter: p.glitter,
            polish_id: p.polish_id
        }));
    } catch (error) {
        console.error('Failed to load colors.json:', error);
        return [];
    }
}

// Load salons data
async function loadSalons() {
    try {
        // Load from Supabase salons table (brands)
        const { data: salons, error, count } = await supabaseClient
            .from('salons')
            .select('*', { count: 'exact' });

        console.log('Salons query result:', { data: salons, error, count });

        if (error) {
            console.error('Error loading salons from Supabase:', error);
            throw error;
        }

        console.log(`Loaded ${salons?.length || 0} salons from Supabase:`, salons);

        // Map to expected format (if needed - currently compatible)
        return salons || [];
    } catch (error) {
        console.error('Failed to load salons from Supabase, falling back to JSON:', error);
        
        // Fallback to JSON file if Supabase fails
        let jsonPath = 'Salons.json';
        
        if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
            const pathname = window.location.pathname;
            const basePath = pathname.replace(/\/[^/]+\.html$/, '') || '/';
            if (basePath !== '/') {
                jsonPath = basePath + (basePath.endsWith('/') ? '' : '/') + 'Salons.json';
            } else {
                jsonPath = '/Salons.json';
            }
        }
        
        try {
            const cacheBuster = `t=${Date.now()}`;
            const urlWithCache = jsonPath + (jsonPath.includes('?') ? '&' : '?') + cacheBuster;
            const response = await fetch(urlWithCache);
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const data = await response.json();
            return data.salons || [];
        } catch (fallbackError) {
            console.error('JSON fallback also failed:', fallbackError);
            return [];
        }
    }
}

// Store liked colors
const LIKE_HOLD_MS = 1500; // 1.5 second press to like/unlike

function ensureHoldOverlay(el) {
    let overlay = el.querySelector('.hold-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'hold-overlay';
        el.appendChild(overlay);
    }
    return overlay;
}

function startHoldOverlay(el, duration = LIKE_HOLD_MS) {
    const overlay = ensureHoldOverlay(el);
    let rafId = null;
    overlay.style.transform = 'scaleY(0)';
    const start = performance.now();
    const step = (now) => {
        const pct = Math.min(1, (now - start) / duration);
        overlay.style.transform = `scaleY(${pct})`;
        if (pct < 1) rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => {
        if (rafId) cancelAnimationFrame(rafId);
        overlay.style.transform = 'scaleY(0)';
    };
}

// Expose overlay helper globally for camera page
window.startHoldOverlay = startHoldOverlay;

function showHoldCompleteIcon(el, willLike = true) {
    let icon = el.querySelector('.hold-complete-icon');
    if (!icon) {
        icon = document.createElement('div');
        icon.className = 'hold-complete-icon';
        el.appendChild(icon);
    }
    icon.textContent = willLike ? '♥' : '✕';
    icon.classList.remove('show');
    void icon.offsetWidth;
    icon.classList.add('show');
    setTimeout(() => icon.classList.remove('show'), 420);
}
let likedColors = [];

// Brands reuse each other's numbers (DC 001, DIVA 001), so a number alone doesn't name a color.
// Likes saved before colors had a polish_id are matched by brand, number and name.
function sameColor(a, b) {
    if (a.polish_id && b.polish_id) return a.polish_id === b.polish_id;
    return a.brand === b.brand && a.id === b.id && a.name === b.name;
}
function colorKey(color) {
    return color.polish_id || `${color.brand}|${color.id}|${color.name}`;
}
let allColors = []; // Store all colors for search functionality
let allSalons = []; // Store all salons for search functionality
let selectedSalon = null; // Store the currently selected salon
let showingInfoSquare = null;
let autoScrollInterval = null;
let autoScrollSpeed = 0.15; // Very slow pixels per frame
let mainViewAutoScrollId = null;
let likedViewAutoScrollId = null;
let isSearchActive = false;
let currentFilter = null; // Current active filter

// Lazy background image loader for glitter squares (reduces mobile payload)
let lazyBgObserver = null;
function ensureLazyBgObserver() {
    if (lazyBgObserver) return lazyBgObserver;
    try {
        lazyBgObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                const el = entry.target;
                const bgUrl = el.dataset.bgUrl;
                const fallbackUrl = el.dataset.fallbackUrl || '';
                if (!bgUrl) {
                    lazyBgObserver.unobserve(el);
                    return;
                }
                
                // For external URLs, apply directly without testing (CORS workaround)
                if (bgUrl.startsWith('http://') || bgUrl.startsWith('https://')) {
                    el.style.backgroundImage = `url(${bgUrl})`;
                    el.style.backgroundSize = '166.67%';
                    el.style.backgroundPosition = 'center';
                    el.style.backgroundRepeat = 'no-repeat';
                    lazyBgObserver.unobserve(el);
                    return;
                }
                
                // For local URLs, test before applying
                const img = new Image();
                img.onload = () => {
                    el.style.backgroundImage = `url(${bgUrl})`;
                    el.style.backgroundSize = '166.67%';
                    el.style.backgroundPosition = 'center';
                    el.style.backgroundRepeat = 'no-repeat';
                };
                img.onerror = () => {
                    if (fallbackUrl) {
                        el.style.backgroundImage = `url(${fallbackUrl})`;
                        el.style.backgroundSize = '166.67%';
                        el.style.backgroundPosition = 'center';
                        el.style.backgroundRepeat = 'no-repeat';
                    }
                };
                img.src = bgUrl;
                lazyBgObserver.unobserve(el);
            });
        }, { root: null, rootMargin: '300px', threshold: 0.01 });
    } catch (err) {
        console.warn('LazyBgObserver setup failed:', err?.message || err);
    }
    return lazyBgObserver;
}
function registerLazyBackground(el, bgUrl, fallbackUrl = '') {
    if (!el) return;
    el.dataset.bgUrl = bgUrl || '';
    el.dataset.fallbackUrl = fallbackUrl || '';
    const obs = ensureLazyBgObserver();
    if (obs) obs.observe(el);
}

// Update the salon location button to reflect the current selection
function updateHeaderSalonDisplay() {
    document.dispatchEvent(new Event('phea:salon')); // tryon.js follows the chosen salon
    const salonButton = document.getElementById('salon-location-button');
    if (!salonButton) return;

    if (selectedSalon) {
        salonButton.innerHTML = `
            <span class="material-icons location-icon">location_on</span>
            <div class="header-salon-info">
                <div class="header-salon-name">${selectedSalon.name}</div>
                <div class="header-salon-address">${selectedSalon.address}</div>
            </div>
        `;
    } else {
        salonButton.innerHTML = `
            <span class="material-icons location-icon">location_on</span>
            <div class="salon-button-text">
                <span>Choose your salon</span>
                <span class="salon-button-subtitle">See the colors they carry</span>
            </div>
        `;
    }
}

// Fuzzy search function
function fuzzySearch(searchTerm, text) {
    if (!searchTerm || !text) return { match: false, score: 0 };
    
    const search = searchTerm.toLowerCase();
    const target = text.toLowerCase();
    
    // Exact match gets highest score
    if (target === search) {
        return { match: true, score: 1000 };
    }
    
    // Substring match gets high score
    if (target.includes(search)) {
        const position = target.indexOf(search);
        return { match: true, score: 500 - position }; // Earlier matches score higher
    }
    
    // Fuzzy match: check if all characters appear in order
    let searchIndex = 0;
    let lastMatchIndex = -1;
    let consecutiveMatches = 0;
    let totalDistance = 0;
    
    for (let i = 0; i < target.length && searchIndex < search.length; i++) {
        if (target[i] === search[searchIndex]) {
            if (lastMatchIndex === -1 || i === lastMatchIndex + 1) {
                consecutiveMatches++;
            } else {
                totalDistance += (i - lastMatchIndex - 1);
            }
            lastMatchIndex = i;
            searchIndex++;
        }
    }
    
    // If all characters were found in order
    if (searchIndex === search.length) {
        // Score based on how close together the matches are
        const score = 100 + consecutiveMatches * 10 - totalDistance;
        return { match: true, score: Math.max(1, score) };
    }
    
    return { match: false, score: 0 };
}

// Search colors with fuzzy matching
function searchColors(searchTerm, colorsToSearch = null) {
    const baseColors = colorsToSearch || allColors;
    
    if (!searchTerm || searchTerm.trim().length === 0) {
        return baseColors;
    }

    const term = searchTerm.trim().toLowerCase();

    const getColorKeywords = (color) => {
        const keywords = [];
        const hsl = hexToHsl(color.hexcode || '#000000');
        const hue = hsl.h;
        const light = hsl.l;
        if (light < 18) {
            keywords.push('black');
            return keywords;
        }
        // broad hue buckets
        if ((hue >= 350 && hue <= 360) || (hue >= 0 && hue < 15)) keywords.push('red');
        else if (hue >= 15 && hue < 50) keywords.push('orange');
        else if (hue >= 50 && hue < 70) keywords.push('yellow');
        else if (hue >= 70 && hue < 170) keywords.push('green');
        else if (hue >= 170 && hue < 220) keywords.push('blue');
        else if (hue >= 220 && hue < 255) keywords.push('purple');
        else if (hue >= 255 && hue < 310) keywords.push('purple');
        else if (hue >= 310 && hue < 350) keywords.push('pink');
        return keywords;
    };
    
    const results = baseColors.map(color => {
        const name = color.name || '';
        const brand = color.brand || '';
        const id = color.id || '';
        const hexcode = (color.hexcode || '').replace('#', '');
        const keywords = getColorKeywords(color);
        const keywordString = keywords.join(' ');
        
        // Get fuzzy match scores for each field
        const nameMatch = fuzzySearch(searchTerm, name);
        const brandMatch = fuzzySearch(searchTerm, brand);
        const idMatch = fuzzySearch(searchTerm, id);
        const hexcodeMatch = fuzzySearch(searchTerm, hexcode);
        const keywordMatch = fuzzySearch(searchTerm, keywordString);
        const directKeywordHit = keywords.includes(term);
        
        // Get the best match score
        const bestScore = Math.max(
            nameMatch.score,
            brandMatch.score,
            idMatch.score,
            hexcodeMatch.score,
            keywordMatch.score,
            directKeywordHit ? 300 : 0
        );
        
        // Check if any field matches
        const matches = nameMatch.match || brandMatch.match || idMatch.match || hexcodeMatch.match || keywordMatch.match || directKeywordHit;
        
        return {
            color: color,
            score: bestScore,
            matches: matches
        };
    }).filter(result => result.matches)
      .sort((a, b) => b.score - a.score) // Sort by score descending
      .map(result => result.color); // Extract just the colors
    
    return results;
}

// Save liked colors to localStorage
function saveLikedColors() {
    if (!ACCOUNTS_ENABLED) {
        demoStore.set('likedColors', likedColors);
        return;
    }
    try {
        localStorage.setItem('likedColors', JSON.stringify(likedColors));
    } catch (error) {
        console.error('Error saving liked colors:', error);
    }
}

// Load liked colors from localStorage
function loadLikedColors() {
    try {
        const saved = localStorage.getItem('likedColors');
        if (saved) {
            likedColors = JSON.parse(saved);
            return true;
        }
    } catch (error) {
        console.error('Error loading liked colors:', error);
    }
    return false;
}

// Calculate and create dynamic slots based on screen size
function createDynamicSlots() {
    const container = document.querySelector('.liked-slots-container');
    if (!container) return;
    
    // Create a test slot to measure actual size
    const testSlot = document.createElement('div');
    testSlot.className = 'liked-slot';
    testSlot.style.visibility = 'hidden';
    testSlot.style.position = 'absolute';
    container.appendChild(testSlot);
    
    // Wait for layout to calculate
    requestAnimationFrame(() => {
        const slotSize = testSlot.offsetWidth;
        const gapSize = parseFloat(window.getComputedStyle(container).gap) || 12;
        
        // Calculate available width
        const bar = container.parentElement;
        const barWidth = bar.offsetWidth;
        const containerPadding = parseFloat(window.getComputedStyle(container).paddingLeft) + parseFloat(window.getComputedStyle(container).paddingRight) || 0;
        const barPadding = parseFloat(window.getComputedStyle(bar).paddingLeft) + parseFloat(window.getComputedStyle(bar).paddingRight);
        
        // Available width for slots (full width minus padding)
        const availableWidth = barWidth - containerPadding - barPadding;
        
        // Calculate how many slots can fit
        // Formula: availableWidth = (numSlots * slotSize) + ((numSlots - 1) * gapSize)
        // Solving: numSlots = (availableWidth + gapSize) / (slotSize + gapSize)
        const numSlots = Math.floor((availableWidth + gapSize) / (slotSize + gapSize));
        
        // Remove test slot
        container.removeChild(testSlot);
        
        // Clear existing slots
        container.innerHTML = '';
        
        // Create slots (minimum 3, maximum based on calculation)
        const slotsToCreate = Math.max(3, Math.min(numSlots, 30)); // Increased cap since we have full width
        
        for (let i = 0; i < slotsToCreate; i++) {
            const slot = document.createElement('div');
            slot.className = 'liked-slot';
            slot.setAttribute('data-slot', i);
            container.appendChild(slot);
        }
        
        // Update the bar with existing liked colors
        updateLikedColorsBar();
    });
}

// Handle window resize
let resizeTimeout;
function handleResize() {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
        createDynamicSlots();
    }, 250);
}

// Helper function to get local image path for glitter colors
function getLocalGlitterImagePath(color) {
    // Construct filename: brand_id_name.ext
    const sanitizedName = color.name.replace(/[^a-z0-9]/gi, '_');
    const baseFilename = `${color.brand}_${color.id}_${sanitizedName}`;
    
    // Get extension from original image_url
    let ext = 'jpg'; // default
    try {
        const urlPath = new URL(color.image_url).pathname;
        ext = urlPath.split('.').pop().split('?')[0] || 'jpg';
    } catch (e) {
        // If URL parsing fails, try to extract extension from string
        const match = color.image_url.match(/\.([a-z0-9]+)(?:\?|$)/i);
        if (match) ext = match[1];
    }
    
    // Determine base path (works for both local and GitHub Pages)
    let basePath = '';
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
        const pathname = window.location.pathname;
        // Remove any .html filename from the path to get just the directory
        const base = pathname.replace(/\/[^\/]*\.html$/, '') || '/';
        basePath = base === '/' ? '/' : base + (base.endsWith('/') ? '' : '/');
    }
    
    return `${basePath}glitter_images/${baseFilename}.${ext}`;
}
// Prefer WebP thumbnail if available; fallback to full local image
function getLocalGlitterThumbPath(color) {
    const sanitizedName = color.name.replace(/[^a-z0-9]/gi, '_');
    const baseFilename = `${color.brand}_${color.id}_${sanitizedName}`;
    let basePath = '';
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
        const pathname = window.location.pathname;
        const base = pathname.replace(/\/[^\/]*\.html$/, '') || '/';
        basePath = base === '/' ? '/' : base + (base.endsWith('/') ? '' : '/');
    }
    return `${basePath}glitter_images/thumbs/${baseFilename}.webp`;
}

// Create a color square element
function createColorSquare(color, isLikedView = false) {
    const square = document.createElement('div');
    square.className = 'scroll-item';
    square.dataset.colorId = colorKey(color);
    
    // Store color data on the element
    square.colorData = color;
    
    // Explicitly check for glitter === true (boolean true only)
    const isGlitter = color.glitter === true && typeof color.glitter === 'boolean';
    
    if (isGlitter) {
        square.style.backgroundColor = color.hexcode;
        
        // For Dazzle Dry, show 40% of the image; for others, show 60%
        const isDazzleDry = color.brand === 'Dazzle Dry';
        const zoomLevel = isDazzleDry ? '250% 250%' : '166.67% 166.67%';
        
        // For DC, DIVA, and DND brands, use local files
        if (color.brand === 'DC' || color.brand === 'DIVA' || color.brand === 'DND') {
            const thumbPath = getLocalGlitterThumbPath(color);
            const localImagePath = getLocalGlitterImagePath(color);
            
            // Try thumbnail first, then full image
            const img = new Image();
            img.onload = () => {
                square.style.backgroundImage = `url('${thumbPath}')`;
                square.style.backgroundSize = zoomLevel;
                square.style.backgroundPosition = 'center';
                square.style.backgroundRepeat = 'no-repeat';
            };
            img.onerror = () => {
                // Thumbnail failed, try full local image
                const img2 = new Image();
                img2.onload = () => {
                    square.style.backgroundImage = `url('${localImagePath}')`;
                    square.style.backgroundSize = zoomLevel;
                    square.style.backgroundPosition = 'center';
                    square.style.backgroundRepeat = 'no-repeat';
                };
                img2.onerror = () => {
                    // Both failed, use solid color
                    console.warn(`✗ Local glitter image not found: ${color.brand} ${color.id} - ${color.name}`);
                };
                img2.src = localImagePath;
            };
            img.src = thumbPath;
        } else if (color.image_url && (color.image_url.startsWith('http://') || color.image_url.startsWith('https://'))) {
            // For other brands with external URLs (CND, etc), use external image
            square.style.backgroundImage = `url('${color.image_url}')`;
            square.style.backgroundSize = zoomLevel;
            square.style.backgroundPosition = 'center';
            square.style.backgroundRepeat = 'no-repeat';
        } else {
            // Fallback: try local files
            const thumbPath = getLocalGlitterThumbPath(color);
            const localImagePath = getLocalGlitterImagePath(color);
            registerLazyBackground(square, thumbPath, localImagePath);
        }
    } else {
        // For non-glitter colors, use ONLY the hexcode
        square.style.backgroundColor = color.hexcode;
        square.style.backgroundImage = 'none';
        square.style.backgroundSize = 'auto';
        square.style.backgroundPosition = 'center';
        square.style.backgroundRepeat = 'no-repeat';
    }
    
    // Add color info overlay
    const infoDiv = document.createElement('div');
    infoDiv.className = 'color-info';
    infoDiv.innerHTML = `<strong>${color.name}</strong><br>${color.brand} - ${color.id}`;
    square.appendChild(infoDiv);
    
    // Add title for hover tooltip
    square.title = `${color.name} (${color.brand})`;
    
    // Check if this color is liked
    const isLiked = likedColors.some(c => sameColor(c, color));
    if (isLiked) {
        square.classList.add('liked');
        // Add heart icon only if liked
        const heartIcon = document.createElement('div');
        heartIcon.className = 'heart-icon';
        heartIcon.innerHTML = '♥';
        square.appendChild(heartIcon);
    }
    
    let holdTimer = null;
    let holdStart = 0;
    let holdTriggered = false;
    let stopOverlay = null;

    const clearHold = () => {
        if (holdTimer) {
            clearTimeout(holdTimer);
            holdTimer = null;
        }
    };

    const triggerReleaseAnimation = () => {
        square.classList.remove('like-release');
        void square.offsetWidth; // restart animation
        square.classList.add('like-release');
        setTimeout(() => square.classList.remove('like-release'), 260);
    };

    // Single click to expand square (only in main view)
    if (!isLikedView) {
        square.addEventListener('click', (e) => {
            // Don't trigger if clicking on heart icon or if a hold like just fired
            if (e.target.classList.contains('heart-icon')) {
                return;
            }
            if (square.dataset.holdLiked === 'true') {
                delete square.dataset.holdLiked;
                return;
            }
            
            // If already expanded, collapse immediately
            if (square.classList.contains('expanded')) {
                square.classList.remove('expanded');
                const expandedInfo = square.querySelector('.expanded-info');
                if (expandedInfo) expandedInfo.remove();
                return;
            }
            
            // Close any other expanded square
            const allSquares = document.querySelectorAll('.scroll-item.expanded');
            allSquares.forEach(sq => {
                if (sq !== square) {
                    sq.classList.remove('expanded');
                    const expandedInfo = sq.querySelector('.expanded-info');
                    if (expandedInfo) expandedInfo.remove();
                }
            });
            
            // Instant expand (no delay)
            square.classList.add('expanded');
            
            // Create expanded info display
            const expandedInfo = document.createElement('div');
            expandedInfo.className = 'expanded-info';
            expandedInfo.innerHTML = `
                <div class="expanded-info-content">
                    <div class="expanded-name">${color.name}</div>
                    <div class="expanded-brand">${color.brand}</div>
                    <div class="expanded-id">ID: ${color.id}</div>
                    <a class="expanded-tryon" href="tryon.html?color=${encodeURIComponent(color.polish_id)}">Try it on</a>
                </div>
            `;
            // The link must not also collapse the square or start a press-and-hold like
            const tryonLink = expandedInfo.querySelector('.expanded-tryon');
            ['click', 'pointerdown'].forEach(type => tryonLink.addEventListener(type, (event) => event.stopPropagation()));
            square.appendChild(expandedInfo);
        });
    } else {
        // Liked view: single click to show info
        let clickTimer = null;
        square.addEventListener('click', (e) => {
            // Don't trigger if clicking on heart icon in liked view
            if (e.target.classList.contains('heart-icon')) {
                return;
            }
            if (square.dataset.holdLiked === 'true') {
                delete square.dataset.holdLiked;
                return;
            }
            
            // Clear any existing timer
            if (clickTimer) {
                clearTimeout(clickTimer);
            }
            
            // Hide previous info
            if (showingInfoSquare && showingInfoSquare !== square) {
                showingInfoSquare.classList.remove('showing-info');
            }
            
            // Toggle info for this square
            square.classList.toggle('showing-info');
            showingInfoSquare = square.classList.contains('showing-info') ? square : null;
            
            // Auto-hide after 3 seconds
            clickTimer = setTimeout(() => {
                square.classList.remove('showing-info');
                if (showingInfoSquare === square) {
                    showingInfoSquare = null;
                }
            }, 3000);
        });
    }
    
    // Press-and-hold to like/unlike
    square.addEventListener('pointerdown', () => {
        holdStart = Date.now();
        holdTriggered = false;
        clearHold();
        if (stopOverlay) stopOverlay();
        stopOverlay = startHoldOverlay(square, LIKE_HOLD_MS);
        holdTimer = setTimeout(() => {
            holdTriggered = true;
        }, LIKE_HOLD_MS);
    });

    const handleHoldRelease = async (e) => {
        if (!holdStart) return;
        const duration = Date.now() - holdStart;
        const shouldToggle = holdTriggered || duration >= LIKE_HOLD_MS;
        clearHold();
        holdStart = 0;
        if (stopOverlay) {
            stopOverlay();
            stopOverlay = null;
        }
        if (shouldToggle) {
            e.preventDefault();
            e.stopPropagation();
            const wasLiked = likedColors.some(c => sameColor(c, color));
            showHoldCompleteIcon(square, !wasLiked);
            square.dataset.holdLiked = 'true';
            await toggleLikeColor(color, square, 'grid');
            triggerReleaseAnimation();
        }
    };

    square.addEventListener('pointerup', handleHoldRelease);
    square.addEventListener('pointercancel', () => { clearHold(); holdStart = 0; holdTriggered = false; if (stopOverlay) { stopOverlay(); stopOverlay = null; } });
    square.addEventListener('pointerleave', () => { clearHold(); holdStart = 0; holdTriggered = false; if (stopOverlay) { stopOverlay(); stopOverlay = null; } });
    
    return square;
}

// Small toast message above the bottom dock
function showToast(message, duration = 3000) {
    document.querySelectorAll('.app-toast, .color-name-display').forEach(el => el.remove());
    const toast = document.createElement('div');
    toast.className = 'app-toast';
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), duration);
}

// Toggle like status of a color
async function toggleLikeColor(color, square = null, source = 'grid') {
    // Check if user is logged in (not needed in demo mode)
    const currentUser = await getCurrentUser();
    if (ACCOUNTS_ENABLED && !currentUser) {
        // User not logged in - show login modal
        const authModal = document.getElementById('auth-modal');
        authModal.classList.add('show');
        return;
    }

    // Handle case where color is just an ID (from camera screen)
    let colorObj = color;
    if (typeof color === 'string') {
        colorObj = window.allColors.find(c => c.polish_id === color);
        if (!colorObj) {
            console.error('Color not found:', color);
            return;
        }
    }

    const index = likedColors.findIndex(c => sameColor(c, colorObj));
    
    if (index === -1) {
        // Require salon selection for likes only. Not in demo mode: likes aren't sent
        // to a salon, and the camera page has no salon picker.
        if (ACCOUNTS_ENABLED && !selectedSalon) {
            showToast('Pick your salon first, then like away.');
            const salonButton = document.getElementById('salon-location-button');
            if (salonButton) salonButton.click();
            return;
        }

        // Like the color - add to the end (most recent)
        likedColors.push(colorObj);
        
        // Only update square if it exists (might be called from camera page)
        if (square && square.classList) {
            square.classList.add('liked');
            
            // Ensure heart icon exists (it might have been removed when unliked)
            let heartIcon = square.querySelector('.heart-icon');
            if (!heartIcon) {
                heartIcon = document.createElement('div');
                heartIcon.className = 'heart-icon';
                heartIcon.innerHTML = '♥';
                square.appendChild(heartIcon);
            }
        }
        
        saveLikedColors(); // Save to localStorage
        
        // Save liked colors to Supabase
        const { error: profileLikeError } = ACCOUNTS_ENABLED ? await updateUserProfile({ liked_colors: likedColors }) : {};
        if (profileLikeError) {
            console.warn('Failed to persist like to profile:', profileLikeError.message);
        } else if (ACCOUNTS_ENABLED) {
            console.log(`✓ Liked ${colorObj.name} (${colorObj.brand} ${colorObj.id}) - saved to profile`);
        }

        // Sync to new analytics table
        await syncUserLikeRecord(colorObj, source, 'like');
        
        // Update the liked colors bar AFTER database saves
        updateLikedColorsBar();
        
        // Update all squares with this color in main view
        const allSquares = document.querySelectorAll(`[data-color-id="${CSS.escape(colorKey(colorObj))}"]`);
        allSquares.forEach(sq => {
            sq.classList.add('liked');
            // Ensure heart icon exists
            let heart = sq.querySelector('.heart-icon');
            if (!heart) {
                heart = document.createElement('span');
                heart.className = 'heart-icon';
                heart.innerHTML = '♥';
                sq.appendChild(heart);
            }
        });
    } else {
        // Unlike the color
        likedColors.splice(index, 1);
        
        // Only update square if it exists (might be called from camera page)
        if (square && square.classList) {
            square.classList.remove('liked');
            
            // Remove heart icon from this square
            const heartIcon = square.querySelector('.heart-icon');
            if (heartIcon) {
                heartIcon.remove();
            }
        }
        
        saveLikedColors(); // Save to localStorage
        
        // Save liked colors to Supabase
        const { error: profileUnlikeError } = ACCOUNTS_ENABLED ? await updateUserProfile({ liked_colors: likedColors }) : {};
        if (profileUnlikeError) {
            console.warn('Failed to persist unlike to profile:', profileUnlikeError.message);
        } else if (ACCOUNTS_ENABLED) {
            console.log(`✓ Unliked ${colorObj.name} (${colorObj.brand} ${colorObj.id}) - removed from profile`);
        }

        // Sync to new analytics table
        await syncUserLikeRecord(colorObj, source, 'unlike');
        
        // Update the liked colors bar AFTER database saves
        updateLikedColorsBar();
        
        // Update all squares with this color in main view
        const allSquares = document.querySelectorAll(`[data-color-id="${CSS.escape(colorKey(colorObj))}"]`);
        allSquares.forEach(sq => {
            sq.classList.remove('liked');
            // Remove heart icon from all squares with this color
            const heart = sq.querySelector('.heart-icon');
            if (heart) {
                heart.remove();
            }
        });
        
        // If we're in liked view, refresh it
        const likedView = document.getElementById('liked-view');
        if (likedView && likedView.style.display !== 'none') {
            populateLikedView(); // This will restart auto-scroll
        }
        
        // Refresh expanded grid if open
        const likedBar = document.getElementById('liked-colors-bar');
        if (likedBar && likedBar.classList.contains('expanded')) {
            populateGridView();
        }
    }
}

// Make toggleLikeColor globally accessible for camera.html
window.toggleLikeColor = toggleLikeColor;
window.recordColorPick = recordColorPick;

// Update the liked colors bar - show only the latest colors
function updateLikedColorsBar() {
    document.dispatchEvent(new Event('phea:likes')); // tryon.js follows the likes
    const slots = document.querySelectorAll('.liked-slot');
    const maxSlots = slots.length;
    
    // Get only the latest colors (most recently liked)
    const latestColors = likedColors.slice(-maxSlots);
    
    slots.forEach((slot, index) => {
        // Remove existing click handlers
        const newSlot = slot.cloneNode(true);
        slot.parentNode.replaceChild(newSlot, slot);
        const updatedSlot = newSlot;
        
        if (index < latestColors.length) {
            const color = latestColors[index];
            updatedSlot.classList.add('filled');
            
            // Explicitly check for glitter === true (boolean true only)
            const isGlitter = color.glitter === true && typeof color.glitter === 'boolean';
            
            if (isGlitter) {
                // Lazy-load glitter slot thumbnails
                const thumbPath = getLocalGlitterThumbPath(color);
                const localImagePath = getLocalGlitterImagePath(color);
                updatedSlot.style.backgroundColor = color.hexcode;
                registerLazyBackground(updatedSlot, thumbPath, localImagePath);
            } else {
                // For non-glitter colors, use ONLY the hexcode
                updatedSlot.style.backgroundColor = color.hexcode;
                updatedSlot.style.backgroundImage = 'none';
                updatedSlot.style.backgroundSize = 'auto';
                updatedSlot.style.backgroundPosition = 'center';
                updatedSlot.style.backgroundRepeat = 'no-repeat';
            }
            
            updatedSlot.title = `${color.name} (${color.brand})`;
            
            // Add double-click handler to remove from liked
            updatedSlot.addEventListener('dblclick', async (e) => {
                e.stopPropagation();
                await toggleLikeColor(color, updatedSlot, 'liked_bar');
            });
            
            // Add click handler to show name
            updatedSlot.addEventListener('click', () => {
                // Remove any existing name display
                const existingName = document.querySelector('.color-name-display');
                if (existingName) {
                    existingName.remove();
                }
                
                // Create and show name
                const nameDisplay = document.createElement('div');
                nameDisplay.className = 'color-name-display';
                nameDisplay.textContent = `${color.name} - ${color.brand} (${color.id})`;
                document.body.appendChild(nameDisplay);
                
                // Remove after 3 seconds
                setTimeout(() => {
                    nameDisplay.remove();
                }, 3000);
            });
        } else {
            updatedSlot.classList.remove('filled');
            updatedSlot.style.backgroundColor = '#f5f5f5';
            updatedSlot.style.backgroundImage = 'none';
            updatedSlot.title = '';
        }
    });
}

// Populate columns with colors
function populateColumns(colors, containerSelector = '#main-view') {
    const container = document.querySelector(containerSelector);
    if (!container) {
        console.error(`Container ${containerSelector} not found`);
        return;
    }
    
    // Validate colors array
    if (!colors || !Array.isArray(colors)) {
        console.error('Invalid colors array provided to populateColumns');
        return;
    }
    
    // Check if it's the main view (unified grid) or liked view (columns)
    if (containerSelector === '#main-view') {
        const gridContainer = container.querySelector('#main-grid-container');
        if (!gridContainer) {
            console.error('Grid container #main-grid-container not found');
            return;
        }
        
        // Clear existing content
        gridContainer.innerHTML = '';
        
        if (colors.length === 0) {
            console.warn('No colors to display!');
            gridContainer.innerHTML = '<div style="padding: 20px; text-align: center; color: #666;">No colors available</div>';
            return;
        }
        
        // Populate unified grid with 4 columns
        colors.forEach((color, index) => {
            try {
                const square = createColorSquare(color, false);
                gridContainer.appendChild(square);
            } catch (error) {
                console.error(`Error creating color square for color ${color?.id}:`, error);
            }
        });
        
    } else {
        // Liked view still uses columns
        const columns = container.querySelectorAll('.scroll-column .scroll-content');
        const numColumns = columns.length;
        
        if (columns.length === 0) {
            console.error('No columns found!');
            return;
        }
        
        // Clear existing content from all columns
        columns.forEach(col => {
            col.innerHTML = '';
        });
        
        if (colors.length === 0) {
            console.warn('No colors to display!');
            return;
        }
        
        const isLikedView = containerSelector === '#liked-view';
        
        // Distribute colors in rows (so squares align horizontally)
        colors.forEach((color, index) => {
            const columnIndex = index % numColumns;
            const square = createColorSquare(color, isLikedView);
            columns[columnIndex].appendChild(square);
        });
        
    }
    
    // Main view is now a unified grid, no looping needed
}

// Setup looping for scroll containers
function setupLooping(containers) {
    containers.forEach(container => {
        const content = container.querySelector('.scroll-content');
        if (!content) return;
        
        // Remove existing clone if any
        const existingClone = container.querySelector('.scroll-content-clone');
        if (existingClone) {
            existingClone.remove();
        }
        
        // Clone the content and append it for seamless looping
        const clone = content.cloneNode(true);
        clone.classList.add('scroll-content-clone');
        content.parentElement.appendChild(clone);
        
        // Handle scroll events for reverse looping (only add once)
        if (!container.dataset.loopHandlerAdded) {
            let lastScrollTop = container.scrollTop;
            container.addEventListener('scroll', function handleLoop() {
                const originalHeight = content.scrollHeight;
                const currentScrollTop = container.scrollTop;
                
                // Forward loop: if scrolled past original content, reset to beginning
                if (currentScrollTop >= originalHeight) {
                    container.scrollTop = currentScrollTop - originalHeight;
                    lastScrollTop = container.scrollTop;
                    return;
                }
                
                // Reverse loop: if scrolled to top (or trying to scroll up past top), go to end
                if (currentScrollTop <= 0 && originalHeight > 0) {
                    // If we were scrolling up (lastScrollTop > currentScrollTop), jump to end
                    if (lastScrollTop > currentScrollTop || currentScrollTop === 0) {
                        container.scrollTop = originalHeight - 1;
                    }
                }
                
                lastScrollTop = container.scrollTop;
            });
            container.dataset.loopHandlerAdded = 'true';
        }
    });
}

// Auto-scroll function for any view
function startAutoScroll(viewSelector, animationIdVar) {
    // Stop any existing auto-scroll first
    if (animationIdVar === 'main' && mainViewAutoScrollId) {
        cancelAnimationFrame(mainViewAutoScrollId);
        mainViewAutoScrollId = null;
    } else if (animationIdVar === 'liked' && likedViewAutoScrollId) {
        cancelAnimationFrame(likedViewAutoScrollId);
        likedViewAutoScrollId = null;
    }
    
    const view = document.querySelector(viewSelector);
    if (!view) {
        return;
    }
    
    // Check if view is visible
    const isVisible = view.style.display !== 'none' && window.getComputedStyle(view).display !== 'none';
    if (!isVisible) {
        return;
    }
    
    const scrollContainers = view.querySelectorAll('[data-scroll-container]');
    if (scrollContainers.length === 0) {
        return;
    }
    
    // Setup looping
    setupLooping(scrollContainers);
    
    // Auto-scroll animation loop
    function autoScroll() {
        const view = document.querySelector(viewSelector);
        if (!view) {
            if (animationIdVar === 'main') {
                if (mainViewAutoScrollId) {
                    cancelAnimationFrame(mainViewAutoScrollId);
                    mainViewAutoScrollId = null;
                }
            } else {
                if (likedViewAutoScrollId) {
                    cancelAnimationFrame(likedViewAutoScrollId);
                    likedViewAutoScrollId = null;
                }
            }
            return;
        }
        
        // Check if view is visible
        const isVisible = view.style.display !== 'none' && window.getComputedStyle(view).display !== 'none';
        if (!isVisible) {
            if (animationIdVar === 'main') {
                if (mainViewAutoScrollId) {
                    cancelAnimationFrame(mainViewAutoScrollId);
                    mainViewAutoScrollId = null;
                }
            } else {
                if (likedViewAutoScrollId) {
                    cancelAnimationFrame(likedViewAutoScrollId);
                    likedViewAutoScrollId = null;
                }
            }
            return;
        }
        
        const scrollContainers = view.querySelectorAll('[data-scroll-container]');
        
        scrollContainers.forEach((container, index) => {
            const content = container.querySelector('.scroll-content');
            if (!content) return;
            
            // All columns scroll at the same speed
            let speed = autoScrollSpeed;
            
            // Temporarily disable scroll event to prevent interference
            const wasScrolling = container.scrollTop;
            container.scrollTop += speed;
            
            // Handle looping
            const originalHeight = content.scrollHeight;
            if (container.scrollTop >= originalHeight) {
                container.scrollTop = container.scrollTop - originalHeight;
            }
        });
        
        // Continue animation
        if (animationIdVar === 'main') {
            mainViewAutoScrollId = requestAnimationFrame(autoScroll);
        } else {
            likedViewAutoScrollId = requestAnimationFrame(autoScroll);
        }
    }
    
    // Start auto-scrolling
    if (animationIdVar === 'main') {
        mainViewAutoScrollId = requestAnimationFrame(autoScroll);
    } else {
        likedViewAutoScrollId = requestAnimationFrame(autoScroll);
    }
}

function stopAutoScroll(viewSelector) {
    if (viewSelector === '#main-view') {
        if (mainViewAutoScrollId) {
            cancelAnimationFrame(mainViewAutoScrollId);
            mainViewAutoScrollId = null;
        }
    } else {
        if (likedViewAutoScrollId) {
            cancelAnimationFrame(likedViewAutoScrollId);
            likedViewAutoScrollId = null;
        }
    }
    
    // Remove cloned content
    const view = document.querySelector(viewSelector);
    if (view) {
        const clones = view.querySelectorAll('.scroll-content-clone');
        clones.forEach(clone => clone.remove());
    }
}

// Populate liked colors view
function populateLikedView() {
    const container = document.querySelector('#liked-view');
    if (!container) return;
    
    const columns = container.querySelectorAll('.scroll-column .scroll-content');
    
    // Clear existing content
    columns.forEach(col => col.innerHTML = '');
    
    // Get max slots from the liked bar
    const maxSlots = document.querySelectorAll('.liked-slot').length;
    
    // Create squares for liked colors - distribute in rows for alignment
    const numColumns = columns.length;
    likedColors.forEach((color, index) => {
        const columnIndex = index % numColumns; // Distribute across columns in rows
        const square = createColorSquare(color, true);
        columns[columnIndex].appendChild(square);
    });
    
    // Fill remaining slots with empty boxes - distribute in rows
    const totalLiked = likedColors.length;
    const emptySlotsNeeded = Math.max(0, maxSlots - totalLiked);
    
    for (let i = 0; i < emptySlotsNeeded; i++) {
        const columnIndex = (totalLiked + i) % numColumns;
        const emptySlot = document.createElement('div');
        emptySlot.className = 'scroll-item empty-slot';
        columns[columnIndex].appendChild(emptySlot);
    }
    
    // Start auto-scroll after a short delay to ensure content is rendered
    setTimeout(() => {
        startAutoScroll('#liked-view', 'liked');
    }, 100);
}

// Initialize scroll handlers for a view
function initializeScrollHandlers(viewSelector) {
    const view = document.querySelector(viewSelector);
    if (!view) return;
    
    const scrollContainers = view.querySelectorAll('[data-scroll-container]');
    if (scrollContainers.length === 0) return;
    
    let isSyncing = false;
    let syncTimeout = null;
    
    // Function to sync all columns at the same speed (for row alignment)
    const syncScroll = (baseScrollTop) => {
        if (isSyncing) return;
        isSyncing = true;
        
        // Clear any pending sync
        if (syncTimeout) {
            clearTimeout(syncTimeout);
        }
        
        scrollContainers.forEach((container) => {
            // All columns scroll at the same speed to maintain row alignment
            container.scrollTop = baseScrollTop;
        });
        
        // Reset sync flag quickly
        syncTimeout = setTimeout(() => {
            isSyncing = false;
        }, 5);
    };
    
    // Global wheel event to sync all columns with smooth scrolling
    let lastScrollTop = 0;
    
    // Remove existing wheel listener if any (by using a namespaced handler)
    const wheelHandler = (e) => {
        if (e.deltaY !== 0) {
            // Only handle if the event is for this view's containers
            const target = e.target.closest(viewSelector);
            if (!target) return;
            
            e.preventDefault();
            const firstContainer = scrollContainers[0];
            if (firstContainer) {
                const delta = e.deltaY * 0.8; // Smooth multiplier
                const newScrollTop = firstContainer.scrollTop + delta;
                lastScrollTop = newScrollTop;
                
                // Apply scroll to all columns at the same speed (for row alignment)
                scrollContainers.forEach((container) => {
                    container.scrollTop += delta;
                });
            }
        }
    };
    
    // Add wheel listener to the view container
    view.addEventListener('wheel', wheelHandler, { passive: false });
    
    // Individual column interactions
    scrollContainers.forEach(container => {
        let isDown = false;
        let startY;
        let scrollTop;
        
        // Mouse drag scrolling (vertical) - syncs all columns
        container.addEventListener('mousedown', (e) => {
            isDown = true;
            container.style.cursor = 'grabbing';
            startY = e.pageY - container.offsetTop;
            scrollTop = container.scrollTop;
        });
        
        container.addEventListener('mouseleave', () => {
            isDown = false;
            container.style.cursor = 'grab';
        });
        
        container.addEventListener('mouseup', () => {
            isDown = false;
            container.style.cursor = 'grab';
        });
        
        container.addEventListener('mousemove', (e) => {
            if (!isDown) return;
            e.preventDefault();
            const y = e.pageY - container.offsetTop;
            const walk = (y - startY) * 1.5; // Smooth scroll speed multiplier
            const delta = -walk;
            
            // Apply scroll to all columns at the same speed (for row alignment)
            scrollContainers.forEach((c) => {
                c.scrollTop = scrollTop + delta;
            });
        });
        
        // Touch scrolling - lock all columns together
        let lastSyncScrollTop = container.scrollTop;
        let syncTimeout = null;
        
        // Sync scroll immediately on any scroll event
        container.addEventListener('scroll', () => {
            if (isSyncing) return;
            
            const currentScrollTop = container.scrollTop;
            
            // Clear any pending sync timeout
            if (syncTimeout) {
                clearTimeout(syncTimeout);
            }
            
            // Immediately sync all other columns to this one's scroll position
            isSyncing = true;
            scrollContainers.forEach((c) => {
                if (c !== container) {
                    c.scrollTop = currentScrollTop;
                }
            });
            
            // Reset sync flag after a short delay
            syncTimeout = setTimeout(() => {
                isSyncing = false;
            }, 10);
            
            lastSyncScrollTop = currentScrollTop;
        }, { passive: true });
        
        // Individual wheel on column - syncs all columns at same speed for row alignment
        container.addEventListener('wheel', (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                const delta = e.deltaY * 0.8;
                
                scrollContainers.forEach((c) => {
                    c.scrollTop += delta;
                });
            }
        }, { passive: false });
        
        // Smooth scroll snap
        container.addEventListener('scroll', () => {
            if (isSyncing) return;
            
            const items = container.querySelectorAll('.scroll-item');
            const containerRect = container.getBoundingClientRect();
            const containerCenter = containerRect.top + containerRect.height / 2;
            
            items.forEach(item => {
                const itemRect = item.getBoundingClientRect();
                const itemCenter = itemRect.top + itemRect.height / 2;
                const distance = Math.abs(containerCenter - itemCenter);
                
                if (distance < itemRect.height / 2) {
                    item.style.transform = 'scale(1.02)';
                } else {
                    item.style.transform = 'scale(1)';
                }
            });
        });
    });
    
    // Keyboard navigation - syncs all columns
    const keyHandler = (e) => {
        const firstContainer = scrollContainers[0];
        if (!firstContainer) return;
        
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            const delta = -300;
            
            scrollContainers.forEach((container, index) => {
                let scrollDelta = delta;
                if (index === 0 || index === 2) {
                    scrollDelta = delta * 1.5;
                }
                container.scrollTop += scrollDelta;
            });
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const delta = 300;
            
            scrollContainers.forEach((container, index) => {
                let scrollDelta = delta;
                if (index === 0 || index === 2) {
                    scrollDelta = delta * 1.5;
                }
                container.scrollTop += scrollDelta;
            });
        }
    };
    
    // Only add keyboard handler once globally (it will work for active view)
    // We'll handle this in the main initialization
}

document.addEventListener('DOMContentLoaded', async () => {
    // Handle email confirmation first if present
    await handleEmailConfirmation();

    // Load colors and salons first (they're needed for display)
    try {
        const colors = await loadColors();
        if (!colors || colors.length === 0) {
            console.error('Failed to load colors or no colors available');
            allColors = [];
        } else {
            allColors = colors;
            console.log(`Successfully loaded ${colors.length} colors`);
        }
        window.allColors = allColors; // Make globally accessible for camera.html
    } catch (error) {
        console.error('Error loading colors:', error);
        allColors = [];
    }

    // Load salons before checking auth (needed for salon display)
    const { data: salonsData } = await supabaseClient.from('salons').select('*');
    allSalons = salonsData || [];
    window.likedColors = likedColors; // Make globally accessible

    // Initialize Supabase auth state handling
    handleAuthStateChange();

    // Check if user is already logged in and load their liked colors from Supabase
    const currentUser = await getCurrentUser();
    const loginButton = document.getElementById('login-button');
    
    if (currentUser) {
        const profile = await getCurrentUserProfile();
        if (profile) {
            // Load liked colors from Supabase for logged-in user
            likedColors = profile.liked_colors || [];
            
            // Load preferred salon if set (works on all pages)
            if (profile.preferred_salon) {
                // Find the salon from allSalons and set it
                const foundSalon = allSalons.find(s => s.name === profile.preferred_salon);
                if (foundSalon) {
                    selectedSalon = foundSalon;
                    updateHeaderSalonDisplay(); // This now works on all pages
                }
            }
        }
        
        // Only update account info on settings page
        const isSettingsPage = window.location.pathname.includes('settings.html');
        if (isSettingsPage) {
            const likesCount = await fetchAndCacheUserLikesCount();
            const effectiveLikes = (likesCount !== null && likesCount !== undefined)
                ? likesCount
                : profile?.liked_colors?.length || 0;
            updateAccountInfo(profile, currentUser, effectiveLikes);
        }
        
        // Hide login button if user is already logged in (on all pages)
        if (loginButton) {
            loginButton.style.display = 'none';
        }
    } else {
        // No user logged in - start with empty liked colors
        likedColors = [];

        // Demo mode: pick up this visit's likes and salon from the previous page
        if (!ACCOUNTS_ENABLED) {
            likedColors = demoStore.get('likedColors') || [];
            window.likedColors = likedColors;
            selectedSalon = demoStore.get('salon');
            updateHeaderSalonDisplay();
        }
        
        // Clear the liked colors bar display (only on index page)
        const isIndexPageCheck = !window.location.pathname.includes('camera.html') && !window.location.pathname.includes('settings.html');
        if (isIndexPageCheck) {
            updateLikedColorsBar();
        }
        
        // Show login button if not logged in (on all pages)
        if (loginButton && ACCOUNTS_ENABLED) {
            loginButton.style.display = 'flex';
        }
    }
    
    // Populate columns with sorted colors (only on index page)
    const isIndexPageForPopulate = !window.location.pathname.includes('camera.html') && !window.location.pathname.includes('settings.html');
    if (isIndexPageForPopulate && document.getElementById('main-view') && allColors && allColors.length > 0) {
        // Use refreshMainGrid to ensure salon filtering is applied
        refreshMainGrid();
    }
    
    // Main view now uses a single unified grid, no need for scroll handlers
    // initializeScrollHandlers('#main-view'); // Not needed for unified grid
    
    // Global keyboard navigation (works for active view)
    document.addEventListener('keydown', (e) => {
        const mainView = document.getElementById('main-view');
        const likedView = document.getElementById('liked-view');
        const activeView = mainView && mainView.style.display !== 'none' ? mainView : likedView;
        
        if (!activeView) return;
        
        const scrollContainers = activeView.querySelectorAll('[data-scroll-container]');
        const firstContainer = scrollContainers[0];
        if (!firstContainer) return;
        
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            const delta = -300;
            
            scrollContainers.forEach((container, index) => {
                let scrollDelta = delta;
                if (index === 0 || index === 2) {
                    scrollDelta = delta * 1.5;
                }
                container.scrollTop += scrollDelta;
            });
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const delta = 300;
            
            scrollContainers.forEach((container, index) => {
                let scrollDelta = delta;
                if (index === 0 || index === 2) {
                    scrollDelta = delta * 1.5;
                }
                container.scrollTop += scrollDelta;
            });
        }
    });
    
    // Initialize liked colors bar with dynamic slots (wait for layout)
    setTimeout(() => {
        createDynamicSlots(); // This already calls updateLikedColorsBar()
    }, 100);
    window.addEventListener('resize', handleResize);
    
    // Main view is now a unified grid, no auto-scroll needed
    // setTimeout(() => {
    //     startAutoScroll('#main-view', 'main');
    // }, 1000);
    
    // Navigation to liked colors view
    const navArrow = document.querySelector('.nav-arrow');
    const backButton = document.querySelector('.back-button');
    const settingsBackButton = document.querySelector('.settings-back-button');
    const mainView = document.getElementById('main-view');
    const likedView = document.getElementById('liked-view');
    const settingsView = document.getElementById('settings-view');
    const mainScreen = document.querySelector('.main-screen');
    let isLikedViewActive = false;
    let isSettingsViewActive = false;
    
    function switchToLikedView() {
        stopAutoScroll('#main-view');
        mainView.style.display = 'none';
        likedView.style.display = 'block';
        isLikedViewActive = true;
        mainScreen.classList.add('liked-view-active');
        populateLikedView();
        
        // Initialize scroll handlers for liked view
        setTimeout(() => {
            initializeScrollHandlers('#liked-view');
        }, 100);
    }
    
    function switchToMainView() {
        stopAutoScroll('#liked-view');
        likedView.style.display = 'none';
        if (settingsView) {
            settingsView.style.display = 'none';
        }
        mainView.style.display = 'block';
        isLikedViewActive = false;
        isSettingsViewActive = false;
        mainScreen.classList.remove('liked-view-active');
        mainScreen.classList.remove('settings-view-active');
        // Main view is now a unified grid, no auto-scroll needed
        // setTimeout(() => {
        //     startAutoScroll('#main-view', 'main');
        // }, 100);
    }
    
    if (backButton) {
        backButton.addEventListener('click', () => {
            switchToMainView();
        });
    }
    
    // Action buttons functionality - with extensive null checks
    const filterButton = document.querySelector('[data-action="filter"]');
    const searchButton = document.querySelector('[data-action="search"]');
    const cameraButton = document.querySelector('[data-action="camera"]');
    const settingsButton = document.querySelector('[data-action="settings"]');
    const actionButtonsContainer = document.querySelector('.action-buttons-container');
    let isFilterDropdownOpen = false;
    
    // Log button availability for debugging
    console.log('Buttons found:', {
        filter: !!filterButton,
        search: !!searchButton,
        camera: !!cameraButton,
        settings: !!settingsButton
    });
    
    // Camera button functionality: the live try-on
    if (cameraButton) {
        cameraButton.addEventListener('click', () => {
            window.location.href = 'tryon.html';
        });
    } else {
        console.warn('Camera button not found in DOM');
    }
    
    // Color picker button (camera screens): match a color from a photo
    const pickerButton = document.querySelector('[data-action="picker"]');
    if (pickerButton) {
        pickerButton.addEventListener('click', () => {
            window.location.href = 'camera.html';
        });
    }
    
    // Settings button functionality
    if (settingsButton) {
        if (!ACCOUNTS_ENABLED) {
            settingsButton.title = 'Settings';
            settingsButton.setAttribute('aria-label', 'Settings');
            const settingsIcon = settingsButton.querySelector('.material-icons');
            if (settingsIcon) settingsIcon.textContent = 'settings';
        }
        settingsButton.addEventListener('click', () => {
            window.location.href = 'settings.html';
        });
    } else {
        console.warn('Settings button not found in DOM');
    }
    
    async function switchToSettingsView() {
            stopAutoScroll('#main-view');
            stopAutoScroll('#liked-view');
            mainView.style.display = 'none';
            likedView.style.display = 'none';
            if (settingsView) {
                settingsView.style.display = 'block';
            }
            isLikedViewActive = false;
            isSettingsViewActive = true;
            mainScreen.classList.add('settings-view-active');
    
            // Fetch and update account info
            const user = await getCurrentUser();
            const profile = await getCurrentUserProfile();
            const likesCount = await fetchAndCacheUserLikesCount();
            const effectiveLikes = (likesCount !== null && likesCount !== undefined)
                ? likesCount
                : profile?.liked_colors?.length || 0;
            updateAccountInfo(profile, user, effectiveLikes);
        }
    
        if (settingsBackButton) {
        settingsBackButton.addEventListener('click', () => {
            switchToMainView();
        });
    }

    // Logout button
    const logoutButton = document.getElementById('logout-button');
    if (logoutButton) {
        logoutButton.addEventListener('click', () => {
            signOut();
        });
    }
    
    // Filter dropdown functionality
    if (filterButton) {
        filterButton.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleFilterDropdown();
        });
    } else {
        console.warn('Filter button not found in DOM');
    }
    
    function toggleFilterDropdown() {
        if (isFilterDropdownOpen) {
            closeFilterDropdown();
        } else {
            openFilterDropdown();
        }
    }
    
    function openFilterDropdown() {
        if (isFilterDropdownOpen) return;
        isFilterDropdownOpen = true;
        
        // Create dropdown menu
        const dropdown = document.createElement('div');
        dropdown.className = 'filter-dropdown';
        dropdown.innerHTML = `
            <div class="filter-option" data-filter="all">All colors</div>
            <div class="filter-option" data-filter="glitter">Glitter</div>
            <div class="filter-option" data-filter="creme">Creme</div>
            <div class="filter-option" data-filter="pastel">Pastel</div>
            <div class="filter-option" data-filter="bright">Bright</div>
        `;
        const activeFilter = currentFilter || 'all';
        dropdown.querySelectorAll('.filter-option').forEach(option => {
            option.classList.toggle('selected', option.dataset.filter === activeFilter);
        });
        
        // Position dropdown above the filter button, kept on screen
        const buttonRect = filterButton.getBoundingClientRect();
        const halfMenu = 100;
        const centerX = Math.min(
            Math.max(buttonRect.left + buttonRect.width / 2, halfMenu + 8),
            window.innerWidth - halfMenu - 8
        );
        dropdown.style.bottom = `${window.innerHeight - buttonRect.top + 10}px`;
        dropdown.style.left = `${centerX}px`;
        dropdown.style.transform = 'translateX(-50%)';
        
        document.body.appendChild(dropdown);
        
        // Add click handlers to options
        dropdown.querySelectorAll('.filter-option').forEach(option => {
            option.addEventListener('click', (e) => {
                e.stopPropagation();
                const filterValue = option.dataset.filter;
                applyFilter(filterValue);
                closeFilterDropdown();
            });
        });
        
        // Close dropdown when clicking outside
        const closeHandler = (e) => {
            if (!dropdown.contains(e.target) && e.target !== filterButton) {
                closeFilterDropdown();
                document.removeEventListener('click', closeHandler);
            }
        };
        setTimeout(() => {
            document.addEventListener('click', closeHandler);
        }, 100);
    }
    
    function closeFilterDropdown() {
        const dropdown = document.querySelector('.filter-dropdown');
        if (dropdown) {
            dropdown.remove();
        }
        isFilterDropdownOpen = false;
    }
    
    // Helper function to convert hex to RGB
    function hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16)
        } : null;
    }
    
    // Helper function to convert RGB to HSL
    function rgbToHsl(r, g, b) {
        r /= 255;
        g /= 255;
        b /= 255;
        
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        let h, s, l = (max + min) / 2;
        
        if (max === min) {
            h = s = 0; // achromatic
        } else {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            
            switch (max) {
                case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
                case g: h = ((b - r) / d + 2) / 6; break;
                case b: h = ((r - g) / d + 4) / 6; break;
            }
        }
        
        return { h: h * 360, s: s * 100, l: l * 100 };
    }
    
    // Helper function to get HSL from hex
    function hexToHsl(hex) {
        const rgb = hexToRgb(hex);
        if (!rgb) return { h: 0, s: 0, l: 0 };
        return rgbToHsl(rgb.r, rgb.g, rgb.b);
    }
    
    // Helper function to sort colors by hexcode (gradient)
    function sortColorsByGradient(colors) {
        return [...colors].sort((a, b) => {
            const hslA = hexToHsl(a.hexcode);
            const hslB = hexToHsl(b.hexcode);
            
            // First sort by hue (0-360) for rainbow gradient
            if (Math.abs(hslA.h - hslB.h) > 0.1) {
                return hslA.h - hslB.h;
            }
            
            // If hues are similar, sort by lightness
            if (Math.abs(hslA.l - hslB.l) > 1) {
                return hslA.l - hslB.l;
            }
            
            // If lightness is similar, sort by saturation
            return hslA.s - hslB.s;
        });
    }
    
    // Helper function to calculate color lightness (0-1)
    function getLightness(hex) {
        const rgb = hexToRgb(hex);
        if (!rgb) return 0;
        const max = Math.max(rgb.r, rgb.g, rgb.b);
        const min = Math.min(rgb.r, rgb.g, rgb.b);
        return (max + min) / 2 / 255;
    }
    
    // Helper function to calculate color saturation (0-1)
    function getSaturation(hex) {
        const rgb = hexToRgb(hex);
        if (!rgb) return 0;
        const max = Math.max(rgb.r, rgb.g, rgb.b);
        const min = Math.min(rgb.r, rgb.g, rgb.b);
        const delta = max - min;
        const lightness = (max + min) / 2 / 255;
        if (lightness === 0 || lightness === 1) return 0;
        return delta / (255 - Math.abs(2 * lightness * 255 - 255));
    }
    
    // Filter colors based on filter type
    function filterColors(colors, filterType) {
        if (!filterType || filterType === 'all') {
            return colors;
        }
        
        return colors.filter(color => {
            const name = (color.name || '').toLowerCase();
            
            switch(filterType) {
                case 'glitter':
                    // Strictly check for boolean true only (not string "true" or truthy values)
                    return color.glitter === true && typeof color.glitter === 'boolean';
                
                case 'creme':
                    // Check if name contains creme/cream or if it's a solid non-glitter color
                    const cremeKeywords = ['creme', 'cream', 'smooth', 'solid', 'matte'];
                    return (cremeKeywords.some(keyword => name.includes(keyword)) || 
                           (!color.glitter && !name.includes('shine')));
                
                case 'pastel':
                    // Pastels are light colors (high lightness, low to medium saturation)
                    const lightness = getLightness(color.hexcode);
                    const saturation = getSaturation(color.hexcode);
                    return lightness > 0.7 && saturation < 0.6;
                
                case 'bright':
                    // Bright colors are highly saturated
                    const brightSaturation = getSaturation(color.hexcode);
                    return brightSaturation > 0.6;
                
                default:
                    return true;
            }
        });
    }
    
    // Apply filter to the grid
    function applyFilter(filterType) {
        currentFilter = filterType === 'all' ? null : filterType;
        if (filterButton) filterButton.classList.toggle('is-active', !!currentFilter);
        
        if (!allColors || allColors.length === 0) {
            console.warn('No colors available to filter');
            return;
        }
        
        // Salon, search and filter are combined (and sorted) in one place
        refreshMainGrid();
    }
    
    // Search functionality
    if (searchButton) {
        searchButton.addEventListener('click', () => {
            if (!isSearchActive) {
                activateSearch();
            }
        });
    } else {
        console.warn('Search button not found in DOM');
    }
    
    function activateSearch() {
        isSearchActive = true;
        
        // Hide filter, camera, and settings buttons
        if (filterButton) filterButton.style.display = 'none';
        if (cameraButton) cameraButton.style.display = 'none';
        if (settingsButton) settingsButton.style.display = 'none';
        
        // Get liked bar width for search input (will be defined later in DOMContentLoaded)
        const likedBarForSearch = document.getElementById('liked-colors-bar');
        const likedBarWidth = likedBarForSearch ? likedBarForSearch.offsetWidth : 1200;
        const maxWidth = Math.min(likedBarWidth, 1200);
        
        // Create search input
        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.className = 'search-input';
        searchInput.placeholder = 'Search colors...';
        searchInput.style.width = '0px';
        searchInput.style.opacity = '0';
        
        // Create back arrow button
        const backButton = document.createElement('button');
        backButton.className = 'search-back-button';
        backButton.innerHTML = '<span class="material-icons">arrow_back</span>';
        backButton.addEventListener('click', (e) => {
            e.stopPropagation();
            deactivateSearch();
        });
        
        // Create clear button (X)
        const clearButton = document.createElement('button');
        clearButton.className = 'search-clear-button';
        clearButton.innerHTML = '<span class="material-icons">close</span>';
        clearButton.style.display = 'none';
        clearButton.addEventListener('click', (e) => {
            e.stopPropagation();
            searchInput.value = '';
            clearButton.style.display = 'none';
            // Use centralized filtering function
            refreshMainGrid();
        });
        
        // Replace search button content
        searchButton.innerHTML = '';
        searchButton.appendChild(backButton);
        searchButton.appendChild(searchInput);
        searchButton.appendChild(clearButton);
        searchButton.classList.add('search-active');
        
        // Animate search input expansion
        setTimeout(() => {
            searchInput.style.width = '100%';
            searchInput.style.opacity = '1';
            searchInput.focus();
        }, 10);
        
        // Search functionality with fuzzy matching
        searchInput.addEventListener('input', (e) => {
            const searchTerm = e.target.value.trim();
            
            if (searchTerm.length > 0) {
                clearButton.style.display = 'flex';
                
                // Use centralized filtering function that considers salon, search, and filter
                refreshMainGrid();
            } else {
                clearButton.style.display = 'none';
                // Use centralized filtering function
                refreshMainGrid();
            }
        });
        
        // Close search on Escape key (optional - user can still use back button)
        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                deactivateSearch();
            }
        });
        
        // Don't close search when clicking outside - keep search session open
    }
    
    function deactivateSearch() {
        isSearchActive = false;
        
        // Show filter, camera, and settings buttons
        if (filterButton) filterButton.style.display = 'flex';
        if (cameraButton) cameraButton.style.display = 'flex';
        if (settingsButton) settingsButton.style.display = 'flex';
        
        // Reset search button
        if (searchButton) {
            searchButton.innerHTML = '<span class="material-icons">search</span>';
            searchButton.classList.remove('search-active');
        }
        
        // Show colors based on current filter, or all if no filter
        if (!allColors || allColors.length === 0) {
            console.warn('No colors available to display');
            return;
        }
        
        refreshMainGrid();
    }
    
    // Click on empty area of liked bar to expand/collapse
    const likedBar = document.getElementById('liked-colors-bar');
    const gridContainer = document.getElementById('liked-colors-grid-container');
    
    function populateGridView() {
        if (!gridContainer || !likedBar) return;
        
        gridContainer.innerHTML = '';
        
        // Calculate grid with 4 columns and square items
        const containerHeight = likedBar.offsetHeight - 100; // Account for padding and drag handle
        const containerWidth = likedBar.offsetWidth - 60; // Account for padding
        const gap = 12; // 0.75rem = 12px
        const totalCols = 4; // Always use 4 columns
        
        // Calculate item size to fit 4 columns with gaps
        // Formula: containerWidth = (4 * itemSize) + (3 * gap) + padding
        // Solving for itemSize: itemSize = (containerWidth - 3 * gap) / 4
        const itemSize = Math.floor((containerWidth - (3 * gap)) / 4);
        
        // Calculate how many rows fit in view
        const rowsPerView = Math.max(1, Math.floor((containerHeight + gap) / (itemSize + gap)));
        
        // Show ALL liked colors (full history, not limited to maxSlots)
        const totalLikedColors = likedColors.length;
        
        // Calculate how many rows we need to show all colors (vertical scrolling)
        // Always show at least rowsPerView rows, but more if needed for all colors
        const minRowsNeeded = Math.ceil(totalLikedColors / totalCols);
        const totalRows = Math.max(rowsPerView, minRowsNeeded);
        
        // Calculate total slots in the entire grid (all rows)
        const totalSlots = totalRows * totalCols;
        
        // Create grid items for all liked colors (show full history)
        likedColors.forEach((color, index) => {
            const gridItem = document.createElement('div');
            gridItem.className = 'grid-color-item';
            gridItem.dataset.colorIndex = index;
            
            // Explicitly check for glitter === true (boolean true only)
            const isGlitter = color.glitter === true && typeof color.glitter === 'boolean';
            
            if (isGlitter) {
                // Prefer thumbnail in expanded grid; fallback to local full-size
                const thumbPath = getLocalGlitterThumbPath(color);
                const localImagePath = getLocalGlitterImagePath(color);
                gridItem.style.backgroundColor = color.hexcode;
                registerLazyBackground(gridItem, thumbPath, localImagePath);
            } else {
                // For non-glitter colors, use ONLY the hexcode
                gridItem.style.backgroundColor = color.hexcode;
                gridItem.style.backgroundImage = 'none';
                gridItem.style.backgroundSize = 'auto';
                gridItem.style.backgroundPosition = 'center';
                gridItem.style.backgroundRepeat = 'no-repeat';
            }
            
            gridItem.title = `${color.name} (${color.brand})`;
            
            // Add heart icon to top-left
            const heartIcon = document.createElement('div');
            heartIcon.className = 'heart-icon expanded-grid-heart';
            heartIcon.innerHTML = '♥';
            gridItem.appendChild(heartIcon);

            let holdTimer = null;
            let holdStart = 0;
            let holdTriggered = false;
            let stopOverlay = null;

            const clearHold = () => {
                if (holdTimer) {
                    clearTimeout(holdTimer);
                    holdTimer = null;
                }
            };

            const triggerReleaseAnimation = () => {
                gridItem.classList.remove('like-release');
                void gridItem.offsetWidth;
                gridItem.classList.add('like-release');
                setTimeout(() => gridItem.classList.remove('like-release'), 260);
            };

            // Press-and-hold to unlike from expanded grid
            gridItem.addEventListener('pointerdown', () => {
                holdStart = Date.now();
                holdTriggered = false;
                clearHold();
                if (stopOverlay) stopOverlay();
                stopOverlay = startHoldOverlay(gridItem, LIKE_HOLD_MS);
                holdTimer = setTimeout(() => {
                    holdTriggered = true;
                }, LIKE_HOLD_MS);
            });

            const handleGridHoldRelease = async (e) => {
                if (!holdStart) return;
                const duration = Date.now() - holdStart;
                const shouldToggle = holdTriggered || duration >= LIKE_HOLD_MS;
                clearHold();
                holdStart = 0;
                if (stopOverlay) {
                    stopOverlay();
                    stopOverlay = null;
                }
                if (shouldToggle) {
                    e.preventDefault();
                    e.stopPropagation();
                    const wasLiked = likedColors.some(c => sameColor(c, color));
                    showHoldCompleteIcon(gridItem, !wasLiked);
                    gridItem.dataset.holdLiked = 'true';
                    await toggleLikeColor(color, gridItem, 'liked_view');
                    triggerReleaseAnimation();
                    populateGridView();
                }
            };

            gridItem.addEventListener('pointerup', handleGridHoldRelease);
            gridItem.addEventListener('pointercancel', () => { clearHold(); holdStart = 0; holdTriggered = false; if (stopOverlay) { stopOverlay(); stopOverlay = null; } });
            gridItem.addEventListener('pointerleave', () => { clearHold(); holdStart = 0; holdTriggered = false; if (stopOverlay) { stopOverlay(); stopOverlay = null; } });
            
            // Add click handler to toggle enlarged state
            gridItem.addEventListener('click', (e) => {
                e.stopPropagation();
                if (gridItem.dataset.holdLiked === 'true') {
                    delete gridItem.dataset.holdLiked;
                    return;
                }
                
                // Toggle enlarged state
                const isEnlarged = gridItem.classList.contains('enlarged');
                
                // Remove enlarged class from all other items
                document.querySelectorAll('.grid-color-item.enlarged').forEach(item => {
                    if (item !== gridItem) {
                        item.classList.remove('enlarged');
                    }
                });
                
                // Toggle this item
                if (isEnlarged) {
                    gridItem.classList.remove('enlarged');
                } else {
                    gridItem.classList.add('enlarged');
                    
                    // Show name when enlarged
                    const existingName = document.querySelector('.color-name-display');
                    if (existingName) {
                        existingName.remove();
                    }
                    
                    const nameDisplay = document.createElement('div');
                    nameDisplay.className = 'color-name-display';
                    nameDisplay.textContent = `${color.name} - ${color.brand} (${color.id})`;
                    document.body.appendChild(nameDisplay);
                    
                    setTimeout(() => {
                        nameDisplay.remove();
                    }, 3000);
                }
            });
            
            gridContainer.appendChild(gridItem);
        });
        
        // Fill ALL remaining slots in the entire grid with empty squares (dotted borders)
        // This shows the full grid structure with empty slots
        const emptySlotsNeeded = Math.max(0, totalSlots - totalLikedColors);
        for (let i = 0; i < emptySlotsNeeded; i++) {
            const emptySlot = document.createElement('div');
            emptySlot.className = 'grid-color-item empty-slot';
            gridContainer.appendChild(emptySlot);
        }
        
        // Set grid template to enable vertical scrolling with 250px boxes
        gridContainer.style.gridTemplateColumns = `repeat(${totalCols}, ${itemSize}px)`;
        gridContainer.style.gridTemplateRows = `repeat(${totalRows}, ${itemSize}px)`;
        
        // Don't auto-scroll - let user scroll manually
    }
    
    // Vertical auto-scroll for grid
    let verticalScrollId = null;
    function startVerticalScroll() {
        if (!gridContainer) return;
        
        // Stop any existing scroll
        if (verticalScrollId) {
            cancelAnimationFrame(verticalScrollId);
        }
        
        let scrollPosition = 0;
        const scrollSpeed = 0.3; // pixels per frame
        
        function scroll() {
            if (!gridContainer || !likedBar.classList.contains('expanded')) {
                verticalScrollId = null;
                return;
            }
            
            const maxScroll = gridContainer.scrollHeight - gridContainer.clientHeight;
            
            if (maxScroll > 0) {
                scrollPosition += scrollSpeed;
                
                // Loop back to start when reaching the end
                if (scrollPosition >= maxScroll) {
                    scrollPosition = 0;
                }
                
                gridContainer.scrollTop = scrollPosition;
            }
            
            verticalScrollId = requestAnimationFrame(scroll);
        }
        
        verticalScrollId = requestAnimationFrame(scroll);
    }
    
    function stopVerticalScroll() {
        if (verticalScrollId) {
            cancelAnimationFrame(verticalScrollId);
            verticalScrollId = null;
        }
    }
    
    if (likedBar) {
        // Click anywhere on the bar (except liked color slots) to toggle expansion
        likedBar.addEventListener('click', (e) => {
            // Ignore clicks on liked slots or elements inside them
            if (e.target.closest('.liked-slot') || e.target.closest('.grid-color-item')) {
                return;
            }
            
            const isExpanded = likedBar.classList.contains('expanded');
            
            if (isExpanded) {
                likedBar.classList.remove('expanded');
                stopVerticalScroll();
            } else {
                likedBar.classList.add('expanded');
                populateGridView();
            }
        });
    }

    // Auth Modal Functionality
    const authModal = document.getElementById('auth-modal');
    const closeModalButton = document.getElementById('auth-modal-close');

    if (!closeModalButton) {
        // Auth modal close button missing; modal may be structured differently.
    }

    const signInForm = document.getElementById('sign-in-form');
    const signUpForm = document.getElementById('sign-up-form');

    const showSignUpLink = document.getElementById('show-sign-up');
    const showSignInLink = document.getElementById('show-sign-in');
    const authTitle = document.getElementById('auth-title');

    function showAuthModal() {
        if (authModal) authModal.classList.add('show');
    }

    function hideAuthModal() {
        if (authModal) authModal.classList.remove('show');
    }

    const loginBtn = document.getElementById('login-button');
    if (loginBtn) {
        loginBtn.addEventListener('click', showAuthModal);
    }
    if (closeModalButton) {
        closeModalButton.addEventListener('click', hideAuthModal);
    }
    if (authModal) {
        authModal.addEventListener('click', (e) => {
            if (e.target === authModal) {
                hideAuthModal();
            }
        });
    }

    if (showSignUpLink) {
        showSignUpLink.addEventListener('click', (e) => {
            e.preventDefault();
            if (signInForm) signInForm.style.display = 'none';
            if (signUpForm) signUpForm.style.display = 'flex';
            if (authTitle) authTitle.textContent = 'Sign Up';
        });
    }

    if (showSignInLink) {
        showSignInLink.addEventListener('click', (e) => {
            e.preventDefault();
            if (signUpForm) signUpForm.style.display = 'none';
            if (signInForm) signInForm.style.display = 'flex';
            if (authTitle) authTitle.textContent = 'Sign In';
        });
    }

    if (signInForm) {
        signInForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = document.getElementById('sign-in-email').value;
            const password = document.getElementById('sign-in-password').value;
            const { error } = await signIn(email, password);
            if (error) {
                alert(`Error signing in: ${error.message}`);
            } else {
                hideAuthModal();
            }
        });
    }

    if (signUpForm) {
        signUpForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const name = document.getElementById('sign-up-name')?.value?.trim() ?? '';
            const email = document.getElementById('sign-up-email')?.value?.trim() ?? '';
            const phone = document.getElementById('sign-up-phone')?.value?.trim() ?? '';
            const password = document.getElementById('sign-up-password')?.value ?? '';
            const selectedSalon = document.getElementById('signup-selected-salon')?.value ?? '';

            const { error } = await signUp(email, password, name, phone, selectedSalon || null);

            if (error) {
                alert(`Error signing up: ${error.message}`);
            } else {
                alert('Sign up successful! Please check your email to confirm your account.');
                hideAuthModal();
            }
        });
    }

    // Signup form salon selection functionality
    const signupSalonSearch = document.getElementById('signup-salon-search');
    const signupSalonDropdown = document.getElementById('signup-salon-dropdown');
    const signupSelectedSalon = document.getElementById('signup-selected-salon');
    const signupSelectedSalonDisplay = document.getElementById('signup-selected-salon-display');
    
    // Function to search salons from Supabase with fuzzy matching
    async function searchSignupSalons(searchTerm) {
        try {
            // Get all salons from Supabase
            const { data: salons, error } = await supabaseClient
                .from('salons')
                .select('*');
            
            if (error) {
                console.error('Error fetching salons from Supabase:', error.message);
                return [];
            }
            
            if (!searchTerm || searchTerm.trim() === '') {
                return salons || [];
            }
            
            // Apply fuzzy search to results
            const results = (salons || []).map(salon => {
                const nameMatch = fuzzySearch(searchTerm, salon.name);
                const addressMatch = fuzzySearch(searchTerm, salon.address);
                const cityMatch = fuzzySearch(searchTerm, salon.city);
                
                const bestScore = Math.max(
                    nameMatch.score,
                    addressMatch.score,
                    cityMatch.score
                );
                
                const matches = nameMatch.match || addressMatch.match || cityMatch.match;
                
                return {
                    salon: salon,
                    score: bestScore,
                    matches: matches
                };
            }).filter(result => result.matches)
              .sort((a, b) => b.score - a.score)
              .map(result => result.salon);
            
            return results;
        } catch (error) {
            console.error('Error searching salons:', error);
            return [];
        }
    }
    
    if (signupSalonSearch) {
        signupSalonSearch.addEventListener('focus', async () => {
            // Show all salons when focused
            const allSignupSalons = await searchSignupSalons('');
            displaySignupSalons(allSignupSalons);
        });
        
        signupSalonSearch.addEventListener('input', async (e) => {
            const searchTerm = e.target.value.toLowerCase().trim();
            const results = await searchSignupSalons(searchTerm);
            displaySignupSalons(results);
        });
        
        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (e.target !== signupSalonSearch && !signupSalonDropdown.contains(e.target)) {
                signupSalonDropdown.style.display = 'none';
            }
        });
    }
    
    function displaySignupSalons(salons) {
        if (!signupSalonDropdown) return;
        
        if (salons.length === 0) {
            signupSalonDropdown.innerHTML = '<div style="padding: 1rem; text-align: center; color: #999;">No salons found</div>';
            signupSalonDropdown.style.display = 'block';
            return;
        }
        
        signupSalonDropdown.innerHTML = salons.map(salon => `
            <div class="signup-salon-item" data-salon-name="${salon.name}" data-salon-address="${salon.address}">
                <div style="font-weight: 500;">${salon.name}</div>
                <div style="font-size: 0.85rem; color: #666;">${salon.address}</div>
            </div>
        `).join('');
        
        signupSalonDropdown.style.display = 'block';
        
        // Add click handlers
        signupSalonDropdown.querySelectorAll('.signup-salon-item').forEach(item => {
            item.addEventListener('click', () => {
                const salonName = item.getAttribute('data-salon-name');
                signupSelectedSalon.value = salonName;
                signupSalonSearch.value = '';
                signupSalonDropdown.style.display = 'none';
                signupSelectedSalonDisplay.textContent = salonName;
                signupSelectedSalonDisplay.classList.add('selected');
            });
        });
    }

    
    // Salon functionality
    const salonLocationButton = document.getElementById('salon-location-button');
    const salonModal = document.getElementById('salon-modal');
    const salonModalClose = document.getElementById('salon-modal-close');
    const salonSearchInput = document.getElementById('salon-search-input');
    const salonResults = document.getElementById('salon-results');
    
    // Load salons
    allSalons = await loadSalons();
    
    // Request location permission and sort salons by distance
    let userLocation = null;
    
    async function requestLocationPermission() {
        if (!navigator.geolocation) {
            console.log('Geolocation not supported by browser');
            return null;
        }
        
        return new Promise((resolve) => {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    userLocation = {
                        lat: position.coords.latitude,
                        lng: position.coords.longitude
                    };
                    console.log('Location acquired:', userLocation);
                    resolve(userLocation);
                },
                (error) => {
                    console.log('Location permission denied or unavailable:', error.message);
                    resolve(null);
                }
            );
        });
    }
    
    // Calculate distance between two coordinates (Haversine formula)
    function calculateDistance(lat1, lng1, lat2, lng2) {
        const R = 3959; // Earth's radius in miles
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLng = (lng2 - lng1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                  Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                  Math.sin(dLng / 2) * Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }
    
    // Open salon modal
    if (salonLocationButton) {
        salonLocationButton.addEventListener('click', async () => {
            salonModal.style.display = 'flex';
            
            // Request location permission when opening modal
            if (!userLocation) {
                await requestLocationPermission();
            }
            
            displaySalons(allSalons);
            if (salonSearchInput) {
                salonSearchInput.focus();
            }
        });
    }
    
    // Close salon modal
    if (salonModalClose) {
        salonModalClose.addEventListener('click', () => {
            salonModal.style.display = 'none';
        });
    }
    
    // Close modal when clicking outside
    if (salonModal) {
        salonModal.addEventListener('click', (e) => {
            if (e.target === salonModal) {
                salonModal.style.display = 'none';
            }
        });
    }
    
    // Salon search functionality
    function searchSalons(searchTerm) {
        if (!searchTerm || searchTerm.trim() === '') {
            return allSalons;
        }
        
        const search = searchTerm.toLowerCase().trim();
        return allSalons.filter(salon => {
            const name = (salon.name || '').toLowerCase();
            const city = (salon.city || '').toLowerCase();
            const state = (salon.state || '').toLowerCase();
            const address = (salon.address || '').toLowerCase();
            const brands = (salon.brands || []).join(' ').toLowerCase();
            
            return name.includes(search) || 
                   city.includes(search) || 
                   state.includes(search) || 
                   address.includes(search) ||
                   brands.includes(search);
        });
    }
    
    function displaySalons(salons) {
        if (!salonResults) return;
        
        if (salons.length === 0) {
            salonResults.innerHTML = '<div class="salon-no-results">No salons found</div>';
            return;
        }
        
        // Sort salons - "All Salons" first, then by distance if location available, otherwise alphabetically
        const sortedSalons = [...salons].sort((a, b) => {
            const nameA = (a.name || '').toLowerCase();
            const nameB = (b.name || '').toLowerCase();
            
            // Always keep "All Salons" at the top
            if (nameA === 'all salons') return -1;
            if (nameB === 'all salons') return 1;
            
            // If user location is available and both salons have coordinates, sort by distance
            if (userLocation && a.latitude && a.longitude && b.latitude && b.longitude) {
                const distA = calculateDistance(userLocation.lat, userLocation.lng, a.latitude, a.longitude);
                const distB = calculateDistance(userLocation.lat, userLocation.lng, b.latitude, b.longitude);
                return distA - distB;
            }
            
            // Otherwise sort alphabetically
            return nameA.localeCompare(nameB);
        });
        
        salonResults.innerHTML = sortedSalons.map((salon, index) => {
            const brandsHtml = (salon.brands || []).map(brand => 
                `<span class="salon-brand-tag">${brand}</span>`
            ).join('');
            
            // Calculate distance if location available
            let distanceHtml = '';
            if (userLocation && salon.latitude && salon.longitude) {
                const distance = calculateDistance(userLocation.lat, userLocation.lng, salon.latitude, salon.longitude);
                distanceHtml = `<div class="salon-distance">${distance.toFixed(1)} mi away</div>`;
            }
            
            return `
                <div class="salon-item" data-salon-index="${index}">
                    <div class="salon-name">${salon.name}</div>
                    <div class="salon-location">${salon.city}, ${salon.state}</div>
                    ${distanceHtml}
                    <div class="salon-address">${salon.address}</div>
                    <div class="salon-brands">${brandsHtml}</div>
                </div>
            `;
        }).join('');
        
        // Add click handlers to salon items
        salonResults.querySelectorAll('.salon-item').forEach((item, index) => {
            item.addEventListener('click', () => {
                const salon = sortedSalons[index];
                selectSalon(salon);
            });
        });
    }
    
    function filterColorsBySalon(colors) {
        if (!selectedSalon || !selectedSalon.brands || selectedSalon.brands.length === 0) {
            return colors; // No salon selected or no brands, show all colors
        }
        
        // Filter colors to only include those from brands supported by the salon
        return colors.filter(color => {
            return selectedSalon.brands.includes(color.brand);
        });
    }
    
    function getFilteredColors() {
        // Start with all colors
        let colorsToShow = allColors;
        
        // First, filter by salon brands if a salon is selected
        colorsToShow = filterColorsBySalon(colorsToShow);
        
        // Then, apply search filter if active
        if (isSearchActive) {
            const searchInput = document.querySelector('.search-input');
            if (searchInput && searchInput.value.trim()) {
                const term = searchInput.value.trim();
                colorsToShow = searchColors(term, colorsToShow);
                logSearchEventIfNeeded(term, colorsToShow.length, 'main');
            }
        }
        
        // Finally, apply the selected filter (glitter, creme, etc.)
        if (currentFilter) {
            colorsToShow = filterColors(colorsToShow, currentFilter);
        }
        
        return colorsToShow;
    }
    
    function refreshMainGrid() {
        const filteredColors = getFilteredColors();
        const sortedColors = sortColorsByGradient(filteredColors);
        populateColumns(sortedColors);
    }
    
    function selectSalon(salon) {
        selectedSalon = salon;
        updateHeaderSalonDisplay();
        salonModal.style.display = 'none';
        refreshMainGrid(); // Update the grid with filtered colors
        
        // Save selected salon to Supabase
        saveSalonToProfile(salon);
    }
    
    async function saveSalonToProfile(salon) {
        if (!ACCOUNTS_ENABLED) {
            demoStore.set('salon', salon);
            return;
        }
        const user = await getCurrentUser();
        if (user) {
            const { error } = await supabaseClient
                .from('profiles')
                .update({ preferred_salon: salon.name })
                .eq('id', user.id);
            
            if (error) {
                console.error('Error saving salon preference:', error.message);
            }
        }
    }
    
    // Handle salon search input
    if (salonSearchInput) {
        salonSearchInput.addEventListener('input', (e) => {
            const searchTerm = e.target.value;
            const filteredSalons = searchSalons(searchTerm);
            displaySalons(filteredSalons);
        });
    }
    
    // Initial display of all salons
    if (salonResults && allSalons.length > 0) {
        displaySalons(allSalons);
    }
    
    // If not logged in and not on settings, show tips first,
    // then show the login auth modal once tips are dismissed.
    const isSettingsPage = window.location.pathname.includes('settings.html');
    // Tips are shown once per device; sign-in is offered when someone tries to like a color.
    const tipsKey = 'phea_tips_seen_' + (window.location.pathname.includes('camera.html') ? 'camera' : 'home');
    let tipsSeen = false;
    try { tipsSeen = localStorage.getItem(tipsKey) === '1'; } catch (e) {}
    if (!currentUser && !isSettingsPage && !tipsSeen) {
        const onboardingModal = document.getElementById('onboarding-modal');
        const onboardingClose = document.getElementById('onboarding-close');
        const onboardingGotIt = document.getElementById('onboarding-got-it');

        if (onboardingModal) {
            onboardingModal.classList.add('show');
            const dismiss = () => {
                onboardingModal.classList.remove('show');
                try { localStorage.setItem(tipsKey, '1'); } catch (e) {}
            };
            if (onboardingClose) onboardingClose.onclick = dismiss;
            if (onboardingGotIt) onboardingGotIt.onclick = dismiss;
            onboardingModal.addEventListener('click', (e) => {
                if (e.target === onboardingModal) dismiss();
            }, { once: true });
        }
    }
    
    // Final initialization check - log status for debugging
    console.log('Initialization complete:', {
        colorsLoaded: allColors?.length || 0,
        salonsLoaded: allSalons?.length || 0,
        currentUser: !!currentUser,
        buttonsFound: {
            filter: !!document.querySelector('[data-action="filter"]'),
            search: !!document.querySelector('[data-action="search"]'),
            camera: !!document.querySelector('[data-action="camera"]'),
            settings: !!document.querySelector('[data-action="settings"]')
        }
    });
});