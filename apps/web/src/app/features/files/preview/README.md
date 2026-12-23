# File preview

Open an image, PDF or text file from a conversation. A screenshot can also
show which computer captured it and where the file was saved.

## What it is responsible for

Stop reading after 20 MiB. Display text as text and leave SVG images on
the server's protected route. Release temporary browser URLs on retry or close.
Only offer a download if the workspace allows it.

## Main files

[The preview dialog](file-preview.component.ts) chooses a viewer or explains
why the member cannot open the file.

## How it connects

[Chat](../../../chat/README.md) supplies the file and handles requests to
check access again. The [file route](../../../../../../server/src/files/README.md)
checks permission before returning bytes. The dialog uses the
[shared controls](../../../ui/README.md) for keyboard access and focus.

## How to run or test it

Run the [preview tests](file-preview.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/files/preview/*.spec.ts'
```
