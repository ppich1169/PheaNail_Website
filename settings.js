// ------------------------------------------------
// SUPABASE INITIALIZATION
// ------------------------------------------------

const SUPABASE_URL = 'https://rgpulmdddddiqghywjru.supabase.co';
const SUPABASE_KEY = 'sb_publishable_KyeelcK5jHgrRJENADF99A_Pimquomh';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ------------------------------------------------
// SUPABASE AUTH & DATA FUNCTIONS
// ------------------------------------------------

async function getCurrentUser() {
    const { data: { user } } = await supabaseClient.auth.getUser();
    return user;
}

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

async function signOut() {
    const { error } = await supabaseClient.auth.signOut();
    if (error) {
        console.error('Error signing out:', error.message);
    } else {
        // Redirect to main page after logout
        window.location.href = 'index.html';
    }
}

function updateAccountInfo(profile, user) {
    const nameEl = document.getElementById('account-name');
    const emailEl = document.getElementById('account-email');
    const phoneEl = document.getElementById('account-phone');
    const salonEl = document.getElementById('account-salon');
    const likedCountEl = document.getElementById('account-liked-count');

    if (user && profile) {
        nameEl.textContent = profile.name || 'N/A';
        emailEl.textContent = user.email || 'N/A';
        phoneEl.textContent = profile.phone || 'N/A';
        salonEl.textContent = profile.preferred_salon || 'Not selected';
        const likedCount = profile.liked_colors?.length || 0;
        likedCountEl.textContent = `${likedCount} ${likedCount === 1 ? 'color' : 'colors'}`;
    } else {
        nameEl.textContent = 'User Name';
        emailEl.textContent = 'user@example.com';
        phoneEl.textContent = '(555) 123-4567';
        salonEl.textContent = 'Not selected';
        likedCountEl.textContent = '0 colors';
    }
}

// ------------------------------------------------
// PAGE INITIALIZATION
// ------------------------------------------------

document.addEventListener('DOMContentLoaded', async () => {
    // Check if user is logged in
    const currentUser = await getCurrentUser();
    const loginButton = document.getElementById('login-button');
    
    if (currentUser) {
        console.log('User logged in:', currentUser.email);
        const profile = await getCurrentUserProfile();
        console.log('Profile loaded:', profile);
        console.log('Phone:', profile?.phone);
        console.log('Preferred Salon:', profile?.preferred_salon);
        updateAccountInfo(profile, currentUser);
        
        // Hide login button if user is already logged in
        if (loginButton) {
            loginButton.style.display = 'none';
        }
    } else {
        console.log('No user logged in, redirecting to index.html');
        // Redirect to main page if not logged in
        window.location.href = 'index.html';
    }

    // Logout button
    const logoutButton = document.getElementById('logout-button');
    if (logoutButton) {
        logoutButton.addEventListener('click', signOut);
    }
});
