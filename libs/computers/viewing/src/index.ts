export { captureDesktop } from './capture.ts';
export { desktopStream, viewerStream, writerStream } from './rfb.ts';
export {
  grantWriter,
  renewWriter,
  returnWriter,
  endWriter,
  WriterSlot,
  writerProxyInstanceId,
} from './control/writer-lease.ts';
export type { LiveViewOptions, ViewAccessOptions, DesktopTiming } from './options.ts';
export type { StopInput, StopExecution } from './control/options.types.ts';
export { timeStage } from './view-timing.ts';
