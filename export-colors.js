#!/usr/bin/env node

/**
 * Export all colors from Supabase to a static JSON file
 * Run: node export-colors.js
 */

const fs = require('fs');
const path = require('path');

// Supabase credentials (same as in script.js)
const SUPABASE_URL = 'https://rgpulmdddddiqghywjru.supabase.co';
const SUPABASE_KEY = 'sb_publishable_KyeelcK5jHgrRJENADF99A_Pimquomh';

// Dynamic import for ESM module
(async () => {
  try {
    const supabaseModule = await import('@supabase/supabase-js');
    const { createClient } = supabaseModule;
    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

    console.log('🔄 Fetching all colors from Supabase...');

    // Fetch all colors with pagination to avoid row limits
    let allColors = [];
    let offset = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
      const { data, error } = await supabase
        .from('polishes')
        .select('polish_id, id, name, brand, image_url, hexcode, glitter')
        .order('brand', { ascending: true })
        .order('id', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error) {
        console.error('❌ Error fetching colors:', error);
        process.exit(1);
      }

      if (data && data.length > 0) {
        allColors.push(...data);
        console.log(`✓ Loaded ${data.length} colors (total: ${allColors.length})`);
        offset += pageSize;
        
        // Check if we got fewer than pageSize results (last page)
        if (data.length < pageSize) {
          hasMore = false;
        }
      } else {
        hasMore = false;
      }
    }

    // Save to JSON file
    const outputPath = path.join(__dirname, 'colors.json');
    const colorData = {
      version: new Date().toISOString(),
      count: allColors.length,
      colors: allColors
    };

    fs.writeFileSync(outputPath, JSON.stringify(colorData, null, 2));
    console.log(`\n✅ Successfully exported ${allColors.length} colors to colors.json`);
    console.log(`📁 File size: ${(fs.statSync(outputPath).size / 1024).toFixed(2)} KB`);
  } catch (err) {
    console.error('❌ Export failed:', err.message);
    process.exit(1);
  }
})();
