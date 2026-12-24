/** @file Apply the shared paper background, folded corner and completion effects. */

import { Directive, ElementRef, inject, input, type OnChanges, type SimpleChanges } from '@angular/core';

/** Use textured paper on the main page and a plain finish inside panels. */
const PaperFinish = {
  Main: 'main',
  Plain: 'plain',
} as const;

type PaperFinish = typeof PaperFinish[keyof typeof PaperFinish];

/** Choose the background for a page or panel. */
@Directive({
  selector: '[ocPaperSurface]',
  host: { '[class.oc-rice]': 'ocPaperSurface() === main' },
})
export class PaperSurface
{
  protected readonly main = PaperFinish.Main;
  /** Use the textured background for a main page and plain paper for a panel. */
  readonly ocPaperSurface = input<PaperFinish>(PaperFinish.Plain);
}

/** Show a folded corner on the selected element. */
@Directive({
  selector: '[ocDogEar]',
  host: { '[class.oc-dogear]': 'ocDogEar()' },
})
export class DogEar
{
  /** Show the folded corner when the current page requests it. */
  readonly ocDogEar = input(true);
}

/** Draw the crease only when the step changes from incomplete to complete. */
@Directive({
  selector: '[ocCrease]',
  host: { class: 'oc-crease' },
})
export class Crease implements OnChanges
{
  /** Mark a newly completed step while keeping restored completions still. */
  readonly ocCrease = input(false);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Animate a new completion once and keep previously saved work still. */
  ngOnChanges(changes: SimpleChanges): void
{
    const completion = changes['ocCrease'];
    if (!completion)
      return;
    // Do not animate restored content. Draw the crease only for a new completion.
    const isNewCompletion = !completion.firstChange
      && completion.previousValue === false && completion.currentValue === true;
    this.element.nativeElement.classList.toggle('oc-crease-complete', isNewCompletion);
  }
}
