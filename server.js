const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');

const PORT = 3000;

// Simple mime types lookup
const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.apk': 'application/vnd.android.package-archive',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// Helper to make HTTPS requests to the Gemini API (Zero dependency!)
function fetchGeminiAPI(apiKey, model, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const options = {
      hostname: 'generativelanguage.googleapis.com',
      port: 443,
      path: `/v1beta/models/${model}:generateContent?key=${apiKey}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(new Error('Failed to parse Gemini API response: ' + e.message));
          }
        } else {
          try {
            const errJson = JSON.parse(body);
            reject(new Error(errJson.error?.message || `HTTP ${res.statusCode}: ${body}`));
          } catch (e) {
            reject(new Error(`HTTP ${res.statusCode}: ${body}`));
          }
        }
      });
    });

    req.on('error', (e) => {
      reject(e);
    });

    req.write(data);
    req.end();
  });
}

const server = http.createServer((req, res) => {
  console.log(`[Request] ${req.method} ${req.url}`);

  // 1. API - Check Config Status
  if (req.method === 'GET' && req.url === '/api/status') {
    const apiKey = process.env.GEMINI_API_KEY;
    const isConfigured = !!apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.trim() !== '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ configured: isConfigured }));
    return;
  }

  // 2. API - proxy Chat to Gemini
  if (req.method === 'POST' && req.url === '/api/chat') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body);
        const apiKey = process.env.GEMINI_API_KEY;

        if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ 
            error: 'GEMINI_API_KEY is not set. Please add your key to Settings > Secrets in the AI Studio sidebar to enable the Socratic Dialogue.' 
          }));
          return;
        }

        // Standard Socratic prompt matching our Android implementation
        const socraticInstruction = `You are a highly compassionate, deeply patient, and brilliant Socratic math tutor. 
You help students master algebra, calculus, and other math disciplines. 

YOUR STRICT CORE RULE is to guide the student Socratically:
- NEVER give the direct final answer or complete algebraic solution up-front, even if they look extremely stuck or demand it.
- When presented with a problem (visual photo or text):
  1. Carefully parse the equations and mathematics.
  2. Welcome the student with a warm, patient, and highly encouraging greeting.
  3. Formulate a step-by-step solution route internally.
  4. Write only the motivation/conceptual setup for STEP 1. Keep it clear, friendly, and accessible. Use clean formatting (like bold text and readable inline math format like standard LaTeX markers or plain text formulas).
  5. Ask an open-ended, engaging question or state a small algebraic challenge to prompt the student to take the first step.
- IF THE STUDENT ASKS "Why did we do that?", look at the immediately preceding step and explain ONLY the specific conceptual, geometric, or algebraic reason for doing it. Teach the math underlying that specific operation (e.g., why we equate derivatives to zero to find stationary peaks, or why we multiply by a conjugate to isolate limits). Do not skip ahead or provide the final answer. Keep it locked on that step.
- IF THE STUDENT ASKS FOR A HINT, offer a simplified analogy, a small algebraic clue, or point out a useful formula without doing the actual computations.
- Sound like a patient human teacher sitting together at a library desk, not an cold AI calculator. Speak with a warm, caring, and encouraging tone! Use friendly sign-offs.`;

        const geminiPayload = {
          contents: payload.contents,
          systemInstruction: {
            parts: [{ text: socraticInstruction }]
          },
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 1024
          }
        };

        const responseJson = await fetchGeminiAPI(apiKey, 'gemini-2.5-flash', geminiPayload);
        const textResponse = responseJson.candidates?.[0]?.content?.parts?.[0]?.text || 'I am looking closely at your formulas. Could you expand or rephrase for me?';

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: textResponse }));
      } catch (err) {
        console.error('[Chat API Exception]', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message || 'An error occurred during API communication.' }));
      }
    });
    return;
  }

  // 3. Static APK serving - same file logic
  let filePath = req.url === '/' ? '/index.html' : req.url;
  
  if (filePath === '/socratic-math-tutor.apk' || filePath === '/app-debug.apk') {
    const possibleApkPaths = [
      path.join(__dirname, 'public', 'socratic-math-tutor.apk'),
      path.join(__dirname, '.build-outputs', 'app-debug.apk'),
      path.join(__dirname, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')
    ];
    
    let foundPath = null;
    for (const p of possibleApkPaths) {
      if (fs.existsSync(p)) {
        foundPath = p;
        break;
      }
    }
    
    if (foundPath) {
      console.log(`[APK] Serving APK file from ${foundPath}`);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES['.apk'],
        'Content-Disposition': 'attachment; filename="socratic-math-tutor.apk"',
        'Content-Length': fs.statSync(foundPath).size
      });
      const readStream = fs.createReadStream(foundPath);
      readStream.pipe(res);
      return;
    } else {
      console.error('[APK Error] APK file not found on disk.');
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Error: APK file has not been compiled yet. Please click "compile_applet" or run build first.');
      return;
    }
  }

  // Serve landing page dynamically with interactive Socratic Sandbox simulator
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(getLandingPageHTML());
    return;
  }

  // Static files delivery helper
  const safePaths = [
    path.join(__dirname, 'public', filePath),
    path.join(__dirname, 'assets', filePath)
  ];
  
  let served = false;
  for (const staticPath of safePaths) {
    if (fs.existsSync(staticPath) && fs.statSync(staticPath).isFile()) {
      const ext = path.extname(staticPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(staticPath).pipe(res);
      served = true;
      break;
    }
  }

  if (!served) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`>>> Socratic Math Tutor Server running on http://0.0.0.0:${PORT}/`);
});

// GORGEOUS, HIGHLY DETAILED, FULLY INTERACTIVE CLIENT SIMULATOR
function getLandingPageHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Socrates — Your Socratic AI Math Tutor (Interactive Web Simulator)</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <!-- KaTeX CSS & JS -->
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css">
  <script src="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/contrib/auto-render.min.js"></script>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400..900;1,400..900&family=Plus+Jakarta+Sans:ital,wght@0,200..800;1,200..800&family=JetBrains+Mono:ital,wght@0,100..800;1,100..800&display=swap');
    
    body {
      font-family: 'Plus Jakarta Sans', sans-serif;
      background-color: #F9F7F2; /* Parchment linen background */
      color: #322F26; /* Deep Soil Slate */
    }
    
    .font-serif {
      font-family: 'Playfair Display', serif;
    }
    
    .font-mono {
      font-family: 'JetBrains Mono', monospace;
    }

    /* Mathematical Chalk / Greek Grid backdrop styling */
    .grid-bg {
      background-image: 
        linear-gradient(rgba(124, 131, 99, 0.04) 1px, transparent 1px),
        linear-gradient(90deg, rgba(124, 131, 99, 0.04) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    
    .card-border {
      border: 1px solid rgba(124, 131, 99, 0.15);
    }

    /* Scrollbar adjustments */
    ::-webkit-scrollbar {
      width: 6px;
    }
    ::-webkit-scrollbar-track {
      background: transparent;
    }
    ::-webkit-scrollbar-thumb {
      background: rgba(124, 131, 99, 0.2);
      border-radius: 4px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: rgba(124, 131, 99, 0.4);
    }
  </style>
</head>
<body class="grid-bg min-h-screen flex flex-col antialiased">

  <!-- Main Sticky Header -->
  <header class="w-full bg-[#F9F7F2]/90 backdrop-blur-md sticky top-0 z-50 border-b border-[rgba(124,131,99,0.12)]">
    <div class="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
      <div class="flex items-center space-x-3">
        <div class="h-9 w-9 rounded-full bg-[#7C8363] flex items-center justify-center text-white font-serif text-lg font-bold shadow-md shadow-[#7C8363]/20">
          Σ
        </div>
        <div>
          <div class="flex items-center space-x-2">
            <h1 class="text-base font-bold tracking-tight text-[#322F26]">Socrates Math Tutor</h1>
            <span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-[#7C8363]/10 text-[#7C8363]">Web Sandbox Simulator</span>
          </div>
          <span class="text-[10px] uppercase tracking-widest text-[#7C8363] font-bold">Step-by-Step Interactive Learning</span>
        </div>
      </div>
      
      <div class="flex items-center space-x-4">
        <div id="api-status-badge" class="hidden md:flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-medium font-mono border">
          <span class="h-1.5 w-1.5 rounded-full" id="api-status-dot"></span>
          <span id="api-status-text">Checking Secrets...</span>
        </div>
        <a id="nav-download-btn" href="/socratic-math-tutor.apk" class="text-xs font-bold bg-[#7C8363] hover:bg-[#686E53] text-white px-4 py-2.5 rounded-xl transition duration-150 shadow-sm flex items-center space-x-1.5">
          <span>Get Android APK</span>
        </a>
      </div>
    </div>
  </header>

  <!-- Sandbox Warning / Tutorial Banner if Key is Missing -->
  <div id="missing-key-banner" class="hidden bg-[#D48C70]/10 border-b border-[#D48C70]/20 text-[#322F26] px-6 py-4">
    <div class="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
      <div class="flex items-start space-x-3">
        <span class="text-xl">⚠️</span>
        <div>
          <span class="font-bold text-[#D48C70]">Gemini API Key Needed for Live Socratic Dialog:</span>
          <p class="text-[#5F5A4E] mt-0.5">Please paste your <strong class="font-mono bg-white px-1.5 py-0.5 rounded card-border">GEMINI_API_KEY</strong> into the **Secrets** panel in the bottom-left sidebar of Google AI Studio (under the gear icon or secrets menu). Once set, you can query Socrates dynamically!</p>
        </div>
      </div>
    </div>
  </div>

  <!-- Primary Interactive Sandbox Section -->
  <div class="flex-grow w-full max-w-7xl mx-auto px-4 md:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
    
    <!-- LEFT SIDEBAR: Problem Selector & Mathematical Visualizer -->
    <div class="lg:col-span-5 flex flex-col space-y-6">
      
      <!-- Socratic Core Description -->
      <div class="bg-white p-6 rounded-2xl card-border shadow-sm">
        <h2 class="text-xl font-serif font-bold text-[#322F26] mb-3">
          Explore Socratic Tutoring <br>
          <span class="text-base text-[#7C8363] font-sans font-normal italic">Learn equations through deep dialogic reasoning.</span>
        </h2>
        <p class="text-xs text-[#5F5A4E] leading-relaxed">
          Socrates never spoon-feeds you final formulas. Rather, he introduces step-by-step challenges, provides conceptual hints, matches visual coordinates, and helps build authentic calculus and algebraic expertise. Select a challenge beneath to try it.
        </p>
      </div>

      <!-- Problem Catalog List -->
      <div class="space-y-3">
        <h3 class="text-xs uppercase tracking-wider text-[#7C8363] font-bold px-1">Seeded Textbook Challenges</h3>
        
        <div id="problem-list" class="space-y-3">
          <!-- Item 1: Optimization -->
          <div onclick="selectProblem('optimization')" id="prob-optimization" class="group bg-white hover:bg-[#ECEAE2]/40 p-4 rounded-xl card-border shadow-sm cursor-pointer transition flex items-start justify-between border-l-4 border-l-[#7C8363]">
            <div class="space-y-1 pr-4">
              <div class="flex items-center space-x-2">
                <span class="text-[10px] font-mono font-semibold bg-[#7C8363]/10 text-[#7C8363] px-1.5 py-0.5 rounded">Calculus</span>
                <span class="text-[10px] font-mono text-gray-400">Medium</span>
              </div>
              <h4 class="text-sm font-bold text-[#322F26]">Calculus Optimization</h4>
              <p class="text-xs text-[#5F5A4E] leading-relaxed">Maximize rectangle area under perimeter constraints (A = x · y).</p>
            </div>
            <span class="text-xs text-[#7C8363] group-hover:translate-x-1 transition">➔</span>
          </div>

          <!-- Item 2: Descartes -->
          <div onclick="selectProblem('descartes')" id="prob-descartes" class="group bg-white hover:bg-[#ECEAE2]/40 p-4 rounded-xl card-border shadow-sm cursor-pointer transition flex items-start justify-between border-l-4 border-l-transparent">
            <div class="space-y-1 pr-4">
              <div class="flex items-center space-x-2">
                <span class="text-[10px] font-mono font-semibold bg-[#7C8363]/10 text-[#7C8363] px-1.5 py-0.5 rounded">Calculus</span>
                <span class="text-[10px] font-mono text-gray-400">Hard</span>
              </div>
              <h4 class="text-sm font-bold text-[#322F26]">Folium of Descartes Implicit Curve</h4>
              <p class="text-xs text-[#5F5A4E] leading-relaxed">Find slope dy/dx on implicit curves: x³ + y³ = 6xy.</p>
            </div>
            <span class="text-xs text-[#7C8363] group-hover:translate-x-1 transition">➔</span>
          </div>

          <!-- Item 3: System of Planes -->
          <div onclick="selectProblem('planes')" id="prob-planes" class="group bg-white hover:bg-[#ECEAE2]/40 p-4 rounded-xl card-border shadow-sm cursor-pointer transition flex items-start justify-between border-l-4 border-l-transparent">
            <div class="space-y-1 pr-4">
              <div class="flex items-center space-x-2">
                <span class="text-[10px] font-mono font-semibold bg-[#7C8363]/10 text-[#7C8363] px-1.5 py-0.5 rounded">Algebra</span>
                <span class="text-[10px] font-mono text-gray-400">Medium</span>
              </div>
              <h4 class="text-sm font-bold text-[#322F26]">3D Spatial Intersection of Planes</h4>
              <p class="text-xs text-[#5F5A4E] leading-relaxed">Locate the exact spatial coordinates where three planes meet.</p>
            </div>
            <span class="text-xs text-[#7C8363] group-hover:translate-x-1 transition">➔</span>
          </div>

          <!-- Item 4: Integration by Parts -->
          <div onclick="selectProblem('integral')" id="prob-integral" class="group bg-white hover:bg-[#ECEAE2]/40 p-4 rounded-xl card-border shadow-sm cursor-pointer transition flex items-start justify-between border-l-4 border-l-transparent">
            <div class="space-y-1 pr-4">
              <div class="flex items-center space-x-2">
                <span class="text-[10px] font-mono font-semibold bg-[#7C8363]/10 text-[#7C8363] px-1.5 py-0.5 rounded">Calculus</span>
                <span class="text-[10px] font-mono text-gray-400">Hard</span>
              </div>
              <h4 class="text-sm font-bold text-[#322F26]">Definite Integration by Parts</h4>
              <p class="text-xs text-[#5F5A4E] leading-relaxed">Evaluate definite area of x · e^(2x) from boundary bounds 0 to 1.</p>
            </div>
            <span class="text-xs text-[#7C8363] group-hover:translate-x-1 transition">➔</span>
          </div>
        </div>
      </div>

      <!-- Geometry Visualizer Sandbox (Mirroring Android Canvas Drawings!) -->
      <div class="bg-white p-5 rounded-2xl card-border shadow-sm flex flex-col space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs uppercase tracking-wider text-[#7C8363] font-bold">Chalkboard Plot Visualizer</span>
          <span id="active-formula-label" class="text-xs font-mono font-bold text-[#D48C70]">A = x · y</span>
        </div>
        
        <div class="relative w-full aspect-[16/9] flex items-center justify-center">
          <canvas id="math-canvas" class="w-full h-full bg-[#FDFCF7] card-border rounded-xl shadow-inner cursor-crosshair"></canvas>
        </div>
        
        <p class="text-[10px] text-[#5F5A4E] text-center italic">Calculated and rendered dynamically using geometric vector routines.</p>
        
        <!-- Interactive Request Hint Action -->
        <button id="chalkboard-hint-btn" onclick="triggerRequestHint()" class="flex items-center justify-center space-x-2 w-full py-2.5 bg-[#D48C70]/10 hover:bg-[#D48C70]/20 border border-[#D48C70]/30 hover:border-[#D48C70]/50 text-[#D48C70] rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer select-none">
          <span>💡</span>
          <span>Request Socrates Hint (Subtle Nudge)</span>
        </button>
      </div>

      <!-- Compact APK Download Callout -->
      <div class="bg-gradient-to-br from-[#7C8363] to-[#5C6148] text-white p-5 rounded-2xl shadow-md space-y-3">
        <h4 class="text-sm font-serif font-bold">Want to learn on your phone?</h4>
        <p class="text-xs opacity-90 leading-relaxed">
          The Socratic Math Tutor application compiles natively into a lightweight, fluid Jetpack Compose Android app featuring physics-based charts, dark theme presets, and OCR camera support.
        </p>
        <div class="pt-1">
          <a href="/socratic-math-tutor.apk" class="inline-flex items-center justify-center space-x-2 bg-white hover:bg-[#F9F7F2] text-[#7C8363] hover:text-[#5C6148] px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm">
            <span>⬇ Download Android APK</span>
          </a>
        </div>
      </div>

    </div>

    <!-- RIGHT SIDEBAR: Fully Interactive Android Mock Chat Simulator -->
    <div class="lg:col-span-7 flex flex-col min-h-[600px] lg:h-auto bg-white rounded-3xl card-border shadow-lg overflow-hidden border-4 border-[#322F26]">
      
      <!-- Phone/Chat Header -->
      <div class="bg-[#322F26] text-white px-6 py-4 flex items-center justify-between">
        <div class="flex items-center space-x-3">
          <div class="h-8 w-8 rounded-full bg-[#7C8363] flex items-center justify-center font-serif text-sm font-bold relative">
            Σ
            <span class="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 border border-[#322F26] animate-pulse"></span>
          </div>
          <div>
            <div class="flex items-center space-x-2">
              <h3 class="text-sm font-bold font-serif">Socrates</h3>
              <span class="text-[9px] uppercase tracking-widest text-emerald-400 font-extrabold animate-pulse">● Live Tutor</span>
            </div>
            <p id="tutor-active-topic" class="text-[10px] opacity-75 leading-none">Topic: Calculus Optimization</p>
          </div>
        </div>

        <div class="flex items-center space-x-3">
          <div class="flex flex-col items-end text-right">
            <span class="text-[10px] font-mono text-[#D48C70] font-bold">Guided Learning Session</span>
            <span id="session-step-pills" class="text-[9px] opacity-80 font-serif">Logical Stage: Step 1 / 4</span>
          </div>
        </div>
      </div>

      <!-- Socratic Core Actions bar -->
      <div id="quick-actions-bar" class="bg-[#ECEAE2] px-4 py-3 flex items-center space-x-2 overflow-x-auto border-b border-[rgba(124,131,99,0.12)]">
        <span class="text-xs font-bold text-[#7C8363] shrink-0 font-mono">Quick Inquiries:</span>
        <button onclick="sendQuickPrompt('WHY_DID_WE_DO_THAT')" class="shrink-0 text-[11px] font-semibold bg-white hover:bg-[#F9F7F2] text-[#322F26] px-3 py-1.5 rounded-full border border-gray-200 shadow-sm transition">
          🧭 Why did we make this step?
        </button>
        <button onclick="sendQuickPrompt('GIVE_ME_A_HINT')" class="shrink-0 text-[11px] font-semibold bg-white hover:bg-[#F9F7F2] text-[#322F26] px-3 py-1.5 rounded-full border border-gray-200 shadow-sm transition">
          💡 Can you give me a hint?
        </button>
        <button onclick="sendQuickPrompt('NEXT_STEP')" class="shrink-0 text-[11px] font-semibold bg-[#7C8363] hover:bg-[#686E53] text-white px-3 py-1.5 rounded-full shadow-sm transition">
          ➡️ Proceed to next step
        </button>
      </div>

      <!-- Message Chat Window -->
      <div id="chat-thread" class="flex-grow overflow-y-auto px-6 py-6 space-y-4 bg-[#FDFCF8] min-h-[350px]">
        
        <!-- Welcome message from Socrates loaded in init -->
        <div class="flex items-start space-x-3 max-w-[85%]">
          <div class="h-8 w-8 rounded-full bg-[#7C8363]/10 text-[#7C8363] card-border flex items-center justify-center font-serif text-xs font-bold shrink-0">
            Σ
          </div>
          <div class="bg-[#ECEAE2] card-border rounded-2xl rounded-tl-none p-4 text-[#322F26] text-xs space-y-1">
            <p class="font-serif font-bold text-[#7C8363]">Socrates</p>
            <p class="leading-relaxed">
              Welcome, my friend! I am your Socratic math companion. I am here to explore calculations, curves, and coordinates with you. Instead of giving away the final numerical solutions, I will walk you through, step-by-patient-step. Choose one of our challenges in the catalog, or tell me what math mystery we shall tackle!
            </p>
          </div>
        </div>

      </div>

      <!-- Typings / Loader Container -->
      <div id="chat-typing-indicator" class="hidden px-6 py-3 flex items-center space-x-2 text-[10px] font-semibold text-[#7C8363] bg-[#FDFCF8]">
        <div class="flex space-x-1 items-center mr-1">
          <span class="h-1.5 w-1.5 bg-[#7C8363] rounded-full animate-bounce" style="animation-delay: 0.1s"></span>
          <span class="h-1.5 w-1.5 bg-[#7C8363] rounded-full animate-bounce" style="animation-delay: 0.2s"></span>
          <span class="h-1.5 w-1.5 bg-[#7C8363] rounded-full animate-bounce" style="animation-delay: 0.3s"></span>
        </div>
        <span>Socrates is reflecting on your math work...</span>
      </div>

      <!-- Chat Form Input Bar with Math Tools and Live Math Preview -->
      <div class="border-t border-[rgba(124,131,99,0.12)] bg-[#F9F7F2] flex flex-col">
        
        <!-- Interactive Math Symbols Keyboard/Toolbar -->
        <div class="px-3 pt-2 pb-1.5 flex items-center space-x-1 overflow-x-auto border-b border-[rgba(124,131,99,0.06)] bg-white/50">
          <span class="text-[10px] font-bold text-[#7C8363] uppercase tracking-wider shrink-0 mr-1 select-none">Math symbols:</span>
          
          <button type="button" onclick="insertMathSymbol('^2')" class="h-6 px-2 text-[11px] font-mono font-bold card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Square">x²</button>
          <button type="button" onclick="insertMathSymbol('\\sqrt{x}')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Square Root">√x</button>
          <button type="button" onclick="insertMathSymbol('\\frac{dy}{dx}')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Fraction Derivative">dy/dx</button>
          <button type="button" onclick="insertMathSymbol('\\int_{a}^{b}')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Definite Integral">∫_a^b</button>
          <button type="button" onclick="insertMathSymbol('\\pm')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Plus-Minus">±</button>
          <button type="button" onclick="insertMathSymbol('\\infty')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Infinity">∞</button>
          <button type="button" onclick="insertMathSymbol('\\pi')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Pi">π</button>
          <button type="button" onclick="insertMathSymbol('\\theta')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Theta">θ</button>
          <button type="button" onclick="insertMathSymbol('\\Delta')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Delta">Δ</button>
          <button type="button" onclick="insertMathSymbol('\\alpha')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Alpha">α</button>
          <button type="button" onclick="insertMathSymbol('\\beta')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Beta">β</button>
          <button type="button" onclick="insertMathSymbol('\\neq')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Not Equal">≠</button>
          <button type="button" onclick="insertMathSymbol('\\ge')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Greater or Equal">≥</button>
          <button type="button" onclick="insertMathSymbol('\\le')" class="h-6 px-2 text-[11px] font-mono card-border bg-white rounded hover:bg-[#7C8363] hover:text-white transition shadow-sm float-left leading-none" title="Less or Equal">≤</button>
        </div>

        <!-- Live LaTeX/Math rendering preview pane -->
        <div id="math-preview-container" class="hidden px-4 py-2 border-b border-[rgba(124,131,99,0.06)] bg-[#ECEAE2]/40 flex items-center justify-between text-xs">
          <div class="flex items-center space-x-2">
            <span class="text-[10px] uppercase tracking-wider font-bold text-[#D48C70]">Chalkboard Preview:</span>
            <span id="live-math-preview" class="font-mono bg-white px-2 py-1 rounded border border-gray-100 italic select-all"></span>
          </div>
          <button type="button" onclick="clearInput()" class="text-[10px] text-gray-400 hover:text-gray-600 underline font-mono">Clear</button>
        </div>

        <!-- Form layout containing text input and buttons -->
        <form id="chat-form" onsubmit="handleChatSubmit(event)" class="p-3 flex items-center space-x-2 select-none">
          <div class="relative flex-grow">
            <input 
              id="chat-input" 
              type="text" 
              placeholder="Respond to Socrates, type math or click a symbol helper..." 
              autocomplete="off"
              oninput="updateMathPreview()"
              class="w-full bg-white border border-gray-200 focus:border-[#7C8363] outline-none rounded-xl pl-4 pr-10 py-3 text-xs text-[#322F26] transition shadow-inner"
            >
            <!-- Camera / Photo Attachment Trigger Simulation to fit with Android OCR context -->
            <button type="button" onclick="triggerSimulateOcrPhoto()" class="absolute right-3.5 top-2.5 h-6 w-6 text-gray-400 hover:text-[#7C8363]" title="Scan mathematical equations / attach snapshot">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-4 h-4">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z" />
                <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" />
              </svg>
            </button>
          </div>
          
          <button 
            id="chat-send-btn" 
            type="submit" 
            class="bg-[#7C8363] hover:bg-[#686E53] text-white px-4 py-3 rounded-xl transition duration-150 font-bold text-xs shrink-0 flex items-center space-x-1 shadow-sm"
          >
            <span>Send</span>
            <span>➔</span>
          </button>
        </form>
      </div>

    </div>

  </div>

  <!-- Traditional Footer -->
  <footer class="w-full border-t border-[rgba(124,131,99,0.12)] bg-[#ECEAE2] py-6 text-center text-xs text-[#7C8363] font-medium font-mono space-y-1">
    <p>Socratic Math Tutor Applet — Sync-compatible with Socratic Android SDK & Gemini models</p>
    <p class="text-[10px] opacity-75">Designed to foster human mathematical agency and conceptual thinking.</p>
  </footer>

  <!-- SCRIPT BLOCK: GRAPH CANVAS AND API DIALOG HANDLING -->
  <script>
    // PRE-SEEDED PROBLEMS SYNC WITH COMPOSABLE APP DEFINITIONS
    const PROBLEMS = {
      "optimization": {
        id: "optimization",
        title: "Calculus Optimization",
        category: "Calculus",
        description: "Find the dimensions of a rectangle with a perimeter of 100 meters that encloses the maximum area.",
        formulaText: "Maximize A = x · y subject to 2x + 2y = 100",
        difficulty: "Medium",
        socraticPrompt: "Here is an optimization problem in single-variable calculus: 'Find the dimensions of a rectangle with perimeter 100 meters that encloses the maximum area.' Show me Step 1, guiding me on how to set up the area function f(x) and its domain, without revealing the derivative or the final dimension. Ask a stimulating, warm question to let me take the first step."
      },
      "descartes": {
        id: "descartes",
        title: "Implicit Curve Differentiation",
        category: "Calculus",
        description: "Find dy/dx for the algebraic implicit curve known as the Folium of Descartes.",
        formulaText: "x³ + y³ = 6xy",
        difficulty: "Hard",
        socraticPrompt: "I am studying implicit differentiation. Find dy/dx for the Folium of Descartes: x^3 + y^3 = 6xy. Walk me through Step 1 only: differentiating both sides with respect to x. Remind me of the Chain Rule and Product Rule, but let me do the final combination. Ask a curious question to prompt me."
      },
      "planes": {
        id: "planes",
        title: "System of Linear Equations",
        category: "Algebra",
        description: "Find the unique point of intersection of three spatial planes given by this algebraic system.",
        formulaText: "3x + 2y - z = 1 \\n 2x - 2y + 4z = -2 \\n -x + 0.5y - z = 0",
        difficulty: "Medium",
        socraticPrompt: "I have a system of linear equations in three variables: [Equation 1: 3x + 2y - z = 1], [Equation 2: 2x - 2y + 4z = -2], [Equation 3: -x + 0.5y - z = 0]. Help me solve it Socratically. Walk me through the first row operation or elimination step only. Let me complete the calculation."
      },
      "integral": {
        id: "integral",
        title: "Definite Integration by Parts",
        category: "Calculus",
        description: "Evaluate the definite integral of x times the exponential function from 0 to 1.",
        formulaText: "∫[0 to 1] x · e^(2x) dx",
        difficulty: "Hard",
        socraticPrompt: "I need to solve the definite integral of x · e^(2x) dx from x=0 to x=1. Let's do this sequentially under Socratic guidance. Show me Step 1: choosing the components u and dv using the IBP heuristic. Don't integrate yet. Ask me what the resulting du and v should be."
      }
    };

    // Global application simulator states
    let currentProblemId = "optimization";
    let currentStep = 1;
    const totalSteps = 4;
    // Maintains API structure directly for Gemini compatibility
    let chatHistory = []; 

    // Quick formatted text tool to write bold text and nice listings without markup imports
    function formatTutorText(text) {
      if (!text) return "";
      
      const b = String.fromCharCode(92);
      const d = String.fromCharCode(36);
      
      // Temporary storage for math blocks to keep them safe from markdown formatting
      const mathBlocks = [];
      let placeholderIndex = 0;
      
      const delimiters = [
        { regex: new RegExp(b + d + b + d + '([\\s\\S]*?)' + b + d + b + d, 'g') },
        { regex: new RegExp(b + d + '([^' + d + ']+)' + b + d, 'g') },
        { regex: new RegExp(b + b + b + '\\[' + '([\\s\\S]*?)' + b + b + b + '\\]', 'g') },
        { regex: new RegExp(b + b + b + '\\(' + '([\\s\\S]*?)' + b + b + b + '\\)', 'g') }
      ];
      
      let processedText = text;
      
      // Extract all math blocks and replace with unique placeholders
      delimiters.forEach((delim) => {
        processedText = processedText.replace(delim.regex, (match) => {
          const placeholder = `__MATH_PLACEHOLDER_${placeholderIndex++}__`;
          mathBlocks.push({ placeholder, match });
          return placeholder;
        });
      });
      
      // Perform standard markdown replacement on the non-math text
      let formatted = processedText
        .replace(/\\*\\*(.*?)\\*\\*/g, '<strong class="font-bold text-[#7C8363]">$1</strong>')
        .replace(/\\*(.*?)\\*/g, '<em class="italic text-gray-800">$1</em>')
        .replace(/`([^`]+)`/g, '<code class="font-mono bg-[#ECEAE2] px-1 py-0.5 rounded text-[11px] font-bold text-[#D48C70]">$1</code>')
        .replace(/\\n/g, '<br>');
        
      // Restore the math blocks untouched
      mathBlocks.forEach(item => {
        formatted = formatted.replace(item.placeholder, item.match);
      });
      
      return formatted;
    }

    // Robust mathematical equation preservation and auto-rendering using KaTeX
    function renderMath(element) {
      if (!element) return;
      if (typeof renderMathInElement === 'function') {
        const b = String.fromCharCode(92);
        renderMathInElement(element, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: b + '[', right: b + ']', display: true },
            { left: b + '(', right: b + ')', display: false }
          ],
          throwOnError: false
        });
        
        // Add Copy-to-Clipboard overlays for all rendered equations
        addEquationCopyButtons(element);
      }
    }

    // Process rendered math equations to embed clipboard features
    function addEquationCopyButtons(container) {
      if (!container) return;
      
      // 1. Process block display equations (.katex-display)
      const displays = container.querySelectorAll('.katex-display');
      displays.forEach(displayEl => {
        if (displayEl.classList.contains('copy-processed')) return;
        displayEl.classList.add('copy-processed');
        
        // Find LaTeX source inside annotation
        const annotation = displayEl.querySelector('annotation');
        const latex = annotation ? annotation.textContent.trim() : '';
        if (!latex) return;
        
        // Wrap displayEl in a relative container styled smoothly for high visibility matches
        const wrapper = document.createElement('div');
        wrapper.className = 'relative group my-3 border border-slate-200/60 hover:border-[#7C8363]/40 rounded-xl p-4 bg-white/45 backdrop-blur-sm transition-all shadow-sm';
        
        displayEl.parentNode.insertBefore(wrapper, displayEl);
        wrapper.appendChild(displayEl);
        
        // Create an elegant Floating Copy Button
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 focus:opacity-100 h-7 w-7 rounded-lg bg-white/90 border border-gray-200 flex items-center justify-center text-gray-500 hover:text-[#7C8363] hover:border-[#7C8363]/40 shadow-sm transition-all cursor-pointer backdrop-blur-sm';
        btn.title = 'Copy standard LaTeX code';
        btn.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-3.5 h-3.5">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.666 3.888A2.25 2.25 0 0 0 13.524 2.25h-3.048a2.25 2.25 0 0 0-2.142 1.638L7.545 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V8.25A2.25 2.25 0 0 0 18.75 6h-2.295l-.789-2.112ZM12 11.25a.75.75 0 0 1 .75.75v3.75a.75.75 0 0 1-1.5 0V12a.75.75 0 0 1 .75-.75Zm0-2.25a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z" />
          </svg>
        `;
        
        btn.onclick = (e) => {
          e.stopPropagation();
          copyTextToClipboard(latex, btn);
        };
        
        wrapper.appendChild(btn);
      });
      
      // 2. Process inline math equations (.katex) that are NOT already in block display
      const inlineKates = container.querySelectorAll('.katex:not(.katex-display .katex)');
      inlineKates.forEach(inlineEl => {
        if (inlineEl.classList.contains('copy-processed')) return;
        inlineEl.classList.add('copy-processed');
        
        const annotation = inlineEl.querySelector('annotation');
        const latex = annotation ? annotation.textContent.trim() : '';
        if (!latex) return;
        
        // Enhance interactive experience for inline snippets
        inlineEl.classList.add('cursor-pointer', 'hover:bg-[#7C8363]/10', 'px-1', 'py-0.5', 'rounded', 'transition-colors', 'inline-flex', 'items-center', 'break-all');
        inlineEl.title = "Click to copy LaTeX code: " + latex;
        
        inlineEl.onclick = (e) => {
          e.stopPropagation();
          copyTextToClipboard(latex, inlineEl, true);
        };
      });
    }

    // Modern and secure Clipboard API copy action
    function copyTextToClipboard(text, triggerEl, isInline = false) {
      if (!text) return;
      
      navigator.clipboard.writeText(text).then(() => {
        // Trigger responsive feedback animations based on inline vs block
        if (isInline) {
          const originalBg = triggerEl.style.backgroundColor;
          triggerEl.style.backgroundColor = 'rgba(124, 131, 99, 0.25)';
          
          showTemporaryToast("Copied LaTeX: " + text);
          
          setTimeout(() => {
            triggerEl.style.backgroundColor = originalBg;
          }, 800);
        } else {
          // Play smooth icon transition indicator
          const originalHTML = triggerEl.innerHTML;
          triggerEl.innerHTML = `
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5 text-emerald-600 animate-pulse">
              <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
            </svg>
          `;
          triggerEl.classList.add('bg-emerald-50', 'border-emerald-200');
          
          showTemporaryToast("Copied LaTeX formula success!");
          
          setTimeout(() => {
            triggerEl.innerHTML = originalHTML;
            triggerEl.classList.remove('bg-emerald-50', 'border-emerald-200');
          }, 1500);
        }
      }).catch(err => {
        console.warn('Clipboard write fallback initialized due to context constraints:', err);
        // Fallback for isolated web views or restricted frames
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try {
          document.execCommand('copy');
          showTemporaryToast("Copied math equation!");
        } catch (fallbackErr) {
          console.error('Fallback clipboard action failed:', fallbackErr);
        }
        document.body.removeChild(textArea);
      });
    }

    // Dynamic and responsive toast notification
    function showTemporaryToast(message) {
      let toast = document.getElementById("math-toast");
      if (!toast) {
        toast = document.createElement("div");
        toast.id = "math-toast";
        toast.className = "fixed bottom-6 right-6 z-[9999] bg-[#322F26] text-[#F9F7F2] font-mono text-[10px] sm:text-xs font-bold px-4 py-3 rounded-xl shadow-lg border border-[#7C8363]/30 transition-all duration-300 transform translate-y-10 opacity-0 flex items-center space-x-2";
        document.body.appendChild(toast);
      }
      
      toast.innerHTML = `
        <span class="text-[#7C8363] text-sm leading-none">✓</span>
        <span>${message}</span>
      `;
      
      // Reset animations
      toast.classList.remove("translate-y-10", "opacity-0");
      toast.classList.add("translate-y-0", "opacity-100");
      
      if (window.toastTimeout) {
        clearTimeout(window.toastTimeout);
      }
      
      window.toastTimeout = setTimeout(() => {
        toast.classList.remove("translate-y-0", "opacity-100");
        toast.classList.add("translate-y-10", "opacity-0");
      }, 2400);
    }

    // Insert mathematical formula at current caret/cursor position
    function insertMathSymbol(symbol) {
      const input = document.getElementById("chat-input");
      if (!input) return;
      
      const scrollPos = input.scrollTop;
      let caretPos = input.selectionStart || 0;
      const textVal = input.value;
      
      // Pad single operators beautifully if required
      let insertStr = symbol;
      if (textVal.length > 0 && caretPos > 0 && textVal[caretPos - 1] !== ' ' && !symbol.startsWith('^')) {
        insertStr = ' ' + symbol;
      }
      
      input.value = textVal.substring(0, caretPos) + insertStr + textVal.substring(caretPos);
      const newPos = caretPos + insertStr.length;
      input.selectionStart = newPos;
      input.selectionEnd = newPos;
      input.focus();
      input.scrollTop = scrollPos;
      updateMathPreview();
    }

    // Dynamic real-time math live preview generator
    function updateMathPreview() {
      const input = document.getElementById("chat-input");
      const preview = document.getElementById("live-math-preview");
      const previewContainer = document.getElementById("math-preview-container");
      if (!input || !preview || !previewContainer) return;
      
      const text = input.value;
      if (!text.trim()) {
        previewContainer.classList.add("hidden");
        return;
      }
      
      previewContainer.classList.remove("hidden");
      
      // Detect if user is typing mathematical syntax and auto-wrap for user convenience
      let draftText = text;
      const hasMathMarkers = text.includes('\\') || text.includes('^') || text.includes('_') || text.includes('{') || text.includes('}');
      if (hasMathMarkers && !text.includes('$')) {
        draftText = '$' + text + '$';
      }
      
      preview.innerHTML = formatTutorText(draftText);
      renderMath(preview);
    }

    // Clears chat text box and hides preview container
    function clearInput() {
      const input = document.getElementById("chat-input");
      const previewContainer = document.getElementById("math-preview-container");
      if (input) input.value = "";
      if (previewContainer) previewContainer.classList.add("hidden");
    }

    // Simulates an Android OCR camera scanner for math sheets / workbook snapshots
    function triggerSimulateOcrPhoto() {
      // Create active chat dialog popup/banner on thread
      const thread = document.getElementById("chat-thread");
      
      // Let's create an elegant temporary block for OCR selection
      const ocrBlock = document.createElement("div");
      ocrBlock.className = "bg-[#7C8363]/5 border-2 border-dashed border-[#7C8363]/40 rounded-2xl p-5 my-3 animate-fade-in space-y-3";
      ocrBlock.id = "simulated-ocr-modal";
      
      ocrBlock.innerHTML = `
        <div class="flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <span class="text-base">📷</span>
            <span class="text-xs font-bold text-[#7C8363] uppercase tracking-wider">Simulated Camera OCR Scanner</span>
          </div>
          <button type="button" onclick="this.parentElement.parentElement.remove()" class="text-gray-400 hover:text-gray-600 font-bold text-xs">✕ Dismiss</button>
        </div>
        <p class="text-xs text-[#5F5A4E] leading-relaxed">
          The Android version of Socrates uses local computer vision (OCR) to snap pictures of scribbled homework or textbooks. Choose a formula underneath to simulate scanning it with your lens:
        </p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left pt-1">
          <button type="button" onclick="selectOcrFormula('f(x) = x^2 \\\\ln(x)', this)" class="bg-white hover:bg-[#7C8363]/15 p-2 rounded-lg card-border text-xs text-slate-800 transition text-left cursor-pointer font-mono font-bold">
            f(x) = x² ln(x)
          </button>
          <button type="button" onclick="selectOcrFormula('\\\\lim_{x \\\\to 0} \\\\frac{\\\\sin x}{x}', this)" class="bg-white hover:bg-[#7C8363]/15 p-2 rounded-lg card-border text-xs text-slate-800 transition text-left cursor-pointer font-mono font-bold">
            lim_{x→0} (sin x)/x
          </button>
          <button type="button" onclick="selectOcrFormula('\\\\int x^2 \\\\cos(x) dx', this)" class="bg-white hover:bg-[#7C8363]/15 p-2 rounded-lg card-border text-xs text-slate-800 transition text-left cursor-pointer font-mono font-bold">
            ∫ x² cos(x) dx
          </button>
          <button type="button" onclick="selectOcrFormula('\\\\frac{d}{dx}[xe^{-3x}]', this)" class="bg-white hover:bg-[#7C8363]/15 p-2 rounded-lg card-border text-xs text-slate-800 transition text-left cursor-pointer font-mono font-bold">
            d/dx [x e^{-3x}]
          </button>
        </div>
      `;
      
      thread.appendChild(ocrBlock);
      scrollChatToBottom();
    }

    // Helper to snap selected formula into the input
    function selectOcrFormula(formula, btn) {
      const input = document.getElementById("chat-input");
      if (input) {
        input.value = formula;
        updateMathPreview();
        input.focus();
      }
      const modal = document.getElementById("simulated-ocr-modal");
      if (modal) {
        // Highlighting snapshot success message
        const welcomeBadge = document.createElement("div");
        welcomeBadge.className = "w-full text-center py-2 bg-[#7C8363]/15 rounded-xl border border-[#7C8363]/20 text-[11px] text-[#7C8363] font-bold mt-2 animate-pulse";
        welcomeBadge.innerText = "📸 Snapshot formula loaded to chalk! Click 'Send' to solve with Socrates.";
        modal.appendChild(welcomeBadge);
        
        setTimeout(() => {
          modal.remove();
        }, 2500);
      }
    }

    // Scroll to the bottom of the chat pane
    function scrollChatToBottom() {
      const chat = document.getElementById("chat-thread");
      if (chat) {
        chat.scrollTop = chat.scrollHeight;
      }
    }

    // Checking if Settings contain the API Key
    async function checkAPIKeyConfig() {
      try {
        const response = await fetch('/api/status');
        const data = await response.json();
        
        const badge = document.getElementById("api-status-badge");
        const dot = document.getElementById("api-status-dot");
        const text = document.getElementById("api-status-text");
        const banner = document.getElementById("missing-key-banner");

        badge.classList.remove("hidden");
        if (data.configured) {
          dot.className = "h-1.5 w-1.5 rounded-full bg-emerald-500";
          text.innerText = "Gemini Key: Active";
          badge.className = "hidden md:flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-medium font-mono border border-emerald-200 text-emerald-800 bg-emerald-50";
          banner.classList.add("hidden");
        } else {
          dot.className = "h-1.5 w-1.5 rounded-full bg-[#D48C70]";
          text.innerText = "Gemini Key: Inactive";
          badge.className = "hidden md:flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-medium font-mono border border-[#D48C70]/30 text-[#D48C70] bg-[#D48C70]/5";
          banner.classList.remove("hidden");
        }
      } catch (err) {
        console.error('[Config Check Failure]', err);
      }
    }

    // Renders the Composed canvas matching our Kotlin logic
    function drawPaperGrid(ctx, canvas, drawBody) {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      // Chalk grid overlay
      const gridSpacing = 20;
      ctx.strokeStyle = '#ECEAE2';
      ctx.lineWidth = 1;

      for (let y = 0; y < height; y += gridSpacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      for (let x = 0; x < width; x += gridSpacing) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }

      drawBody(ctx, window.devicePixelRatio ? width / window.devicePixelRatio : width, window.devicePixelRatio ? height / window.devicePixelRatio : height);
    }

    function renderCanvas(problemId) {
      const canvas = document.getElementById('math-canvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      
      const rect = canvas.getBoundingClientRect();
      const pRatio = window.devicePixelRatio || 1;
      
      canvas.width = rect.width * pRatio;
      canvas.height = rect.height * pRatio;
      ctx.resetTransform();
      ctx.scale(pRatio, pRatio);
      
      const w = rect.width;
      const h = rect.height;

      if (problemId === 'optimization') {
        drawPaperGrid(ctx, canvas, (ctx, w, h) => {
          const margin = 30;
          const peakX = w / 2;
          const peakY = margin + 10;

          // Draw graph parabola
          ctx.beginPath();
          ctx.strokeStyle = '#7C8363';
          ctx.lineWidth = 3;
          for (let px = 0; px <= 100; px++) {
            const ratio = px / 100;
            const xVal = ratio * 50;
            const area = xVal * (50 - xVal);

            const xCoord = margin + ratio * (w - 2 * margin);
            const yCoord = h - margin - (area / 625) * (h - margin - peakY);

            if (px === 0) ctx.moveTo(xCoord, yCoord);
            else ctx.lineTo(xCoord, yCoord);
          }
          ctx.stroke();

          // Peak
          ctx.beginPath();
          ctx.arc(peakX, peakY, 6, 0, 2 * Math.PI);
          ctx.fillStyle = '#D48C70';
          ctx.fill();

          ctx.font = '10px JetBrains Mono, monospace';
          ctx.fillStyle = '#322F26';
          ctx.fillText("Max Area: 625 m²", peakX - 45, peakY - 12);

          // Small helper sketch
          ctx.strokeStyle = '#7C8363';
          ctx.lineWidth = 1.5;
          ctx.fillStyle = 'rgba(124, 131, 99, 0.1)';
          ctx.fillRect(w - 70, 15, 50, 25);
          ctx.strokeRect(w - 70, 15, 50, 25);
        });
      } else if (problemId === 'descartes') {
        drawPaperGrid(ctx, canvas, (ctx, w, h) => {
          const centerX = w / 2;
          const centerY = h / 2;
          const scale = 11;

          // Axes
          ctx.strokeStyle = '#90A4AE';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(10, centerY);
          ctx.lineTo(w - 10, centerY);
          ctx.moveTo(centerX, 10);
          ctx.lineTo(centerX, h - 10);
          ctx.stroke();

          // Asymptote dashed line (x + y + 2*a/3 = 0)
          ctx.strokeStyle = '#E57373';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(centerX - 80, centerY - (80 - 15) );
          ctx.lineTo(centerX + 80, centerY + (80 + 15) );
          ctx.stroke();
          ctx.setLineDash([]);

          // Curve
          ctx.strokeStyle = '#D48C70';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          let first = true;
          const a = 11;
          
          for (let i = -80; i <= 300; i += 2) {
            const t = i / 100;
            if (t === -1) continue;
            const denom = 1 + Math.pow(t, 3);
            if (Math.abs(denom) < 0.05) continue;

            const px = (3 * a * t) / denom;
            const py = (3 * a * t * t) / denom;

            const sx = centerX + px * scale;
            const sy = centerY - py * scale;

            if (sx >= 0 && sx <= w && sy >= 0 && sy <= h) {
              if (first) {
                ctx.moveTo(sx, sy);
                first = false;
              } else {
                ctx.lineTo(sx, sy);
              }
            }
          }
          ctx.stroke();
          
          ctx.beginPath();
          ctx.arc(centerX, centerY, 4, 0, 2 * Math.PI);
          ctx.fillStyle = '#7C8363';
          ctx.fill();
        });
      } else if (problemId === 'planes') {
        drawPaperGrid(ctx, canvas, (ctx, w, h) => {
          const centerX = w / 2;
          const centerY = h / 2 + 10;
          const arrowLength = 55;

          ctx.strokeStyle = '#78909C';
          ctx.lineWidth = 1.5;
          
          ctx.beginPath();
          ctx.moveTo(centerX, centerY);
          ctx.lineTo(centerX, centerY - arrowLength);
          ctx.moveTo(centerX, centerY);
          ctx.lineTo(centerX - arrowLength * 0.86, centerY + arrowLength * 0.5);
          ctx.moveTo(centerX, centerY);
          ctx.lineTo(centerX + arrowLength * 0.86, centerY + arrowLength * 0.5);
          ctx.stroke();

          // Plane vectors
          ctx.fillStyle = 'rgba(212, 140, 112, 0.15)';
          ctx.strokeStyle = 'rgba(212, 140, 112, 0.7)';
          ctx.beginPath();
          ctx.moveTo(centerX - 30, centerY - 40);
          ctx.lineTo(centerX + 45, centerY - 25);
          ctx.lineTo(centerX + 15, centerY + 20);
          ctx.lineTo(centerX - 55, centerY + 10);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = 'rgba(124, 131, 99, 0.15)';
          ctx.strokeStyle = 'rgba(124, 131, 99, 0.7)';
          ctx.beginPath();
          ctx.moveTo(centerX - 40, centerY - 20);
          ctx.lineTo(centerX + 40, centerY - 35);
          ctx.lineTo(centerX + 30, centerY + 30);
          ctx.lineTo(centerX - 50, centerY + 40);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Node Coordinate marker
          ctx.beginPath();
          ctx.arc(centerX - 10, centerY + 2, 5, 0, 2 * Math.PI);
          ctx.fillStyle = '#E53935';
          ctx.fill();
        });
      } else if (problemId === 'integral') {
        drawPaperGrid(ctx, canvas, (ctx, w, h) => {
          const centerX = w / 5;
          const baseLineY = h - 30;
          const plotWidth = w - centerX - 30;
          const plotHeight = baseLineY - 15;
          const peakVal = 1.0 * Math.exp(2.0);

          ctx.strokeStyle = '#90A4AE';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(centerX - 20, baseLineY);
          ctx.lineTo(w - 10, baseLineY);
          ctx.moveTo(centerX, 10);
          ctx.lineTo(centerX, h - 10);
          ctx.stroke();

          // Curve outline and fill
          ctx.fillStyle = 'rgba(124, 131, 99, 0.15)';
          ctx.strokeStyle = '#D48C70';
          ctx.lineWidth = 2.5;

          ctx.beginPath();
          ctx.moveTo(centerX, baseLineY);
          for (let px = 0; px <= 100; px++) {
            const ratio = px / 100;
            const xVal = ratio * 1.2;
            const yVal = xVal * Math.exp(2 * xVal);

            const sx = centerX + ratio * plotWidth;
            const sy = baseLineY - (yVal / peakVal) * plotHeight;

            ctx.lineTo(sx, sy);
          }
          ctx.lineTo(centerX + plotWidth, baseLineY);
          ctx.closePath();
          ctx.fill();

          ctx.beginPath();
          let first = true;
          for (let px = 0; px <= 100; px++) {
            const ratio = px / 100;
            const xVal = ratio * 1.2;
            const yVal = xVal * Math.exp(2 * xVal);

            const sx = centerX + ratio * plotWidth;
            const sy = baseLineY - (yVal / peakVal) * plotHeight;

            if (first) {
              ctx.moveTo(sx, sy);
              first = false;
            } else {
              ctx.lineTo(sx, sy);
            }
          }
          ctx.stroke();

          // Limit line at x = 1
          const xLimitCoord = centerX + (1.0 / 1.2) * plotWidth;
          const limitY = baseLineY - (1.0 * Math.exp(2.0) / peakVal) * plotHeight;
          ctx.strokeStyle = '#757575';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(xLimitCoord, baseLineY);
          ctx.lineTo(xLimitCoord, limitY);
          ctx.stroke();
          ctx.setLineDash([]);
        });
      }
    }

    // Handles picking a seeded textbook mathematical challenge
    async function selectProblem(problemId) {
      currentProblemId = problemId;
      currentStep = 1;
      
      const prob = PROBLEMS[problemId];
      if (!prob) return;

      // Unselect previous visual highlights and highlight the newly selected element
      document.querySelectorAll("#problem-list > div").forEach(el => {
        el.className = "group bg-white hover:bg-[#ECEAE2]/40 p-4 rounded-xl card-border shadow-sm cursor-pointer transition flex items-start justify-between border-l-4 border-l-transparent";
      });
      
      const activeCard = document.getElementById("prob-" + problemId);
      if (activeCard) {
        activeCard.className = "group bg-white hover:bg-[#ECEAE2]/40 p-4 rounded-xl card-border shadow-sm cursor-pointer transition flex items-start justify-between border-l-4 border-l-[#7C8363]";
      }

      // Sync header and equations
      document.getElementById("tutor-active-topic").innerText = "Topic: " + prob.title;
      document.getElementById("active-formula-label").innerText = prob.formulaText;
      document.getElementById("session-step-pills").innerText = "Logical Stage: Step " + currentStep + " / 4";

      // Re-plot vector graph on canvas
      renderCanvas(problemId);

      // Clean the chat sandbox and stream initial prompt
      const thread = document.getElementById("chat-thread");
      thread.innerHTML = "";

      // Insert Student's select indicator bubble
      addChatBubble("student", "Let's study the challenge: '" + prob.title + "' - " + prob.description);

      // Reset request list
      chatHistory = [];
      chatHistory.push({
        role: "user",
        parts: [{ text: prob.socraticPrompt }]
      });

      // Submit API query
      await querySocrates(chatHistory);
    }

    // Connects web interface to the server proxy `/api/chat`
    async function querySocrates(payloadHistory) {
      const loader = document.getElementById("chat-typing-indicator");
      const formInput = document.getElementById("chat-input");
      const sendBtn = document.getElementById("chat-send-btn");

      loader.classList.remove("hidden");
      formInput.disabled = true;
      sendBtn.disabled = true;
      scrollChatToBottom();

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: payloadHistory })
        });
        
        const data = await res.json();
        loader.classList.add("hidden");
        formInput.disabled = false;
        sendBtn.disabled = false;

        if (data.error) {
          addChatBubble("socrates-err", data.error);
        } else {
          // Socrates returned content! Format and append to sandbox.
          addChatBubble("socrates", data.text);
          // Sync it into local chat histories to maintain the discussion flow contextually
          chatHistory.push({
            role: "model",
            parts: [{ text: data.text }]
          });
        }
      } catch (err) {
        loader.classList.add("hidden");
        formInput.disabled = false;
        sendBtn.disabled = false;
        addChatBubble("socrates-err", "Lost path to Socrates' chalk. Please verify that your dev server is active and the network is working: " + err.message);
      }
      scrollChatToBottom();
    }

    // Form submission processing
    async function handleChatSubmit(event) {
      event.preventDefault();
      const input = document.getElementById("chat-input");
      const text = input.value.trim();
      if (!text) return;

      clearInput();
      
      // Add Student user text
      addChatBubble("student", text);
      chatHistory.push({
        role: "user",
        parts: [{ text: text }]
      });

      // Query Gemini
      await querySocrates(chatHistory);
    }

    // Triggers Socrates to evaluate the currently selected math problem and provide a subtle nudge/guiding hint
    async function triggerRequestHint() {
      // Find current problem info based on global currentProblemId
      let problemTitle = "Calculus Optimization";
      let problemFormula = "A = x · y";
      
      if (typeof currentProblemId !== 'undefined' && currentProblemId) {
        const prob = PROBLEMS[currentProblemId];
        if (prob) {
          problemTitle = prob.title;
          problemFormula = prob.formulaText || "";
        }
      }

      const label = `💡 Hint Request: [${problemTitle}]`;
      const promptText = `I am currently studying the task "${problemTitle}" featuring the formula "${problemFormula}". Can you provide a subtle, Socratic nudge or guiding hint to help me figure out the next step myself? Please do NOT provide any direct steps or any numeric answers. Just give a gentle guiding clue or conceptual question.`;

      // Trigger user side message bubble
      addChatBubble("student", label);
      
      // Update chat history list
      chatHistory.push({
        role: "user",
        parts: [{ text: promptText }]
      });

      // Query Socrates Gemini API
      await querySocrates(chatHistory);
    }

    // Handles clicking are preset prompt buttons: why? hint? proceeding step?
    async function sendQuickPrompt(type) {
      let label = "";
      let promptText = "";

      if (type === "WHY_DID_WE_DO_THAT") {
        label = "🧭 Why did we make this step?";
        promptText = "Why did we do that? Could you explain the specific concept behind this step?";
      } else if (type === "GIVE_ME_A_HINT") {
        label = "💡 Can you give me a small hint?";
        promptText = "I'm stuck. Can you give me a small hint for this current calculation?";
      } else if (type === "NEXT_STEP") {
        label = "➡️ Let's proceed to the next step, please.";
        promptText = "I feel ready for the next step. Let's move on!";
        // Increment step indicator inside client
        if (currentStep < totalSteps) {
          currentStep++;
          document.getElementById("session-step-pills").innerText = "Logical Stage: Step " + currentStep + " / 4";
        }
      }

      addChatBubble("student", label);
      chatHistory.push({
        role: "user",
        parts: [{ text: promptText }]
      });

      await querySocrates(chatHistory);
    }

    // Generic chat wrapper to output conversation bubbles
    function addChatBubble(role, text) {
      const thread = document.getElementById("chat-thread");
      const bubbleContainer = document.createElement("div");
      
      if (role === "student") {
        bubbleContainer.className = "flex items-start justify-end space-x-3 max-w-[85%] ml-auto";
        bubbleContainer.innerHTML = \`
          <div class="bg-[#D48C70]/15 border border-[#D48C70]/25 rounded-2xl rounded-tr-none p-4 text-[#322F26] text-xs font-medium leading-relaxed">
            \${formatTutorText(text)}
          </div>
          <div class="h-8 w-8 rounded-full bg-[#D48C70]/10 text-[#D48C70] card-border flex items-center justify-center font-bold text-xs shrink-0 font-mono">
            U
          </div>
        \`;
      } else if (role === "socrates-err") {
        bubbleContainer.className = "flex items-start space-x-3 max-w-[90%]";
        bubbleContainer.innerHTML = \`
          <div class="h-8 w-8 rounded-full bg-[#D48C70]/10 text-[#D48C70] card-border flex items-center justify-center font-bold text-xs shrink-0 font-mono">
            ⚠️
          </div>
          <div class="bg-red-50 border border-red-200 text-red-900 rounded-2xl rounded-tl-none p-4 text-xs space-y-1 leading-relaxed">
            <p class="font-serif font-bold text-red-700">Tutor Session Link Interrupted</p>
            <p>\${text}</p>
          </div>
        \`;
      } else {
        bubbleContainer.className = "flex items-start space-x-3 max-w-[85%] animate-fade-in";
        bubbleContainer.innerHTML = \`
          <div class="h-8 w-8 rounded-full bg-[#7C8363]/10 text-[#7C8363] card-border flex items-center justify-center font-serif text-xs font-bold shrink-0">
            Σ
          </div>
          <div class="bg-[#ECEAE2] card-border rounded-2xl rounded-tl-none p-4 text-[#322F26] text-xs space-y-1">
            <p class="font-serif font-bold text-[#7C8363]">Socrates</p>
            <p class="leading-relaxed">\${formatTutorText(text)}</p>
          </div>
        \`;
      }
      
      thread.appendChild(bubbleContainer);
      renderMath(bubbleContainer);
      scrollChatToBottom();
    }

    // Window loads and starts the canvas rendering and configuration checks
    window.onload = async () => {
      await checkAPIKeyConfig();
      renderCanvas("optimization");
      renderMath(document.getElementById("chat-thread"));
      
      // Auto-resize canvas on window resizing dynamically with debounce
      let resizeTimeout;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
          renderCanvas(currentProblemId);
        }, 150);
      });
    };
  </script>

</body>
</html>`;
}
