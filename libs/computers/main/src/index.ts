export {
  computerActivity,
  field,
  history,
  lifecycleHandlers,
  resumeComputer,
  suspendComputer,
  suspendPersonalComputers,
  watchComputers,
  type ComputerState,
  type ComputerWatchOptions,
  type CredentialSink,
} from '@opencrane/computers-lifecycle';
export {
  captureDesktop,
  desktopStream,
  viewerStream,
  writerStream,
  grantWriter,
  renewWriter,
  returnWriter,
  endWriter,
  WriterSlot,
  writerProxyInstanceId,
} from '@opencrane/computers-viewing';
export type {
  LiveViewOptions, ViewAccessOptions, DesktopTiming, StopInput, StopExecution,
} from '@opencrane/computers-viewing';
