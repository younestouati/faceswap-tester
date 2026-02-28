(() => {
  // State
  let config = {};
  let selectedProduct = null;
  let selectedModels = [];

  // DOM refs
  const productGrid = document.getElementById('product-images');
  const modelGrid = document.getElementById('model-images');
  const modelFullresGrid = document.getElementById('model-images-fullres');
  const apiStatusEl = document.getElementById('api-status');
  const runAllBtn = document.getElementById('run-all');
  const geminiPresetSel = document.getElementById('gemini-preset');
  const geminiCustomPrompt = document.getElementById('gemini-custom-prompt');
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxClose = document.getElementById('lightbox-close');

  // Init
  async function init() {
    const [configResp, imagesResp] = await Promise.all([
      fetch('/api/config').then(r => r.json()),
      fetch('/api/images').then(r => r.json()),
    ]);

    config = configResp;
    renderApiStatus();
    renderImages(imagesResp);
    bindEvents();
  }

  function renderApiStatus() {
    const apis = [
      ['gemini', 'Gemini'],
      ['fashn', 'Fashn.ai'],
      ['claid', 'claid.ai'],
      ['higgsfield', 'Higgsfield'],
    ];

    apiStatusEl.innerHTML = apis.map(([key, name]) => {
      const ok = config[key];
      return `<div class="api-indicator">
        <span class="status-dot ${ok ? 'configured' : 'not-configured'}"></span>
        ${name}
      </div>`;
    }).join('');

    // Also update card status dots
    for (const [key] of apis) {
      const dot = document.getElementById(`status-${key}`);
      if (dot) {
        dot.className = `status-dot ${config[key] ? 'configured' : 'not-configured'}`;
      }
    }
  }

  function renderImages({ modelImages, modelImagesFullRes, productImages }) {
    productGrid.innerHTML = productImages.map(img =>
      `<div class="thumb" data-path="${img.path}">
        <img src="${img.path}" alt="${img.name}" loading="lazy">
        <div class="thumb-label">${img.name}</div>
      </div>`
    ).join('');

    modelGrid.innerHTML = modelImages.map(img =>
      `<div class="thumb" data-path="${img.path}">
        <img src="${img.path}" alt="${img.name}" loading="lazy">
        <div class="thumb-label">${img.name}</div>
      </div>`
    ).join('');

    modelFullresGrid.innerHTML = modelImagesFullRes.map(img =>
      `<div class="thumb" data-path="${img.path}">
        <img src="${img.path}" alt="${img.name}" loading="lazy">
        <div class="thumb-label">${img.name}</div>
      </div>`
    ).join('');
  }

  function bindEvents() {
    // Product image selection (single select)
    productGrid.addEventListener('click', e => {
      const thumb = e.target.closest('.thumb');
      if (!thumb) return;
      productGrid.querySelectorAll('.thumb').forEach(t => t.classList.remove('selected'));
      thumb.classList.add('selected');
      selectedProduct = thumb.dataset.path;
    });

    // Model image selection (multi-select with shift, otherwise single)
    function handleModelClick(e) {
      const thumb = e.target.closest('.thumb');
      if (!thumb) return;

      if (e.shiftKey) {
        thumb.classList.toggle('selected');
      } else {
        // Deselect all in both grids, then select this one
        modelGrid.querySelectorAll('.thumb').forEach(t => t.classList.remove('selected'));
        modelFullresGrid.querySelectorAll('.thumb').forEach(t => t.classList.remove('selected'));
        thumb.classList.add('selected');
      }

      // Rebuild selectedModels from all selected thumbs
      selectedModels = [];
      document.querySelectorAll('#model-images .thumb.selected, #model-images-fullres .thumb.selected')
        .forEach(t => selectedModels.push(t.dataset.path));
    }

    modelGrid.addEventListener('click', handleModelClick);
    modelFullresGrid.addEventListener('click', handleModelClick);

    // Gemini preset toggle
    geminiPresetSel.addEventListener('change', () => {
      geminiCustomPrompt.style.display = geminiPresetSel.value === 'custom' ? 'block' : 'none';
    });

    // Individual run buttons
    document.querySelectorAll('[data-run]').forEach(btn => {
      btn.addEventListener('click', () => {
        const api = btn.dataset.run;
        runSwap(api);
      });
    });

    // Run all button
    runAllBtn.addEventListener('click', () => {
      const apis = ['gemini', 'fashn', 'claid', 'higgsfield'];
      for (const api of apis) {
        if (config[api]) runSwap(api);
      }
    });

    // Lightbox
    lightboxClose.addEventListener('click', () => { lightbox.style.display = 'none'; });
    lightbox.addEventListener('click', e => {
      if (e.target === lightbox) lightbox.style.display = 'none';
    });
  }

  function getOptions(api) {
    const options = {};
    if (api === 'gemini') {
      const preset = geminiPresetSel.value;
      if (preset === 'custom') {
        options.prompt = geminiCustomPrompt.value;
      } else {
        options.preset = preset;
      }
    }
    if (api === 'fashn') {
      options.category = document.getElementById('fashn-category').value;
      options.mode = document.getElementById('fashn-mode').value;
    }
    return options;
  }

  async function runSwap(api) {
    if (!selectedProduct) {
      alert('Please select a product image first.');
      return;
    }
    if (selectedModels.length === 0) {
      alert('Please select at least one model/user image.');
      return;
    }
    if (!config[api]) {
      alert(`${api} API key is not configured. Add it to .env and restart the server.`);
      return;
    }

    const card = document.querySelector(`.result-card[data-api="${api}"]`);
    const body = card.querySelector('.card-body');
    const footer = card.querySelector('.card-footer');
    const runBtn = card.querySelector(`[data-run="${api}"]`);

    // Show loading state
    runBtn.disabled = true;
    const startTime = Date.now();
    let timerInterval;

    body.innerHTML = `
      <div class="spinner-container">
        <div class="spinner"></div>
        <div class="elapsed-timer">0.0s</div>
      </div>`;
    footer.textContent = '';

    const timerEl = body.querySelector('.elapsed-timer');
    timerInterval = setInterval(() => {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      timerEl.textContent = `${elapsed}s`;
    }, 100);

    try {
      const resp = await fetch(`/api/swap/${api}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productImage: selectedProduct,
          modelImages: selectedModels,
          options: getOptions(api),
        }),
      });

      const result = await resp.json();
      clearInterval(timerInterval);

      if (result.success) {
        body.innerHTML = `<img src="${result.resultImage}" alt="Result from ${api}">`;
        footer.textContent = `Response time: ${(result.timeMs / 1000).toFixed(1)}s`;

        // Click to enlarge
        body.querySelector('img').addEventListener('click', () => {
          lightboxImg.src = result.resultImage;
          lightbox.style.display = 'flex';
        });
      } else {
        body.innerHTML = `<div class="error">${escapeHtml(result.error)}</div>`;
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        footer.textContent = `Failed after ${elapsed}s`;
      }
    } catch (err) {
      clearInterval(timerInterval);
      body.innerHTML = `<div class="error">Network error: ${escapeHtml(err.message)}</div>`;
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      footer.textContent = `Failed after ${elapsed}s`;
    } finally {
      runBtn.disabled = false;
    }
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  init();
})();
