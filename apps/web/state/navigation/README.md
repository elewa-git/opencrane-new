# Opening a page

A browser can move between conversations, settings and sign-in without a full
reload. Each address gets its own page, including its own check for unfinished
welcome setup.

## What it is responsible for

- End a page's private requests and connections when browser history changes.
- Check the next welcome step before opening a workspace address.
- Keep the current organisation menu permissions local to that page.

## Main files

[NavigationStore](navigation.store.ts) changes the page number used by Angular.
It keeps one number for the current page. A different number makes Angular
destroy the previous page and create a new one.

[AppPageStore](workspace/app-page.store.ts) holds one page's welcome check and
organisation menu. Leaving that page cancels the check. A reply that arrives
later cannot redirect the new page.

Personal settings, organisation settings, the assistant workspace and the conversation list have
separate [phone menus](phone-menu.store.ts). The settings and workspace menus close when
the sidebar becomes visible above 700 pixels. The list closes its menu when
the person chooses another section. Only the
[organisation menu](../organisation/organisation-shell.store.ts) needs to
check whether an administrator may still see the links.

[Personal pages](personal-pages.ts) match settings addresses to
[menu choices](personal-pages.types.ts) and check the return link from My tools before sending someone back to a conversation.

[Organisation pages](organisation/organisation-pages.ts) match nested addresses to menu
items. [Page names](organisation/organisation-pages.types.ts) keep the selected page and the
menu in step. The viewer's role and the read flags returned by
[Overview](../../src/app/features/organisation/overview/README.md) determine
which destinations appear in the menu.

## How it connects

The [website](../../src/app/README.md) matches the address to a screen.
For workspace links the [entry request](../onboarding/README.md#entry-after-sign-in)
checks the saved setup step. Someone waiting for a model after approving
their persona can still message a colleague directly.

## How to run or test it

Run the [menu tests](phone-menu.store.spec.ts), [organisation page tests](organisation/organisation-pages.spec.ts), [store tests](workspace/app-page.store.spec.ts) and
[page tests](../../src/app/app.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='../state/navigation/**/*.spec.ts' --include='src/app/app*.spec.ts'
```
