import { connect } from '../../../tools/flow/flow-video.mjs';
import {
  controlColabInDebugBrowser,
  getColabStatusInDebugBrowser,
  openAndRunColabInDebugBrowser,
} from '../../../tools/flow/colab-browser-driver.mjs';

const COLAB_URL = 'https://colab.research.google.com/drive/1FRlCEl0L3QLiIFCGwqTmk3zAcsxW5sYH';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function clickConnectAndDismissDialogs(page) {
  await page.evaluate(() => {
    // Dismiss "Cannot connect to GPU backend" or similar modal dialogs if present
    const btns = Array.from(document.querySelectorAll('mwc-dialog button, md-dialog button, [role="dialog"] button, .colab-dialog button'));
    for (const b of btns) {
      const txt = (b.innerText || b.textContent || '').trim().toLowerCase();
      if (txt === 'ok' || txt === 'cancel' || txt === 'close' || txt === 'dismiss') {
        b.click();
      }
    }
    // Click Connect button if not already connected
    const cb = document.querySelector('colab-connect-button');
    const txt = (cb?.innerText || '').trim();
    if (cb && /^connect\b/i.test(txt) && !/ram|disk|connected|initializing|connecting/i.test(txt)) {
      const innerBtn = cb.shadowRoot?.querySelector('button') || cb.querySelector('button') || cb;
      innerBtn.click();
    }
  }).catch(() => {});
}

async function main() {
  console.log('Opening Solar System 4K Colab notebook & selecting L4 GPU...');
  const init = await openAndRunColabInDebugBrowser({
    colabUrl: COLAB_URL,
    runtime: 'L4',
    autoRun: false,
    changeRuntime: true,
    log: (m) => console.log('[colab]', m),
  });
  console.log('Initial status:', JSON.stringify({ state: init.state, runtimeBadge: init.runtimeBadge, title: init.title }));

  if (init.state === 'awaiting_login') {
    console.log('ACTION_REQUIRED: Please sign in to Google Colab in the opened Debug Browser window.');
    return;
  }

  const browser = await connect(() => {});
  const findPage = () => {
    for (const ctx of browser.contexts()) {
      for (const p of ctx.pages()) {
        if ((p.url() || '').includes('1FRlCEl0L3QLiIFCGwqTmk3zAcsxW5sYH')) return p;
      }
    }
    return null;
  };

  for (let attempt = 1; attempt <= 40; attempt++) {
    const page = findPage();
    if (page) {
      await clickConnectAndDismissDialogs(page);
    }
    await sleep(8000);
    const st = await getColabStatusInDebugBrowser({ colabUrl: COLAB_URL });
    const badge = String(st.runtimeBadge || '');
    console.log(`[Attempt ${attempt}] state=${st.state} | badge="${badge}"`);

    const isConnected = /ram|disk/i.test(badge) && !/connecting|initializing|allocating/i.test(badge);
    if (isConnected) {
      console.log('✅ L4 GPU Runtime CONNECTED! Triggering Run All...');
      await controlColabInDebugBrowser({ colabUrl: COLAB_URL, action: 'run_all', log: (m) => console.log('[colab]', m) });
      await sleep(4000);
      const after = await getColabStatusInDebugBrowser({ colabUrl: COLAB_URL });
      console.log('🚀 Run All triggered! Status:', JSON.stringify({ state: after.state, runningCells: after.runningCells, runtimeBadge: after.runtimeBadge }));
      process.exit(0);
    }

    if (attempt % 3 === 0) {
      console.log('Re-confirming L4 GPU runtime selection...');
      await controlColabInDebugBrowser({ colabUrl: COLAB_URL, action: 'change_runtime', runtime: 'L4', log: (m) => console.log('[colab]', m) });
    }
    await sleep(12000);
  }
  console.log('Still waiting for L4 GPU after 40 attempts.');
  process.exit(0);
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
