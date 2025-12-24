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
function createColorSquare(color) {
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
    
    // Add color info overlay
    const infoDiv = document.createElement('div');
    infoDiv.className = 'color-info';
    infoDiv.innerHTML = `<strong>${color.name}</strong><br>${color.brand} - ${color.id}`;
    square.appendChild(infoDiv);
    
    // Add title for hover tooltip
    square.title = `${color.name} (${color.brand})`;
    
    // Single click to show info
    let clickTimer = null;
    square.addEventListener('click', (e) => {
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
    
    // Double click to like
    square.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleLikeColor(color, square);
    });
    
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
        }
    } else {
        // Unlike the color
        likedColors.splice(index, 1);
        square.classList.remove('liked');
        updateLikedColorsBar();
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
function populateColumns(colors) {
    const columns = document.querySelectorAll('.scroll-column .scroll-content');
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
    
    // Distribute colors across columns
    colors.forEach((color, index) => {
        const columnIndex = index % numColumns;
        const square = createColorSquare(color);
        columns[columnIndex].appendChild(square);
    });
    
    console.log('Finished populating columns');
}

// Smooth vertical scrolling with synchronized columns
document.addEventListener('DOMContentLoaded', async () => {
    // Load colors and populate columns
    const colors = await loadColors();
    populateColumns(colors);
    
    const scrollContainers = document.querySelectorAll('[data-scroll-container]');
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
    
    document.addEventListener('wheel', (e) => {
        if (e.deltaY !== 0) {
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
    }, { passive: false });
    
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
        
        // Touch scrolling with momentum (vertical) - syncs all columns
        let touchStartY = 0;
        let touchScrollTop = 0;
        let isTouching = false;
        
        container.addEventListener('touchstart', (e) => {
            isTouching = true;
            touchStartY = e.touches[0].pageY;
            touchScrollTop = container.scrollTop;
        });
        
        container.addEventListener('touchmove', (e) => {
            if (!isTouching) return;
            const touchY = e.touches[0].pageY;
            const diff = touchStartY - touchY;
            const delta = diff;
            
            // Apply scroll with different speeds for each column
            scrollContainers.forEach((c, index) => {
                let scrollDelta = delta;
                
                // Left and right columns scroll 1.5x faster
                if (index === 0 || index === 2) {
                    scrollDelta = delta * 1.5;
                }
                
                c.scrollTop = touchScrollTop + scrollDelta;
            });
        });
        
        container.addEventListener('touchend', () => {
            isTouching = false;
        });
        
        // Individual wheel on column - syncs all columns
        container.addEventListener('wheel', (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                const delta = e.deltaY * 0.8;
                
                // Apply scroll with different speeds for each column
                scrollContainers.forEach((c, index) => {
                    let scrollDelta = delta;
                    
                    // Left and right columns scroll 1.5x faster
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
    document.addEventListener('keydown', (e) => {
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
});

