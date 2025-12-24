// Smooth vertical scrolling with synchronized columns
document.addEventListener('DOMContentLoaded', () => {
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

