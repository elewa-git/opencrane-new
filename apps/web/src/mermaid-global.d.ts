/** @file Declare the diagram renderer provided by the sandbox’s local script. */

/** Expose the library before the sandbox receives a drawing request. */
interface Window {
  /** Render the supplied diagram inside the sandbox. */
  mermaid: import('mermaid').Mermaid;
}
