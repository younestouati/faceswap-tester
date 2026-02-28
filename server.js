require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');

const gemini = require('./services/gemini');
const fashn = require('./services/fashn');
const claid = require('./services/claid');
const higgsfield = require('./services/higgsfield');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '50mb' }));
app.use('/public', express.static(path.join(__dirname, 'public')));
app.use('/assets', express.static(path.join(__dirname, 'assets')));

// Serve index.html at root
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Return which APIs have keys configured (without exposing the keys)
app.get('/api/config', (req, res) => {
  res.json({
    gemini: !!process.env.GEMINI_API_KEY,
    fashn: !!process.env.FASHN_API_KEY,
    claid: !!process.env.CLAID_API_KEY,
    higgsfield: !!process.env.HIGGSFIELD_API_KEY,
  });
});

// List available images
app.get('/api/images', (req, res) => {
  const assetsDir = path.join(__dirname, 'assets');

  function listImages(dir, urlPrefix) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
      .map(f => ({
        name: f,
        path: `${urlPrefix}/${f}`,
      }));
  }

  const modelImages = listImages(
    path.join(assetsDir, 'model-images'),
    '/assets/model-images'
  );
  const modelImagesFullRes = listImages(
    path.join(assetsDir, 'model-images', 'full-resolution'),
    '/assets/model-images/full-resolution'
  );
  const productImages = listImages(
    path.join(assetsDir, 'product-images'),
    '/assets/product-images'
  );

  res.json({ modelImages, modelImagesFullRes, productImages });
});

// Resolve a URL path like /assets/model-images/face.jpg to a local file path
function resolveAssetPath(urlPath) {
  // Strip leading slash and resolve relative to project root
  const relative = urlPath.replace(/^\//, '');
  const absPath = path.join(__dirname, relative);

  // Security: ensure the resolved path is within the project directory
  if (!absPath.startsWith(__dirname)) {
    throw new Error('Invalid path');
  }
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${urlPath}`);
  }
  return absPath;
}

// Generic swap handler
function createSwapHandler(service, apiName) {
  return async (req, res) => {
    try {
      const { productImage, modelImages, options } = req.body;

      if (!productImage) return res.status(400).json({ success: false, error: 'productImage is required' });
      if (!modelImages || modelImages.length === 0) return res.status(400).json({ success: false, error: 'At least one modelImage is required' });

      const productImagePath = resolveAssetPath(productImage);
      const modelImagePaths = modelImages.map(resolveAssetPath);

      const result = await service.swap({ productImagePath, modelImagePaths, options });
      res.json(result);
    } catch (err) {
      console.error(`[${apiName}] Error:`, err.message);
      res.json({ success: false, error: err.message, apiName });
    }
  };
}

app.post('/api/swap/gemini', createSwapHandler(gemini, 'gemini'));
app.post('/api/swap/fashn', createSwapHandler(fashn, 'fashn'));
app.post('/api/swap/claid', createSwapHandler(claid, 'claid'));
app.post('/api/swap/higgsfield', createSwapHandler(higgsfield, 'higgsfield'));

// Return Gemini prompt presets
app.get('/api/prompts/gemini', (req, res) => {
  res.json(gemini.PROMPT_PRESETS);
});

app.listen(PORT, () => {
  console.log(`\nFace Swap API Tester running at http://localhost:${PORT}\n`);

  const apis = [
    ['Gemini (Nano Banana 2)', !!process.env.GEMINI_API_KEY],
    ['Fashn.ai', !!process.env.FASHN_API_KEY],
    ['claid.ai', !!process.env.CLAID_API_KEY],
    ['Higgsfield', !!process.env.HIGGSFIELD_API_KEY],
  ];

  console.log('API Status:');
  for (const [name, configured] of apis) {
    console.log(`  ${configured ? '\u2705' : '\u274c'} ${name}: ${configured ? 'configured' : 'not configured (add key to .env)'}`);
  }
  console.log('');
});
