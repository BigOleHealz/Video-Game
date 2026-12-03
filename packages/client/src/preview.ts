/** Whether the page is the lobby-only preview (`/preview`), which shows the home screen without a way into the game. */
export function isPreviewPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === '/preview';
}
