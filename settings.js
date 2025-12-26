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

    let cachedUserLikesCount = null;

    async function fetchAndCacheUserLikesCount() {
        try {
            const user = await getCurrentUser();
            if (!user) return 0;
            const { count, error } = await supabaseClient
                .from('user_likes')
                .select('polish_id', { count: 'exact', head: true })
                .eq('user_id', user.id);
            if (error) {
                console.warn('getUserLikesCount (settings) error:', error.message);
                return 0;
            }
            cachedUserLikesCount = typeof count === 'number' ? count : 0;
            return cachedUserLikesCount;
        } catch (err) {
            console.warn('getUserLikesCount (settings) failed:', err?.message || err);
            return 0;
        }
    }

    function updateAccountInfo(profile, user, likedCountOverride = null) {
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
            const likedCount = likedCountOverride !== null && likedCountOverride !== undefined
                ? likedCountOverride
                : profile.liked_colors?.length || 0;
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

    let allSalons = [];
    let currentProfile = null;

    document.addEventListener('DOMContentLoaded', async () => {
        async function userHasAnyActions(userId) {
            try {
                if (!userId) return false;
                const { count: likesCount, error: likesErr } = await supabaseClient
                    .from('user_likes')
                    .select('polish_id', { count: 'exact', head: true })
                    .eq('user_id', userId);
                if (!likesErr && likesCount && likesCount > 0) return true;

                const { count: picksCount, error: picksErr } = await supabaseClient
                    .from('user_color_picks')
                    .select('id', { count: 'exact', head: true })
                    .eq('user_id', userId);
                if (!picksErr && picksCount && picksCount > 0) return true;

                const { count: eventsCount, error: eventsErr } = await supabaseClient
                    .from('events')
                    .select('id', { count: 'exact', head: true })
                    .eq('user_id', userId);
                if (!eventsErr && eventsCount && eventsCount > 0) return true;

                return false;
            } catch (err) {
                console.warn('userHasAnyActions (settings) check failed:', err?.message || err);
                return false;
            }
        }

        async function maybeShowOnboarding(userId) {
            try {
                const onboardingModal = document.getElementById('onboarding-modal');
                const onboardingClose = document.getElementById('onboarding-close');
                const onboardingGotIt = document.getElementById('onboarding-got-it');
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
                console.error('Onboarding modal error (settings):', e);
            }
        }
        // Check if user is logged in
        const currentUser = await getCurrentUser();
        const loginButton = document.getElementById('login-button');
        const salonLocationButton = document.getElementById('salon-location-button');
        
        if (currentUser) {
            const profile = await getCurrentUserProfile();
            currentProfile = profile;
            const likesCount = await fetchAndCacheUserLikesCount();
            const effectiveLikes = (likesCount !== null && likesCount !== undefined)
                ? likesCount
                : profile?.liked_colors?.length || 0;
            updateAccountInfo(profile, currentUser, effectiveLikes);
            maybeShowOnboarding(currentUser.id);
            
            // Update salon location button with preferred salon
            if (profile?.preferred_salon && salonLocationButton) {
                salonLocationButton.innerHTML = `
                    <span class="material-icons location-icon">location_on</span>
                    <span>${profile.preferred_salon}</span>
                `;
            }
            
            // Hide login button if user is already logged in
            if (loginButton) {
                loginButton.style.display = 'none';
            }
        } else {
            // Redirect to main page if not logged in
            window.location.href = 'index.html';
        }

        // Load salons for dropdown
        loadAllSalons();

        // Logout button
        const logoutButton = document.getElementById('logout-button');
        if (logoutButton) {
            logoutButton.addEventListener('click', signOut);
        }

        // Edit Profile button and modal
        const editProfileButton = document.getElementById('edit-profile-button');
        const editProfileModal = document.getElementById('edit-profile-modal');
        const editProfileCancel = document.getElementById('edit-profile-cancel');
        const editProfileForm = document.getElementById('edit-profile-form');

        if (editProfileButton) {
            editProfileButton.addEventListener('click', () => {
                // Populate form with current values
                document.getElementById('edit-name').value = currentProfile?.name || '';
                document.getElementById('edit-phone').value = currentProfile?.phone || '';
                document.getElementById('edit-salon').value = currentProfile?.preferred_salon || '';
                editProfileModal.classList.add('show');
            });
        }

        if (editProfileCancel) {
            editProfileCancel.addEventListener('click', () => {
                editProfileModal.classList.remove('show');
            });
        }

        if (editProfileForm) {
            editProfileForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await saveProfileChanges();
            });
        }

        // Change Password button and modal
        const changePasswordButton = document.getElementById('change-password-button');
        const changePasswordModal = document.getElementById('change-password-modal');
        const changePasswordCancel = document.getElementById('change-password-cancel');
        const changePasswordForm = document.getElementById('change-password-form');

        if (changePasswordButton) {
            changePasswordButton.addEventListener('click', () => {
                changePasswordModal.classList.add('show');
            });
        }

        if (changePasswordCancel) {
            changePasswordCancel.addEventListener('click', () => {
                changePasswordModal.classList.remove('show');
            });
        }

        if (changePasswordForm) {
            changePasswordForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await handleChangePassword();
            });
        }

        // Salon search in edit profile
        const salonInput = document.getElementById('edit-salon');
        if (salonInput) {
            salonInput.addEventListener('input', async (e) => {
                const searchTerm = e.target.value.trim();
                if (searchTerm.length > 0) {
                    const results = await searchSalons(searchTerm);
                    displaySalonDropdown(results, 'edit-salon-dropdown');
                } else {
                    document.getElementById('edit-salon-dropdown').innerHTML = '';
                }
            });
        }
    });

    async function loadAllSalons() {
        const { data, error } = await supabaseClient
            .from('salons')
            .select('*')
            .order('name');

        if (error) {
            console.error('Error loading salons:', error.message);
        } else {
            allSalons = data || [];
        }
    }

    async function searchSalons(searchTerm) {
        const filtered = allSalons.filter(salon =>
            salon.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            salon.city?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            salon.address?.toLowerCase().includes(searchTerm.toLowerCase())
        );
        return filtered.slice(0, 10);
    }

    function displaySalonDropdown(salons, dropdownId) {
        const dropdown = document.getElementById(dropdownId);
        dropdown.innerHTML = '';

        salons.forEach(salon => {
            const item = document.createElement('div');
            item.className = 'dropdown-item';
            item.textContent = `${salon.name}${salon.city ? ` - ${salon.city}` : ''}`;
            item.addEventListener('click', () => {
                document.getElementById('edit-salon').value = salon.name;
                dropdown.innerHTML = '';
            });
            dropdown.appendChild(item);
        });
    }

    async function saveProfileChanges() {
        const name = document.getElementById('edit-name').value.trim();
        const phone = document.getElementById('edit-phone').value.trim();
        const preferredSalon = document.getElementById('edit-salon').value.trim();

        if (!name) {
            alert('Name is required');
            return;
        }

        const user = await getCurrentUser();
        if (!user) {
            alert('User not logged in');
            return;
        }

        const { error } = await supabaseClient
            .from('profiles')
            .update({
                name,
                phone,
                preferred_salon: preferredSalon || null
            })
            .eq('id', user.id);

        if (error) {
            alert(`Error saving profile: ${error.message}`);
            console.error('Error:', error);
        } else {
            alert('Profile updated successfully!');
            // Reload profile and close modal
            currentProfile = await getCurrentUserProfile();
            const currentUser = await getCurrentUser();
            const likesCount = cachedUserLikesCount ?? await fetchAndCacheUserLikesCount();
            const effectiveLikes = (likesCount !== null && likesCount !== undefined)
                ? likesCount
                : currentProfile?.liked_colors?.length || 0;
            updateAccountInfo(currentProfile, currentUser, effectiveLikes);
            document.getElementById('edit-profile-modal').classList.remove('show');
        }
    }

    async function handleChangePassword() {
        const currentPassword = document.getElementById('current-password').value;
        const newPassword = document.getElementById('new-password').value;
        const confirmPassword = document.getElementById('confirm-password').value;

        if (!currentPassword || !newPassword || !confirmPassword) {
            alert('All fields are required');
            return;
        }

        if (newPassword !== confirmPassword) {
            alert('New passwords do not match');
            return;
        }

        if (newPassword.length < 6) {
            alert('New password must be at least 6 characters');
            return;
        }

        const user = await getCurrentUser();
        if (!user) {
            alert('User not logged in');
            return;
        }

        // Update password
        const { error } = await supabaseClient.auth.updateUser({
            password: newPassword
        });

        if (error) {
            alert(`Error changing password: ${error.message}`);
            console.error('Error:', error);
        } else {
            alert('Password changed successfully!');
            // Clear form and close modal
            document.getElementById('change-password-form').reset();
            document.getElementById('change-password-modal').classList.remove('show');
        }
    }
