import type { Browser } from 'playwright';

export type JourneyBrowser = {
  browser: Pick<Browser, 'close'>;
};

export async function disposeJourneyBrowser(session: JourneyBrowser | undefined) {
  // Leave logout checks to a successful journey; close the browser after a failure.
  await session?.browser.close();
}
