# File preview

Open an image, PDF or text file from a conversation. A screenshot can also
show which computer captured it and where the file was saved.

## What it is responsible for

Display plain text, an image or a local PDF in the dialog. Offer a download
only when the workspace allows it. Give the member a way to retry a failed
read or ask for a fresh access check.

## Main files

[The preview dialog](file-preview.component.ts) permits only a local PDF
in the embedded viewer. Its [template](file-preview.component.html) shows
the file and any recovery action supplied by the store.

## How it connects

[Chat](../../conversations/workspace/README.md) supplies the file and handles requests to
check access again. The [file store](../../../../../state/files/README.md)
limits the read to 20 MiB and releases local copies. The
[file route](../../../../../../server/src/files/README.md) checks permission
before returning bytes. The dialog uses the
[shared controls](../../../elements/README.md) for keyboard access and focus.

## How to run or test it

Run the [preview tests](file-preview.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/files/preview/*.spec.ts'
```
