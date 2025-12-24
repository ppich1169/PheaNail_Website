// Load and populate color data
async function loadColors() {
    try {
        const response = await fetch('Nail_Colors.json');
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = await response.json();
        console.log('Loaded colors:', data.colors?.length || 0);
        return data.colors || [];
    } catch (error) {
        console.error('Error loading colors:', error);
        return [];
    }
}

// Create a color square element
function createColorSquare(color) {
    const square = document.createElement('div');
    square.className = 'scroll-item';
    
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
    
    // Add title for hover tooltip
    square.title = `${color.name} (${color.brand})`;
    
    return square;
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
    
    // Function to sync all columns
    const syncScroll = (scrollTop) => {
        if (isSyncing) return;
        isSyncing = true;
        scrollContainers.forEach(container => {
            container.scrollTop = scrollTop;
        });
        requestAnimationFrame(() => {
            isSyncing = false;
        });
    };
    
    // Global wheel event to sync all columns
    document.addEventListener('wheel', (e) => {
        if (e.deltaY !== 0) {
            e.preventDefault();
            const firstContainer = scrollContainers[0];
            if (firstContainer) {
                const newScrollTop = firstContainer.scrollTop + e.deltaY;
                syncScroll(newScrollTop);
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
            const walk = (y - startY) * 2; // Scroll speed multiplier
            const newScrollTop = scrollTop - walk;
            syncScroll(newScrollTop);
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
            const newScrollTop = touchScrollTop + diff;
            syncScroll(newScrollTop);
        });
        
        container.addEventListener('touchend', () => {
            isTouching = false;
        });
        
        // Individual wheel on column - syncs all columns
        container.addEventListener('wheel', (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                const newScrollTop = container.scrollTop + e.deltaY;
                syncScroll(newScrollTop);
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
            const newScrollTop = firstContainer.scrollTop - 300;
            syncScroll(newScrollTop);
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const newScrollTop = firstContainer.scrollTop + 300;
            syncScroll(newScrollTop);
        }
    });
});

