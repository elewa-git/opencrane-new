import type { Browser } from 'playwright';

export type JourneyBrowser = {
  browser: Pick<Browser, 'close'>;
  close(): Promise<void>;
};

export async function disposeJourneyBrowser(session: JourneyBrowser | undefined) {
  await session?.close();
}
