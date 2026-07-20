const canvas = document.getElementById('boardCanvas');
const ctx = canvas.getContext('2d');
const frame = document.getElementById('contentFrame');
const toolbar = document.getElementById('toolbar');
const toolbarToggle = document.getElementById('toolbarToggle');
const colorInput = document.getElementById('colorInput');
const sizeSlider = document.getElementById('sizeSlider');
const sizeLabel = document.getElementById('sizeLabel');
const iframeUrlInput = document.getElementById('iframeUrl');
const loadFrameBtn = document.getElementById('loadFrameBtn');
const pointerModeToggle = document.getElementById('pointerModeToggle');
const statusBadge = document.getElementById('statusBadge');
const toast = document.getElementById('toast');

const state = {
  tool: 'pen',
  color: '#7c5cff',
  size: 6,
  isDrawing: false,
  isPanning: false,
  activePointerId: null,
  currentStroke: null,
  strokes: [],
  view: { scale: 1, offsetX: 0, offsetY: 0 },
  pointerMode: 'canvas',
  toolbarCollapsed: false,
  lastPointer: { x: 0, y: 0 },
  rafId: 0,
  dirty: true,
  isSpacePressed: false,
  toolbarPosition: { x: 20, y: 20 },
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function updateBrushUI() {
  sizeLabel.textContent = `${state.size} px`;
  statusBadge.textContent = `${capitalize(state.tool)} • ${state.size}px`;
  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === state.tool);
  });
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  state.dirty = true;
}

function renderFrame() {
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.save();
  ctx.translate(state.view.offsetX, state.view.offsetY);
  ctx.scale(state.view.scale, state.view.scale);

  for (let index = state.strokes.length - 1; index >= 0; index -= 1) {
    const stroke = state.strokes[index];
    if (!stroke.points || stroke.points.length < 1) continue;

    if (stroke.isFading) {
      const elapsed = Date.now() - stroke.fadeStartedAt;
      const alpha = clamp(1 - elapsed / 600, 0, 1);
      stroke.opacity = alpha;
      if (alpha <= 0) {
        state.strokes.splice(index, 1);
        state.dirty = true;
        continue;
      }
    } else if (Date.now() >= stroke.expiresAt) {
      stroke.isFading = true;
      stroke.fadeStartedAt = Date.now();
      stroke.opacity = 1;
    }

    ctx.save();
    ctx.globalAlpha = stroke.opacity;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';

    ctx.beginPath();
    const [first, ...rest] = stroke.points;
    if (first) {
      ctx.moveTo(first.x, first.y);
      rest.forEach((point) => ctx.lineTo(point.x, point.y));
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
  state.dirty = false;
}

function loop() {
  if (state.dirty) {
    renderFrame();
  }
  state.rafId = window.requestAnimationFrame(loop);
}

function addPoint(x, y) {
  if (!state.currentStroke) return;
  state.currentStroke.points.push({ x, y });
  state.dirty = true;
}

function beginStroke(pointerEvent) {
  if (state.isPanning) return;
  const { clientX, clientY } = pointerEvent;
  const x = (clientX - state.view.offsetX) / state.view.scale;
  const y = (clientY - state.view.offsetY) / state.view.scale;
  state.currentStroke = {
    tool: state.tool,
    color: state.color,
    size: state.size,
    points: [{ x, y }],
    opacity: 1,
    isFading: false,
    expiresAt: 0,
  };
  state.strokes.push(state.currentStroke);
  state.isDrawing = true;
  state.activePointerId = pointerEvent.pointerId;
  state.lastPointer = { x: clientX, y: clientY };
  state.dirty = true;
}

function updateStroke(pointerEvent) {
  if (!state.isDrawing || !state.currentStroke) return;
  const { clientX, clientY } = pointerEvent;
  const x = (clientX - state.view.offsetX) / state.view.scale;
  const y = (clientY - state.view.offsetY) / state.view.scale;
  const events = pointerEvent.getCoalescedEvents ? pointerEvent.getCoalescedEvents() : [];
  if (events.length > 0) {
    events.forEach((event) => {
      const px = (event.clientX - state.view.offsetX) / state.view.scale;
      const py = (event.clientY - state.view.offsetY) / state.view.scale;
      state.currentStroke.points.push({ x: px, y: py });
    });
  } else {
    state.currentStroke.points.push({ x, y });
  }
  state.lastPointer = { x: clientX, y: clientY };
  state.dirty = true;
}

function finishStroke() {
  if (!state.isDrawing || !state.currentStroke) return;
  const completedStroke = state.currentStroke;
  state.isDrawing = false;
  state.activePointerId = null;
  completedStroke.expiresAt = Date.now() + 10000;
  state.currentStroke = null;
  state.dirty = true;

  window.setTimeout(() => {
    if (!completedStroke) return;
    completedStroke.isFading = true;
    completedStroke.fadeStartedAt = Date.now();
    state.dirty = true;
  }, 10000);
}

function setPointerMode(mode) {
  state.pointerMode = mode;
  canvas.classList.toggle('is-iframe-mode', mode === 'iframe');
  frame.classList.toggle('is-interactive', mode === 'iframe');
  pointerModeToggle.textContent = mode === 'canvas' ? 'Canvas' : 'Iframe';
  canvas.style.pointerEvents = mode === 'canvas' ? 'auto' : 'none';
  frame.style.pointerEvents = mode === 'iframe' ? 'auto' : 'none';
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(showToast.timeoutId);
  showToast.timeoutId = window.setTimeout(() => toast.classList.remove('show'), 2200);
}

function normalizeUrl(value) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^(https?:\/\/|\/)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function loadFrame() {
  const url = normalizeUrl(iframeUrlInput.value);
  if (!url) {
    showToast('Enter a URL to load a page.');
    return;
  }
  frame.src = url;
  showToast('Loading embedded view…');
}

function panBy(dx, dy) {
  state.view.offsetX += dx;
  state.view.offsetY += dy;
  state.dirty = true;
}

function zoomAt(clientX, clientY, factor) {
  const beforeX = (clientX - state.view.offsetX) / state.view.scale;
  const beforeY = (clientY - state.view.offsetY) / state.view.scale;
  state.view.scale = clamp(state.view.scale * factor, 0.35, 3.25);
  state.view.offsetX = clientX - beforeX * state.view.scale;
  state.view.offsetY = clientY - beforeY * state.view.scale;
  state.dirty = true;
}

function updateToolbarPosition(x, y) {
  const clampedX = clamp(x, 8, Math.max(8, window.innerWidth - 220));
  const clampedY = clamp(y, 8, Math.max(8, window.innerHeight - 110));
  toolbar.style.left = `${clampedX}px`;
  toolbar.style.top = `${clampedY}px`;
  state.toolbarPosition = { x: clampedX, y: clampedY };
}

function toggleToolbarCollapsed() {
  state.toolbarCollapsed = !state.toolbarCollapsed;
  toolbar.classList.toggle('collapsed', state.toolbarCollapsed);
  toolbarToggle.setAttribute('aria-label', state.toolbarCollapsed ? 'Expand toolbar' : 'Collapse toolbar');
  toolbarToggle.innerHTML = state.toolbarCollapsed
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>';
}

function setupEvents() {
  sizeSlider.addEventListener('input', (event) => {
    state.size = Number(event.target.value);
    updateBrushUI();
  });

  colorInput.addEventListener('input', (event) => {
    state.color = event.target.value;
    updateBrushUI();
  });

  document.querySelectorAll('.tool-btn').forEach((button) => {
    button.addEventListener('click', () => {
      state.tool = button.dataset.tool;
      updateBrushUI();
    });
  });

  toolbarToggle.addEventListener('click', toggleToolbarCollapsed);
  loadFrameBtn.addEventListener('click', loadFrame);
  pointerModeToggle.addEventListener('click', () => {
    setPointerMode(state.pointerMode === 'canvas' ? 'iframe' : 'canvas');
  });

  iframeUrlInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') loadFrame();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (state.pointerMode === 'iframe') return;
    if (state.isSpacePressed) {
      state.isPanning = true;
      state.lastPointer = { x: event.clientX, y: event.clientY };
      state.activePointerId = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    event.preventDefault();
    beginStroke(event);
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (state.isPanning && state.activePointerId === event.pointerId) {
      panBy(event.clientX - state.lastPointer.x, event.clientY - state.lastPointer.y);
      state.lastPointer = { x: event.clientX, y: event.clientY };
      return;
    }
    if (!state.isDrawing || state.activePointerId !== event.pointerId) return;
    event.preventDefault();
    updateStroke(event);
  });

  canvas.addEventListener('pointerup', (event) => {
    if (state.isPanning && state.activePointerId === event.pointerId) {
      state.isPanning = false;
      state.activePointerId = null;
      return;
    }
    if (state.isDrawing && state.activePointerId === event.pointerId) {
      finishStroke();
    }
  });

  canvas.addEventListener('pointercancel', finishStroke);
  canvas.addEventListener('pointerleave', (event) => {
    if (state.isDrawing && state.activePointerId === event.pointerId) {
      updateStroke(event);
    }
  });

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      zoomAt(event.clientX, event.clientY, factor);
    }
  }, { passive: false });

  window.addEventListener('keydown', (event) => {
    if (event.code === 'Space') {
      event.preventDefault();
      state.isSpacePressed = true;
      statusBadge.textContent = 'Panning';
    }
    if (event.key.toLowerCase() === 'p') {
      state.tool = 'pen';
      updateBrushUI();
    }
    if (event.key.toLowerCase() === 'e') {
      state.tool = 'eraser';
      updateBrushUI();
    }
    if (event.key === '+') {
      event.preventDefault();
      state.size = Math.min(30, state.size + 1);
      sizeSlider.value = String(state.size);
      updateBrushUI();
    }
    if (event.key === '-') {
      event.preventDefault();
      state.size = Math.max(1, state.size - 1);
      sizeSlider.value = String(state.size);
      updateBrushUI();
    }
  });

  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') {
      state.isSpacePressed = false;
      updateBrushUI();
    }
  });

  window.addEventListener('resize', resizeCanvas);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      state.dirty = true;
    }
  });

  window.addEventListener('beforeunload', (event) => {
    event.preventDefault();
    event.returnValue = '';
  });

  window.addEventListener('touchmove', (event) => {
    if (event.target === canvas || event.target === frame) {
      event.preventDefault();
    }
  }, { passive: false });

  const toolbarHandle = toolbar.querySelector('.toolbar-handle');
  toolbarHandle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    state.activePointerId = event.pointerId;
    toolbar.setPointerCapture(event.pointerId);
    toolbar.dataset.dragging = 'true';
  });

  toolbar.addEventListener('pointermove', (event) => {
    if (toolbar.dataset.dragging !== 'true') return;
    updateToolbarPosition(state.toolbarPosition.x + event.movementX, state.toolbarPosition.y + event.movementY);
  });

  toolbar.addEventListener('pointerup', () => {
    delete toolbar.dataset.dragging;
  });

  toolbar.addEventListener('pointercancel', () => {
    delete toolbar.dataset.dragging;
  });

  frame.addEventListener('load', () => {
    try {
      const href = frame.contentWindow.location.href;
      if (href && href !== 'about:blank') {
        showToast('Iframe ready.');
      }
    } catch (error) {
      showToast('The page could not be embedded safely.');
    }
  });

  frame.addEventListener('error', () => {
    showToast('The URL could not be loaded.');
  });
}

function init() {
  resizeCanvas();
  updateBrushUI();
  setPointerMode('canvas');
  updateToolbarPosition(20, 20);
  setupEvents();
  loop();
}

init();
