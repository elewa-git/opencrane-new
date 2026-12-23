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
