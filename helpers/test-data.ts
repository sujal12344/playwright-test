import type { Page } from '@playwright/test';
import { supabase } from './assert-db';

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export async function createTestProject(
  page: Page,
  opts: { name?: string } = {}
): Promise<{ projectId: string; name: string }> {
  const name = opts.name ?? `test-project-${uid()}`;
  await page.goto('/hub');
  await page.getByTestId('create-project-btn').click();
  await page.getByPlaceholder(/project name/i).fill(name);
  await page.getByRole('button', { name: /create/i }).click();
  await page.waitForURL(/hub\/project\//);
  const url = page.url();
  const projectId = url.split('/project/')[1].split('/')[0].split('?')[0];
  return { projectId, name };
}

export async function deleteProject(projectId: string): Promise<void> {
  await supabase.from('atnm_user_projects_v1').delete().eq('id', projectId);
}

export async function cleanupTestProjects(namePrefix: string): Promise<void> {
  await supabase.from('atnm_user_projects_v1').delete().like('name', `${namePrefix}%`);
}
