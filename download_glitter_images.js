// Browser-based script to download all glitter color images
// Run this in the browser console on your website

(async function downloadGlitterImages() {
    // Load colors from JSON
    const response = await fetch('Nail_Colors.json');
    const data = await response.json();
    
    // Filter glitter colors
    const glitterColors = data.colors.filter(color => color.glitter === true);
    
    console.log(`Found ${glitterColors.length} glitter colors`);
    
    // Create download links for each image
    glitterColors.forEach((color, index) => {
        setTimeout(() => {
            const link = document.createElement('a');
            link.href = color.image_url;
            link.download = `${color.brand}_${color.id}_${color.name.replace(/[^a-z0-9]/gi, '_')}.${color.image_url.split('.').pop().split('?')[0]}`;
            link.target = '_blank';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            console.log(`Downloaded ${index + 1}/${glitterColors.length}: ${color.name}`);
        }, index * 100); // Stagger downloads
    });
    
    console.log('Download process started. Check your browser downloads folder.');
})();

