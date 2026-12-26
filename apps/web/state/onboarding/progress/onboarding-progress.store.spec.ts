import { progressSchema } from '@opencrane/protocol-agents-onboarding/progress';
import { OnboardingProgressStore } from './onboarding-progress.store';

const survey = { generation: 1, position: 0, nextStep: 1, steps: [] };
const progress = { state: 'not_started', survey };

function restoreRequests() {
  vi.restoreAllMocks();
}

afterEach(restoreRequests);

async function loadProgress() {
  const request = new AbortController();
  const store = new OnboardingProgressStore(progressSchema);
  const read = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(progress));
  await store.refresh(request.signal);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith('/api/onboarding', { cache: 'no-store', signal: request.signal });
  expect(store.progress()).toEqual(progress);
  expect(store.progress).not.toHaveProperty('set');
  expect(store.progress).not.toHaveProperty('update');
  store.clear();
  expect(store.progress()).toBeNull();
}

async function ignoreClosedRequest() {
  const request = new AbortController();
  const store = new OnboardingProgressStore(progressSchema);
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(progress));
  const loading = store.refresh(request.signal);
  request.abort();
  await loading;
  expect(store.progress()).toBeNull();
}

async function rejectBadProgress() {
  const request = new AbortController();
  const store = new OnboardingProgressStore(progressSchema);
  const invalid = { state: 'survey', survey: { ...survey, generation: 0 } };
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(invalid));
  await expect(store.refresh(request.signal)).rejects.toThrow();
  expect(store.progress()).toBeNull();
}

it('publishes only checked progress and clears it when access ends', loadProgress);
it('ignores a late reply to a cancelled progress request', ignoreClosedRequest);
it('keeps invalid progress out of the form', rejectBadProgress);
