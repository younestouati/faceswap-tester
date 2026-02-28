const fs = require('fs');
const path = require('path');

const API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent';

const PROMPT_PRESETS = {
  'face-swap': 'Replace the face of the person in the first image with the face from the second image. Keep the clothing, pose, and background exactly the same. Make the result photorealistic.',
  'virtual-tryon': 'Generate a photorealistic image of the person in the second image wearing the exact same outfit as shown in the first image. Match the pose and setting of the first image.',
  'identity-transfer': 'Take the clothing and pose from image 1. Replace the person with the person from image 2, maintaining their face, skin tone, and body type. The result should look like a real product photo.',
};

function imageToBase64Part(filePath) {
  const absPath = path.resolve(filePath);
  const data = fs.readFileSync(absPath);
  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  return {
    inline_data: {
      mime_type: mimeMap[ext] || 'image/jpeg',
      data: data.toString('base64'),
    },
  };
}

async function swap({ productImagePath, modelImagePaths, options = {} }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const prompt = options.prompt || PROMPT_PRESETS[options.preset] || PROMPT_PRESETS['face-swap'];

  const parts = [
    { text: prompt },
    imageToBase64Part(productImagePath),
  ];

  for (const modelPath of modelImagePaths) {
    parts.push(imageToBase64Part(modelPath));
  }

  const body = {
    contents: [{ parts }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
    },
  };

  const start = Date.now();

  const resp = await fetch(`${API_URL}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Gemini API error ${resp.status}: ${err}`);
  }

  const json = await resp.json();
  const timeMs = Date.now() - start;

  // Extract image from response
  const candidates = json.candidates || [];
  for (const candidate of candidates) {
    const respParts = candidate.content?.parts || [];
    for (const part of respParts) {
      if (part.inline_data) {
        const mime = part.inline_data.mime_type || 'image/png';
        return {
          success: true,
          resultImage: `data:${mime};base64,${part.inline_data.data}`,
          timeMs,
          apiName: 'gemini',
        };
      }
    }
  }

  // No image in response - return text if available
  let textResponse = '';
  for (const candidate of candidates) {
    const respParts = candidate.content?.parts || [];
    for (const part of respParts) {
      if (part.text) textResponse += part.text;
    }
  }

  throw new Error(`Gemini did not return an image. Response: ${textResponse || JSON.stringify(json).slice(0, 500)}`);
}

module.exports = { swap, PROMPT_PRESETS };
