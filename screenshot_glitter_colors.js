const https = require('https');
const http = require('http');
const fs = require('fs').promises;
const path = require('path');
const { URL } = require('url');

async function downloadImage(url, filepath) {
    return new Promise((resolve, reject) => {
        const protocol = url.startsWith('https') ? https : http;
        
        protocol.get(url, (response) => {
            if (response.statusCode === 301 || response.statusCode === 302) {
                // Handle redirects
                return downloadImage(response.headers.location, filepath)
                    .then(resolve)
                    .catch(reject);
            }
            
            if (response.statusCode !== 200) {
                reject(new Error(`Failed to download: ${response.statusCode}`));
                return;
            }
            
            const fileStream = require('fs').createWriteStream(filepath);
            response.pipe(fileStream);
            
            fileStream.on('finish', () => {
                fileStream.close();
                resolve();
            });
            
            fileStream.on('error', reject);
        }).on('error', reject);
    });
}

async function downloadGlitterColorImages() {
    // Read the JSON file
    const jsonData = await fs.readFile('Nail_Colors.json', 'utf8');
    const data = JSON.parse(jsonData);
    
    // Filter colors with glitter = true
    const glitterColors = data.colors.filter(color => color.glitter === true);
    
    console.log(`Found ${glitterColors.length} glitter colors to download`);
    
    // Create images directory
    const imagesDir = path.join(__dirname, 'glitter_images');
    try {
        await fs.mkdir(imagesDir, { recursive: true });
    } catch (error) {
        // Directory might already exist
    }
    
    // Process each glitter color
    for (let i = 0; i < glitterColors.length; i++) {
        const color = glitterColors[i];
        const imageUrl = color.image_url;
        
        try {
            console.log(`[${i + 1}/${glitterColors.length}] Downloading: ${color.name} (${color.id})`);
            
            // Get file extension from URL
            const urlPath = new URL(imageUrl).pathname;
            const ext = path.extname(urlPath) || '.jpg';
            
            // Create filename
            const filename = `${color.brand}_${color.id}_${color.name.replace(/[^a-z0-9]/gi, '_')}${ext}`;
            const filepath = path.join(imagesDir, filename);
            
            // Download the image
            await downloadImage(imageUrl, filepath);
            
            console.log(`  ✓ Downloaded: ${filename}`);
            
            // Small delay between requests to avoid overwhelming the server
            await new Promise(resolve => setTimeout(resolve, 200));
            
        } catch (error) {
            console.error(`  ✗ Error downloading ${color.name} (${color.id}):`, error.message);
        }
    }
    
    console.log(`\nCompleted! Images saved in: ${imagesDir}`);
}

// Run the script
downloadGlitterColorImages().catch(console.error);

