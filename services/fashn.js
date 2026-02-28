const fs = require('fs');
const path = require('path');

const API_BASE = 'https://api.fashn.ai/v1';

function imageToDataUri(filePath) {
  const absPath = path.resolve(filePath);
  const data = fs.readFileSync(absPath);
  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const mime = mimeMap[ext] || 'image/jpeg';
  return `data:${mime};base64,${data.toString('base64')}`;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function swap({ productImagePath, modelImagePaths, options = {} }) {
  const apiKey = process.env.FASHN_API_KEY;
  if (!apiKey) throw new Error('FASHN_API_KEY not configured');

  // Fashn.ai is virtual try-on: model_image = person, garment_image = clothing product
  const modelImageDataUri = imageToDataUri(modelImagePaths[0]);
  const garmentImageDataUri = imageToDataUri(productImagePath);

  const category = options.category || 'auto';
  const mode = options.mode || 'balanced';

  const body = {
    model_image: modelImageDataUri,
    garment_image: garmentImageDataUri,
    category,
    mode,
    garment_photo_type: 'model',
    output_format: 'png',
  };

  const start = Date.now();

  // Submit the job
  const submitResp = await fetch(`${API_BASE}/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!submitResp.ok) {
    const err = await submitResp.text();
    throw new Error(`Fashn.ai submit error ${submitResp.status}: ${err}`);
  }

  const submitJson = await submitResp.json();
  const predictionId = submitJson.id;

  if (!predictionId) {
    throw new Error(`Fashn.ai did not return a prediction ID: ${JSON.stringify(submitJson)}`);
  }

  // Poll for result
  const maxWait = 120000; // 2 minutes
  const pollInterval = 2000;
  let elapsed = 0;

  while (elapsed < maxWait) {
    await sleep(pollInterval);
    elapsed += pollInterval;

    const statusResp = await fetch(`${API_BASE}/status/${predictionId}`, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
    });

    if (!statusResp.ok) {
      const err = await statusResp.text();
      throw new Error(`Fashn.ai status error ${statusResp.status}: ${err}`);
    }

    const statusJson = await statusResp.json();

    if (statusJson.status === 'completed') {
      const timeMs = Date.now() - start;
      const outputUrl = statusJson.output?.[0];

      if (!outputUrl) {
        throw new Error('Fashn.ai completed but returned no output URL');
      }

      // Fetch the result image and convert to base64
      const imgResp = await fetch(outputUrl);
      if (!imgResp.ok) throw new Error(`Failed to fetch Fashn.ai result image: ${imgResp.status}`);
      const imgBuffer = Buffer.from(await imgResp.arrayBuffer());
      const resultImage = `data:image/png;base64,${imgBuffer.toString('base64')}`;

      return {
        success: true,
        resultImage,
        timeMs,
        apiName: 'fashn',
      };
    }

    if (statusJson.status === 'failed' || statusJson.status === 'canceled' || statusJson.status === 'time_out') {
      throw new Error(`Fashn.ai job ${statusJson.status}: ${statusJson.error?.message || JSON.stringify(statusJson.error)}`);
    }
  }

  throw new Error('Fashn.ai timed out after 2 minutes');
}

module.exports = { swap };
