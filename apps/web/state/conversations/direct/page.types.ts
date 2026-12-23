/** Track page access separately from the last successful read. */
export type PageState = 'loading' | 'ready' | 'failed' | 'not_found' | 'access_changed';

/** Describe each independent read of the conversation list or transcript. */
export type ReadState = 'idle' | 'loading' | 'ready' | 'failed';
