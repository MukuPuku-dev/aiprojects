import fs from 'node:fs';
import path from 'node:path';
import { connect } from './flow-video.mjs';

export const YOUTUBE_STUDIO_URL = 'https://studio.youtube.com';
export const DEFAULT_YOUTUBE_CHANNEL_URL = 'https://studio.youtube.com/channel/UCcaV6jyvkgbjdaCt9eICJdQ';

const VISIBILITY_NAMES = {
  private: 'PRIVATE',
  unlisted: 'UNLISTED',
  public: 'PUBLIC'
};

export function normalizeYouTubeChannelUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return DEFAULT_YOUTUBE_CHANNEL_URL;
  // Bare UC... channel ID
  if (/^UC[a-zA-Z0-9_-]{10,}$/.test(s)) {
    return `https://studio.youtube.com/channel/${s}`;
  }
  const m = s.match(/channel\/(UC[a-zA-Z0-9_-]+)/i);
  if (m) {
    return `https://studio.youtube.com/channel/${m[1]}`;
  }
  if (/^https?:\/\/studio\.youtube\.com/i.test(s)) {
    return s.replace(/\/+$/, '');
  }
  return DEFAULT_YOUTUBE_CHANNEL_URL;
}

async function attachFileViaCdp(page, absFilePath, log) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable').catch(() => {});
    const evalRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const deepFind = (root, sel) => {
          const direct = root.querySelector(sel);
          if (direct) return direct;
          for (const el of root.querySelectorAll('*')) {
            if (el.shadowRoot) {
              const found = deepFind(el.shadowRoot, sel);
              if (found) return found;
            }
          }
          return null;
        };
        return deepFind(document, 'ytcp-uploads-file-picker input[type="file"]')
          || deepFind(document, 'input[type="file"][name="Filedata"]')
          || deepFind(document, 'input[type="file"]');
      })()`,
      returnByValue: false
    });
    const objectId = evalRes?.result?.objectId;
    if (!objectId) return false;
    const { node } = await cdp.send('DOM.describeNode', { objectId });
    if (!node?.backendNodeId) return false;
    await cdp.send('DOM.setFileInputFiles', {
      backendNodeId: node.backendNodeId,
      files: [absFilePath]
    });
    log('Video file attached directly via CDP without OS file dialog ✓');
    return true;
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/**
 * Uploads an exported episode video to YouTube Studio using the logged-in Chrome CDP profile.
 * Requires the user to be signed into YouTube Studio in that Chrome profile.
 */
export async function uploadToYouTube({
  filePath,
  title,
  description = '',
  visibility = 'unlisted',
  channelUrl = DEFAULT_YOUTUBE_CHANNEL_URL,
  log = console.log
}) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('Exported episode video not found. Click "Export Video" first.');
  }
  const absFilePath = path.resolve(filePath);
  const targetStudioUrl = normalizeYouTubeChannelUrl(channelUrl);
  const cleanTitle = String(title || 'Ink Explainer Episode').replace(/\s+/g, ' ').trim().slice(0, 100);
  const cleanDesc = String(description || '').trim().slice(0, 5000);
  const visName = VISIBILITY_NAMES[String(visibility || 'unlisted').toLowerCase()] || 'UNLISTED';

  const browser = await connect(log);
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();
  await page.bringToFront().catch(() => {});

  try {
    const pause = ms => page.waitForTimeout(ms);

    log(`Opening YouTube Studio (${targetStudioUrl})...`);
    await page.goto(targetStudioUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await pause(3000);

    if (/accounts\.google\.com/i.test(page.url())) {
      throw new Error('Sign into YouTube Studio in the Flow Chrome window, then try again.');
    }

    const createBtn = page.locator('#create-icon, button[aria-label="Create"], ytcp-button#create-icon').first();
    await createBtn.waitFor({ state: 'visible', timeout: 30000 });
    await pause(1000);
    await createBtn.click();
    await pause(1500);

    const uploadItem = page.locator('#text-item-0, tp-yt-paper-item:has-text("Upload videos"), [test-id="upload"]').first();
    await uploadItem.waitFor({ state: 'visible', timeout: 15000 });
    await uploadItem.click();
    await pause(2000);

    // IMPORTANT: Attach the file directly via CDP DOM.setFileInputFiles (by backendNodeId)
    // WITHOUT clicking "Select files" so the native Windows "Open" file dialog never pops up,
    // and avoiding Playwright's locator.setInputFiles() which hangs/times out over connectOverCDP.
    log(`Attaching ${absFilePath} directly to YouTube Studio uploader...`);
    const fileInput = page.locator('ytcp-uploads-file-picker input[type="file"], input[type="file"][name="Filedata"], input[type="file"]').first();
    await fileInput.waitFor({ state: 'attached', timeout: 15000 }).catch(() => {});

    let attachedDirectly = false;
    try {
      attachedDirectly = await attachFileViaCdp(page, absFilePath, log);
    } catch (err) {
      log(`Direct CDP file attach failed (${err.message}), trying fallback...`);
    }
    if (!attachedDirectly) {
      const selectFilesBtn = page.locator('#select-files-button button, #select-files-button, ytcp-uploads-file-picker button:has-text("Select files"), button:has-text("Select files")').filter({ visible: true }).first();
      await selectFilesBtn.waitFor({ state: 'visible', timeout: 15000 });
      const chooserPromise = page.waitForEvent('filechooser', { timeout: 15000 });
      await selectFilesBtn.click();
      const chooser = await chooserPromise;
      await chooser.setFiles(absFilePath);
    }
    await pause(2500);

    const titleBox = page.locator('#title-textarea #textbox, ytcp-social-suggestions-textbox[id="title-textarea"] div[contenteditable="true"]').first();
    await titleBox.waitFor({ state: 'visible', timeout: 60000 });
    await pause(1500);
    log(`Setting title: ${cleanTitle}`);
    await titleBox.click();
    await pause(400);
    await page.keyboard.press('Control+A').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await pause(300);
    await titleBox.fill(cleanTitle).catch(async () => {
      await page.keyboard.insertText(cleanTitle);
    });
    await pause(1500);

    if (cleanDesc) {
      const descBox = page.locator('#description-textarea #textbox, ytcp-social-suggestions-textbox[id="description-textarea"] div[contenteditable="true"]').first();
      if (await descBox.isVisible().catch(() => false)) {
        log('Setting description...');
        await descBox.click();
        await pause(400);
        await page.keyboard.press('Control+A').catch(() => {});
        await page.keyboard.press('Backspace').catch(() => {});
        await pause(300);
        await descBox.fill(cleanDesc).catch(async () => {
          await page.keyboard.insertText(cleanDesc);
        });
        await pause(1500);
      }
    }

    const notForKids = page.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').first();
    await notForKids.scrollIntoViewIfNeeded().catch(() => {});
    await pause(600);
    if (await notForKids.isVisible().catch(() => false)) {
      log('Selecting "No, it\'s not made for kids"...');
      await notForKids.click();
      await pause(1500);
    }

    const nextBtn = page.locator('#next-button button, #next-button').filter({ visible: true }).first();
    for (let step = 0; step < 3; step++) {
      await nextBtn.waitFor({ state: 'visible', timeout: 15000 });
      log(`Advancing upload wizard (Next ${step + 1}/3)...`);
      await nextBtn.click();
      await pause(2000);
    }

    const visRadio = page.locator(`tp-yt-paper-radio-button[name="${visName}"]`).first();
    await visRadio.waitFor({ state: 'visible', timeout: 15000 });
    log(`Selecting visibility (${visName})...`);
    await visRadio.click();
    await pause(2000);

    // Wait until the actual video file upload finishes (don't publish/leave while "Uploading X%" is still running)
    const uploadDeadline = Date.now() + 600000;
    let lastProgressLog = '';
    while (Date.now() < uploadDeadline) {
      const progressText = await page.locator('ytcp-video-upload-progress .progress-label, .progress-label').first()
        .innerText()
        .then(t => t.replace(/\s+/g, ' ').trim())
        .catch(() => '');
      if (progressText && progressText !== lastProgressLog) {
        log(`Upload status: ${progressText}`);
        lastProgressLog = progressText;
      }
      if (!progressText || !/\buploading\b/i.test(progressText)) {
        break;
      }
      await pause(2500);
    }

    // Wait for Save/Publish button to be enabled
    const doneBtn = page.locator('#done-button button, #done-button').filter({ visible: true }).first();
    await doneBtn.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(
      btn => btn && !btn.disabled && !btn.hasAttribute('disabled') && btn.getAttribute('aria-disabled') !== 'true',
      await doneBtn.elementHandle(),
      { timeout: 600000 }
    );
    await pause(1500);
    log(`Publishing video (${visName})...`);
    await doneBtn.click();

    // Wait for the post-publish confirmation dialog (NOT the sidebar preview URL which is already visible before clicking Publish)
    await page.locator('ytcp-video-share-dialog, ytcp-uploads-still-processing-dialog').first()
      .waitFor({ state: 'visible', timeout: 60000 })
      .catch(() => {});
    await pause(2000);

    const videoUrl = await page.locator('ytcp-video-share-dialog a[href*="youtu.be/"], ytcp-video-share-dialog a[href*="youtube.com/watch"], a[href*="youtu.be/"], a[href*="youtube.com/watch"]').first()
      .getAttribute('href')
      .catch(() => '');

    log(`YouTube Studio upload finished${videoUrl ? `: ${videoUrl}` : ''}. Keeping tab open for review.`);
    return { ok: true, videoUrl: videoUrl || targetStudioUrl, channelUrl: targetStudioUrl, visibility: visName.toLowerCase() };
  } finally {
    // Disconnect CDP without closing the YouTube Studio tab so the user can see the confirmation
    // and any background processing is never interrupted.
    await browser.close().catch(() => {});
  }
}
