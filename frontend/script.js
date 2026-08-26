'use strict';

/* ============================================================
   Config
   ============================================================ */
const PREDICT_ENDPOINT = 'http://127.0.0.1:5001/predict';

/* ============================================================
   API layer — kept separate from UI logic.
   Expects the backend to respond with JSON shaped like:
   { probability: 0.0-1.0, risk_level?: "Low"|"Medium"|"High", confidence?: 0.0-1.0, model_version?: string }
   Only `probability` is strictly required; everything else is derived
   or displayed only if the API provides it.
   ============================================================ */
async function requestChurnPrediction(payload, { signal } = {}) {
  let response;
  try {
    response = await fetch(PREDICT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal
    });
  } catch (networkErr) {
    throw new ApiError(
      'Could not reach the prediction service. Check your connection and try again.',
      { cause: networkErr }
    );
  }

  let data = null;
  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  if (isJson) {
    try {
      data = await response.json();
    } catch (parseErr) {
      throw new ApiError('The server sent back a response we couldn\'t read.', { cause: parseErr });
    }
  }

  if (!response.ok) {
    const serverMessage = data && (data.message || data.error);
    throw new ApiError(
      serverMessage || `The prediction service returned an error (status ${response.status}).`,
      { status: response.status }
    );
  }

  if (!data || typeof data.probability !== 'number' || Number.isNaN(data.probability)) {
    throw new ApiError('The prediction service returned an unexpected response.');
  }

  return data;
}

class ApiError extends Error {
  constructor(message, opts = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status;
    if (opts.cause) this.cause = opts.cause;
  }
}

/* ============================================================
   DOM references
   ============================================================ */
const form = document.getElementById('churnForm');
const predictBtn = document.getElementById('predictBtn');
const resetBtn = document.getElementById('resetBtn');
const retryBtn = document.getElementById('retryBtn');
const newPredictionBtn = document.getElementById('newPredictionBtn');

const states = {
  empty: document.getElementById('emptyState'),
  loading: document.getElementById('loadingState'),
  error: document.getElementById('errorState'),
  success: document.getElementById('successState')
};

const errorMessageEl = document.getElementById('errorMessage');
const probabilityValueEl = document.getElementById('probabilityValue');
const riskBadgeEl = document.getElementById('riskBadge');
const riskLabelEl = document.getElementById('riskLabel');
const confidenceValueEl = document.getElementById('confidenceValue');
const modelVersionEl = document.getElementById('modelVersion');
const gaugeArc = document.getElementById('gaugeArc');
const gaugeNeedle = document.getElementById('gaugeNeedle');

const apiStatus = document.getElementById('apiStatus');
const statusLabel = document.getElementById('statusLabel');

const GAUGE_ARC_LENGTH = 314; // ~ pi * r(100), matches stroke-dasharray in markup

let inFlightController = null;

/* ============================================================
   State machine for the result panel
   ============================================================ */
function showState(name) {
  Object.entries(states).forEach(([key, el]) => {
    el.hidden = key !== name;
  });
}

function setHeaderStatus(mode, label) {
  apiStatus.classList.remove('is-busy', 'is-error', 'is-done');
  if (mode) apiStatus.classList.add(mode);
  statusLabel.textContent = label;
}

/* ============================================================
   Form -> payload
   ============================================================ */
function collectPayload() {
  const fd = new FormData(form);
  return {
    tenure: Number(fd.get('tenure')),
    monthlyCharges: Number(fd.get('monthlyCharges')),
    totalCharges: Number(fd.get('totalCharges')),
    contract: fd.get('contract'),
    paymentMethod: fd.get('paymentMethod'),
    paperlessBilling: fd.get('paperlessBilling'),
    internetService: fd.get('internetService'),
    techSupport: fd.get('techSupport'),
    onlineSecurity: fd.get('onlineSecurity'),
    multipleLines: fd.get('multipleLines'),
    seniorCitizen: form.seniorCitizen.checked ? 'Yes' : 'No',
    partner: form.partner.checked ? 'Yes' : 'No',
    dependents: form.dependents.checked ? 'Yes' : 'No'
  };
}

/* ============================================================
   Rendering the prediction result
   ============================================================ */
function riskLevelFromProbability(probability) {
  if (probability < 0.34) return 'Low';
  if (probability < 0.67) return 'Medium';
  return 'High';
}

function renderResult(data) {
  const probability = Math.min(1, Math.max(0, data.probability));
  const pct = Math.round(probability * 100);
  const risk = (data.risk_level || riskLevelFromProbability(probability)).toString();
  const riskKey = risk.toLowerCase();

  probabilityValueEl.textContent = `${pct}%`;

  riskBadgeEl.classList.remove('risk-low', 'risk-medium', 'risk-high');
  riskBadgeEl.classList.add(
    riskKey === 'low' ? 'risk-low' : riskKey === 'medium' ? 'risk-medium' : 'risk-high'
  );
  riskLabelEl.textContent = `${risk} risk`;

  confidenceValueEl.textContent =
    typeof data.confidence === 'number' ? `${Math.round(data.confidence * 100)}%` : 'Not reported';
  modelVersionEl.textContent = data.model_version || data.model || 'Not reported';

  // Animate gauge arc fill
  const offset = GAUGE_ARC_LENGTH - GAUGE_ARC_LENGTH * probability;
  requestAnimationFrame(() => {
    gaugeArc.style.strokeDashoffset = String(offset);
    const angle = -90 + probability * 180;
    gaugeNeedle.style.transform = `rotate(${angle}deg)`;
  });
}

function resetGauge() {
  gaugeArc.style.strokeDashoffset = String(GAUGE_ARC_LENGTH);
  gaugeNeedle.style.transform = 'rotate(-90deg)';
}

/* ============================================================
   Submit handler
   ============================================================ */
async function handleSubmit(event) {
  event.preventDefault();

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  if (inFlightController) inFlightController.abort();
  inFlightController = new AbortController();

  const payload = collectPayload();

  setLoading(true);
  showState('loading');
  setHeaderStatus('is-busy', 'Scoring…');
  resetGauge();

  try {
    const result = await requestChurnPrediction(payload, { signal: inFlightController.signal });
    renderResult(result);
    showState('success');
    setHeaderStatus('is-done', 'Prediction ready');
  } catch (err) {
    if (err.name === 'AbortError') return;
    errorMessageEl.textContent = err.message || 'Something went wrong while contacting the model.';
    showState('error');
    setHeaderStatus('is-error', 'Prediction failed');
  } finally {
    setLoading(false);
    inFlightController = null;
  }
}

function setLoading(isLoading) {
  predictBtn.disabled = isLoading;
  predictBtn.classList.toggle('is-loading', isLoading);
}

/* ============================================================
   Wire up events
   ============================================================ */
form.addEventListener('submit', handleSubmit);

resetBtn.addEventListener('click', () => {
  form.reset();
  showState('empty');
  setHeaderStatus(null, 'Model idle');
});

retryBtn.addEventListener('click', () => {
  form.requestSubmit();
});

newPredictionBtn.addEventListener('click', () => {
  showState('empty');
  setHeaderStatus(null, 'Model idle');
});