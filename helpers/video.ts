import fs from 'fs';
import path from 'path';
import type { TestInfo } from '@playwright/test';

export function labelVideo(testInfo: TestInfo, journeyId: string): void {
  const recordedVideo = testInfo.attachments.find(
    (attachment) => attachment.name === 'video' && typeof attachment.path === 'string'
  );
  if (!recordedVideo?.path || !fs.existsSync(recordedVideo.path)) return;

  const date = new Date().toISOString().slice(0, 10);
  const safeTitle = testInfo.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'test';
  const dest = path.join('test-results', 'videos', `${journeyId}-${safeTitle}-${date}.webm`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(recordedVideo.path, dest);

  testInfo.attachments.push({
    name: `${journeyId}-video`,
    contentType: 'video/webm',
    path: dest,
  });
}
