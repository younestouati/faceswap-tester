const fs = require('fs');
const path = require('path');

const API_BASE = 'https://api.claid.ai/v1-beta1/image/edit';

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
  const apiKey = process.env.CLAID_API_KEY;
  if (!apiKey) throw new Error('CLAID_API_KEY not configured');

  const productBase64 = imageToBase64(productImagePath);
  const productMime = imageMime(productImagePath);
  const faceBase64 = imageToBase64(modelImagePaths[0]);
  const faceMime = imageMime(modelImagePaths[0]);

  const body = {
    input: `data:${productMime};base64,${productBase64}`,
    operations: {
      face_swap: {
        face: `data:${faceMime};base64,${faceBase64}`,
      },
    },
    output: {
      format: 'png',
    },
  };

  const start = Date.now();

  const resp = await fetch(API_BASE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`claid.ai error ${resp.status}: ${err}`);
  }

  const json = await resp.json();

  // claid.ai may return the result directly or require polling
  if (json.data?.output?.tmp_url) {
    const timeMs = Date.now() - start;
    const imgResp = await fetch(json.data.output.tmp_url);
    if (!imgResp.ok) throw new Error(`Failed to fetch claid.ai result image: ${imgResp.status}`);
    const imgBuffer = Buffer.from(await imgResp.arrayBuffer());
    return {
      success: true,
      resultImage: `data:image/png;base64,${imgBuffer.toString('base64')}`,
      timeMs,
      apiName: 'claid',
    };
  }

  // If async, poll for result
  const requestId = json.data?.id || json.id;
  if (requestId) {
    const maxWait = 120000;
    const pollInterval = 3000;
    let elapsed = 0;

    while (elapsed < maxWait) {
      await sleep(pollInterval);
      elapsed += pollInterval;

      const statusResp = await fetch(`${API_BASE}/status/${requestId}`, {
        headers: { 'Authorization': `Bearer ${apiKey}` },
      });

      if (!statusResp.ok) continue;

      const statusJson = await statusResp.json();

      if (statusJson.data?.output?.tmp_url) {
        const timeMs = Date.now() - start;
        const imgResp = await fetch(statusJson.data.output.tmp_url);
        if (!imgResp.ok) throw new Error(`Failed to fetch claid.ai result image: ${imgResp.status}`);
        const imgBuffer = Buffer.from(await imgResp.arrayBuffer());
        return {
          success: true,
          resultImage: `data:image/png;base64,${imgBuffer.toString('base64')}`,
          timeMs,
          apiName: 'claid',
        };
      }

      if (statusJson.status === 'FAILED' || statusJson.status === 'ERROR') {
        throw new Error(`claid.ai job failed: ${JSON.stringify(statusJson)}`);
      }
    }

    throw new Error('claid.ai timed out after 2 minutes');
  }

  throw new Error(`Unexpected claid.ai response: ${JSON.stringify(json).slice(0, 500)}`);
}

module.exports = { swap };
