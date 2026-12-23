export { computerActivity } from './lifecycle/computer-activity.ts';
export { captureDesktop } from './viewing/capture.ts';
export { desktopStream, viewerStream, writerStream } from './viewing/rfb.ts';
export {
  grantWriter,
  renewWriter,
  returnWriter,
  endWriter,
  WriterSlot,
  writerProxyInstanceId,
} from './viewing/control/writer-lease.ts';
