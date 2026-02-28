const fs = require('fs');
const path = require('path');

const API_BASE = 'https://cloud.higgsfield.ai/api/v1';

function imageToBase64(filePath) {
  const absPath = path.resolve(filePath);
  const data = fs.readFileSync(absPath);
  return data.toString('base64');
}

function imageMime(filePath) {
  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  return mimeMap[ext] || 'image/jpeg';
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function swap({ productImagePath, modelImagePaths, options = {} }) {
  const apiKey = process.env.HIGGSFIELD_API_KEY;
  if (!apiKey) throw new Error('HIGGSFIELD_API_KEY not configured');

  const productBase64 = imageToBase64(productImagePath);
  const productMime = imageMime(productImagePath);
  const faceBase64 = imageToBase64(modelImagePaths[0]);
  const faceMime = imageMime(modelImagePaths[0]);

  const body = {
    input_image: `data:${productMime};base64,${productBase64}`,
    swap_image: `data:${faceMime};base64,${faceBase64}`,
  };

  const start = Date.now();

  const resp = await fetch(`${API_BASE}/face-swap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Higgsfield error ${resp.status}: ${err}`);
  }

  const json = await resp.json();

  // Check if result is immediately available
  if (json.images?.[0]?.url) {
    const timeMs = Date.now() - start;
    const imgResp = await fetch(json.images[0].url);
    if (!imgResp.ok) throw new Error(`Failed to fetch Higgsfield result image: ${imgResp.status}`);
    const imgBuffer = Buffer.from(await imgResp.arrayBuffer());
    return {
      success: true,
      resultImage: `data:image/png;base64,${imgBuffer.toString('base64')}`,
      timeMs,
      apiName: 'higgsfield',
    };
  }

  if (json.output) {
    const timeMs = Date.now() - start;
    // output might be a URL or base64
    if (json.output.startsWith('data:') || json.output.startsWith('/9j/') || json.output.startsWith('iVBOR')) {
      const resultImage = json.output.startsWith('data:') ? json.output : `data:image/png;base64,${json.output}`;
      return { success: true, resultImage, timeMs, apiName: 'higgsfield' };
    }
    // It's a URL
    const imgResp = await fetch(json.output);
    if (!imgResp.ok) throw new Error(`Failed to fetch Higgsfield result image: ${imgResp.status}`);
    const imgBuffer = Buffer.from(await imgResp.arrayBuffer());
    return {
      success: true,
      resultImage: `data:image/png;base64,${imgBuffer.toString('base64')}`,
      timeMs,
      apiName: 'higgsfield',
    };
  }

  // Async - poll for result
  const requestId = json.request_id || json.id;
  if (requestId) {
    const maxWait = 120000;
    const pollInterval = 3000;
    let elapsed = 0;

    while (elapsed < maxWait) {
      await sleep(pollInterval);
      elapsed += pollInterval;

      const statusResp = await fetch(`${API_BASE}/face-swap/${requestId}`, {
        headers: { 'Authorization': `Bearer ${apiKey}` },
      });

      if (!statusResp.ok) continue;
      const statusJson = await statusResp.json();

      if (statusJson.status === 'completed' || statusJson.status === 'success') {
        const timeMs = Date.now() - start;
        const outputUrl = statusJson.images?.[0]?.url || statusJson.output;
        if (!outputUrl) throw new Error('Higgsfield completed but no output found');

        const imgResp = await fetch(outputUrl);
        if (!imgResp.ok) throw new Error(`Failed to fetch Higgsfield result: ${imgResp.status}`);
        const imgBuffer = Buffer.from(await imgResp.arrayBuffer());
        return {
          success: true,
          resultImage: `data:image/png;base64,${imgBuffer.toString('base64')}`,
          timeMs,
          apiName: 'higgsfield',
        };
      }

      if (statusJson.status === 'failed' || statusJson.status === 'error') {
        throw new Error(`Higgsfield job failed: ${JSON.stringify(statusJson)}`);
      }
    }

    throw new Error('Higgsfield timed out after 2 minutes');
  }

  throw new Error(`Unexpected Higgsfield response: ${JSON.stringify(json).slice(0, 500)}`);
}

module.exports = { swap };
