// Load and populate color data
async function loadColors() {
    // Determine the correct path based on the current location
    // For GitHub Pages: if repo is username.github.io/repo-name, use /repo-name/Nail_Colors.json
    // For root GitHub Pages: use /Nail_Colors.json
    // For local development: use ./Nail_Colors.json or Nail_Colors.json
    
    let jsonPath = 'Nail_Colors.json';
    
    // If we're on GitHub Pages (not file://), use absolute path
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
        const pathname = window.location.pathname;
        // Remove index.html if present
        const basePath = pathname.replace(/\/index\.html$/, '') || '/';
        // If we're in a subdirectory (not root), include it in the path
        if (basePath !== '/') {
            jsonPath = basePath + (basePath.endsWith('/') ? '' : '/') + 'Nail_Colors.json';
        } else {
            jsonPath = '/Nail_Colors.json';
        }
    }
    
    try {
        console.log('Fetching JSON from:', jsonPath);
        console.log('Current location:', window.location.href);
        const response = await fetch(jsonPath);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = await response.json();
        console.log('Loaded colors:', data.colors?.length || 0);
        return data.colors || [];
    } catch (error) {
        console.error('Error loading colors:', error);
        console.error('Attempted path:', jsonPath);
        console.error('Current location:', window.location.href);
        console.error('Protocol:', window.location.protocol);
        
        // If absolute path failed and we're on GitHub Pages, try relative path as fallback
        if (jsonPath.startsWith('/') && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
            console.log('Trying fallback relative path...');
            try {
                const fallbackResponse = await fetch('./Nail_Colors.json');
                if (fallbackResponse.ok) {
                    const data = await fallbackResponse.json();
                    console.log('Loaded colors with fallback path:', data.colors?.length || 0);
                    return data.colors || [];
                }
            } catch (fallbackError) {
                console.error('Fallback path also failed:', fallbackError);
            }
        }
        
        return [];
    }
}

// Store liked colors
let likedColors = [];
let showingInfoSquare = null;
let autoScrollInterval = null;
let autoScrollSpeed = 0.15; // Very slow pixels per frame
let mainViewAutoScrollId = null;
let likedViewAutoScrollId = null;

// Calculate and create dynamic slots based on screen size
function createDynamicSlots() {
    const container = document.querySelector('.liked-slots-container');
    const arrow = document.querySelector('.nav-arrow');
    if (!container || !arrow) return;
    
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
        const arrowWidth = arrow.offsetWidth;
        const containerPadding = parseFloat(window.getComputedStyle(container).paddingRight) || 0;
        const barPadding = parseFloat(window.getComputedStyle(bar).paddingLeft) + parseFloat(window.getComputedStyle(bar).paddingRight);
        
        // Available width for slots (from left edge to arrow)
        const availableWidth = barWidth - arrowWidth - containerPadding - barPadding - 20; // Extra margin
        
        // Calculate how many slots can fit
        // Formula: availableWidth = (numSlots * slotSize) + ((numSlots - 1) * gapSize)
        // Solving: numSlots = (availableWidth + gapSize) / (slotSize + gapSize)
        const numSlots = Math.floor((availableWidth + gapSize) / (slotSize + gapSize));
        
        // Remove test slot
        container.removeChild(testSlot);
        
        // Clear existing slots
        container.innerHTML = '';
        
        // Create slots (minimum 3, maximum based on calculation)
        const slotsToCreate = Math.max(3, Math.min(numSlots, 20)); // Cap at 20 for very large screens
        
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

// Create a color square element
function createColorSquare(color, isLikedView = false) {
    const square = document.createElement('div');
    square.className = 'scroll-item';
    square.dataset.colorId = color.id;
    
    // Store color data on the element
    square.colorData = color;
    
    if (color.glitter) {
        // For glitter colors, use the image with 60% zoom
        square.style.backgroundImage = `url(${color.image_url})`;
        square.style.backgroundSize = '166.67%'; // 100% / 0.6 = 166.67% to show 60% of image
        square.style.backgroundPosition = 'center';
        square.style.backgroundRepeat = 'no-repeat';
        // Fallback to hexcode in case image fails to load
        square.style.backgroundColor = color.hexcode;
    } else {
        // For non-glitter colors, use the hexcode
        square.style.backgroundColor = color.hexcode;
    }
    
    // Add heart icon (always visible in liked view, conditional in main view)
    const heartIcon = document.createElement('div');
    heartIcon.className = 'heart-icon';
    heartIcon.innerHTML = '♥';
    square.appendChild(heartIcon);
    
    // Add color info overlay
    const infoDiv = document.createElement('div');
    infoDiv.className = 'color-info';
    infoDiv.innerHTML = `<strong>${color.name}</strong><br>${color.brand} - ${color.id}`;
    square.appendChild(infoDiv);
    
    // Add title for hover tooltip
    square.title = `${color.name} (${color.brand})`;
    
    // Check if this color is liked
    const isLiked = likedColors.some(c => c.id === color.id);
    if (isLiked) {
        square.classList.add('liked');
    }
    
    // Single click to show info
    let clickTimer = null;
    square.addEventListener('click', (e) => {
        // Don't trigger if clicking on heart icon in liked view
        if (isLikedView && e.target.classList.contains('heart-icon')) {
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
    
    // Double click to like (only in main view)
    if (!isLikedView) {
        square.addEventListener('dblclick', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleLikeColor(color, square);
        });
    } else {
        // In liked view, double-click heart to unlike
        heartIcon.addEventListener('dblclick', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            toggleLikeColor(color, square);
            // Remove from liked view and refresh
            populateLikedView();
        });
        
        // Also allow double-click on the square itself in liked view
        square.addEventListener('dblclick', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleLikeColor(color, square);
            populateLikedView();
        });
    }
    
    return square;
}

// Toggle like status of a color
function toggleLikeColor(color, square) {
    const index = likedColors.findIndex(c => c.id === color.id);
    const maxSlots = document.querySelectorAll('.liked-slot').length;
    
    if (index === -1) {
        // Like the color
        if (likedColors.length < maxSlots) {
            likedColors.push(color);
            square.classList.add('liked');
            updateLikedColorsBar();
            
            // Update all squares with this color in main view
            const allSquares = document.querySelectorAll(`[data-color-id="${color.id}"]`);
            allSquares.forEach(sq => sq.classList.add('liked'));
        } else {
            // Replace the oldest liked color
            const oldestColor = likedColors.shift();
            const oldestSquare = document.querySelector(`[data-color-id="${oldestColor.id}"]`);
            if (oldestSquare) {
                oldestSquare.classList.remove('liked');
            }
            likedColors.push(color);
            square.classList.add('liked');
            updateLikedColorsBar();
            
            // Update all squares with this color in main view
            const allSquares = document.querySelectorAll(`[data-color-id="${color.id}"]`);
            allSquares.forEach(sq => sq.classList.add('liked'));
        }
    } else {
        // Unlike the color
        likedColors.splice(index, 1);
        square.classList.remove('liked');
        updateLikedColorsBar();
        
        // Update all squares with this color in main view
        const allSquares = document.querySelectorAll(`[data-color-id="${color.id}"]`);
        allSquares.forEach(sq => sq.classList.remove('liked'));
        
        // If we're in liked view, refresh it
        const likedView = document.getElementById('liked-view');
        if (likedView && likedView.style.display !== 'none') {
            populateLikedView(); // This will restart auto-scroll
        }
    }
}

// Update the liked colors bar
function updateLikedColorsBar() {
    const slots = document.querySelectorAll('.liked-slot');
    slots.forEach((slot, index) => {
        if (index < likedColors.length) {
            const color = likedColors[index];
            slot.classList.add('filled');
            
            if (color.glitter) {
                slot.style.backgroundImage = `url(${color.image_url})`;
                slot.style.backgroundSize = '166.67%';
                slot.style.backgroundPosition = 'center';
                slot.style.backgroundRepeat = 'no-repeat';
                slot.style.backgroundColor = color.hexcode;
            } else {
                slot.style.backgroundColor = color.hexcode;
                slot.style.backgroundImage = 'none';
            }
            
            slot.title = `${color.name} (${color.brand})`;
        } else {
            slot.classList.remove('filled');
            slot.style.backgroundColor = '#f5f5f5';
            slot.style.backgroundImage = 'none';
            slot.title = '';
        }
    });
}

// Populate columns with colors
function populateColumns(colors, containerSelector = '#main-view') {
    const container = document.querySelector(containerSelector);
    if (!container) return;
    
    const columns = container.querySelectorAll('.scroll-column .scroll-content');
    const numColumns = columns.length;
    
    console.log('Populating columns:', numColumns, 'columns with', colors.length, 'colors');
    
    if (columns.length === 0) {
        console.error('No columns found!');
        return;
    }
    
    if (colors.length === 0) {
        console.warn('No colors to display!');
        return;
    }
    
    const isLikedView = containerSelector === '#liked-view';
    
    // Distribute colors across columns
    colors.forEach((color, index) => {
        const columnIndex = index % numColumns;
        const square = createColorSquare(color, isLikedView);
        columns[columnIndex].appendChild(square);
    });
    
    console.log('Finished populating columns');
    
    // Setup looping for main view
    if (containerSelector === '#main-view') {
        const scrollContainers = container.querySelectorAll('[data-scroll-container]');
        setupLooping(scrollContainers);
    }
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
            
            // Get scroll speed (left and right columns scroll faster)
            let speed = autoScrollSpeed;
            if (index === 0 || index === 2) {
                speed = autoScrollSpeed * 1.5;
            }
            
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
    
    // Create squares for liked colors
    likedColors.forEach((color, index) => {
        const columnIndex = index % 3; // Distribute across 3 columns
        const square = createColorSquare(color, true);
        columns[columnIndex].appendChild(square);
    });
    
    // Fill remaining slots with empty boxes
    const totalLiked = likedColors.length;
    const emptySlotsNeeded = Math.max(0, maxSlots - totalLiked);
    
    for (let i = 0; i < emptySlotsNeeded; i++) {
        const columnIndex = (totalLiked + i) % 3;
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
    
    // Function to sync all columns with different speeds for left/right columns
    const syncScroll = (baseScrollTop) => {
        if (isSyncing) return;
        isSyncing = true;
        
        scrollContainers.forEach((container, index) => {
            let scrollTop = baseScrollTop;
            
            // Left column (index 0) and right column (index 2) scroll faster
            // Middle column (index 1) scrolls at normal speed
            if (index === 0 || index === 2) {
                // Left and right columns scroll 1.5x faster
                scrollTop = baseScrollTop * 1.5;
            }
            
            // Direct assignment for smoother performance
            container.scrollTop = scrollTop;
        });
        
        requestAnimationFrame(() => {
            isSyncing = false;
        });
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
                
                // Apply scroll with different speeds for each column
                scrollContainers.forEach((container, index) => {
                    let scrollDelta = delta;
                    
                    // Left and right columns scroll 1.5x faster
                    if (index === 0 || index === 2) {
                        scrollDelta = delta * 1.5;
                    }
                    
                    container.scrollTop += scrollDelta;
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
            
            // Apply scroll with different speeds for each column
            scrollContainers.forEach((c, index) => {
                let scrollDelta = delta;
                
                // Left and right columns scroll 1.5x faster
                if (index === 0 || index === 2) {
                    scrollDelta = delta * 1.5;
                }
                
                c.scrollTop = scrollTop + scrollDelta;
            });
        });
        
        // Touch scrolling - optimized for mobile smoothness
        // Let native scrolling handle momentum, just sync columns smoothly
        let touchStartY = 0;
        let touchScrollTop = 0;
        let isTouching = false;
        let rafId = null;
        
        container.addEventListener('touchstart', (e) => {
            isTouching = true;
            touchStartY = e.touches[0].pageY;
            touchScrollTop = container.scrollTop;
            
            // Cancel any pending animation
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
        }, { passive: true });
        
        container.addEventListener('touchmove', (e) => {
            if (!isTouching) return;
            
            const touchY = e.touches[0].pageY;
            const diff = touchStartY - touchY;
            const delta = diff;
            
            // Use requestAnimationFrame for smooth syncing
            if (rafId) cancelAnimationFrame(rafId);
            
            rafId = requestAnimationFrame(() => {
                scrollContainers.forEach((c, index) => {
                    let scrollDelta = delta;
                    
                    // Left and right columns scroll 1.5x faster
                    if (index === 0 || index === 2) {
                        scrollDelta = delta * 1.5;
                    }
                    
                    c.scrollTop = touchScrollTop + scrollDelta;
                });
            });
        }, { passive: true });
        
        container.addEventListener('touchend', () => {
            isTouching = false;
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
        }, { passive: true });
        
        // Individual wheel on column - syncs all columns
        container.addEventListener('wheel', (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                const columnIndex = Array.from(scrollContainers).indexOf(container);
                const delta = e.deltaY * 0.8;
                
                scrollContainers.forEach((c, index) => {
                    let scrollDelta = delta;
                    if (index === 0 || index === 2) {
                        scrollDelta = delta * 1.5;
                    }
                    c.scrollTop += scrollDelta;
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

// Smooth vertical scrolling with synchronized columns
document.addEventListener('DOMContentLoaded', async () => {
    // Load colors and populate columns
    const colors = await loadColors();
    populateColumns(colors);
    
    // Initialize scroll handlers for main view
    initializeScrollHandlers('#main-view');
    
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
        createDynamicSlots();
    }, 100);
    window.addEventListener('resize', handleResize);
    
    // Start auto-scroll for main view after content is loaded
    setTimeout(() => {
        startAutoScroll('#main-view', 'main');
    }, 1000);
    
    // Navigation to liked colors view
    const navArrow = document.querySelector('.nav-arrow');
    const backButton = document.querySelector('.back-button');
    const mainView = document.getElementById('main-view');
    const likedView = document.getElementById('liked-view');
    const mainScreen = document.querySelector('.main-screen');
    let isLikedViewActive = false;
    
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
        mainView.style.display = 'block';
        isLikedViewActive = false;
        mainScreen.classList.remove('liked-view-active');
        // Restart main view auto-scroll
        setTimeout(() => {
            startAutoScroll('#main-view', 'main');
        }, 100);
    }
    
    if (navArrow) {
        navArrow.addEventListener('click', () => {
            if (!isLikedViewActive) {
                switchToLikedView();
            } else {
                switchToMainView();
            }
        });
    }
    
    if (backButton) {
        backButton.addEventListener('click', () => {
            switchToMainView();
        });
    }
    
    // Filter button functionality
    const filterButton = document.getElementById('filter-button');
    const filterDropdown = document.getElementById('filter-dropdown');
    const filterOptions = document.querySelectorAll('.filter-option');
    let currentFilter = null;
    
    if (filterButton && filterDropdown) {
        // Toggle dropdown on button click
        filterButton.addEventListener('click', (e) => {
            e.stopPropagation();
            filterDropdown.classList.toggle('show');
            filterButton.classList.toggle('active');
        });
        
        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (!filterButton.contains(e.target) && !filterDropdown.contains(e.target)) {
                filterDropdown.classList.remove('show');
                filterButton.classList.remove('active');
            }
        });
        
        // Handle filter option clicks
        filterOptions.forEach(option => {
            option.addEventListener('click', (e) => {
                e.stopPropagation();
                
                // Remove active class from all options
                filterOptions.forEach(opt => opt.classList.remove('active'));
                
                // Add active class to clicked option
                option.classList.add('active');
                
                // Get filter value
                currentFilter = option.dataset.filter;
                
                // Close dropdown
                filterDropdown.classList.remove('show');
                filterButton.classList.remove('active');
                
                // Here you can add filtering logic based on currentFilter
                console.log('Filter selected:', currentFilter);
            });
        });
    }
});

