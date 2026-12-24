/** @file Present package checks and return focus to the image field when the admin edits it. */
import {
  afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, Injector, output,
  viewChild, type OnDestroy,
} from '@angular/core';
import { HostedInstallStore } from '../../../../../../state/tools/installation/hosted-install.store';
import {
  AdmissionStatus, InstallPhase, PackagePlatform,
} from '../../../../../../state/tools/installation/installation.types';

/** Keep the selected package visible while its checks run. */
@Component({
  selector: 'oc-hosted-install',
  templateUrl: './hosted-install.component.html',
  styleUrl: './hosted-install.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HostedInstallComponent implements OnDestroy
{
  private readonly injector = inject(Injector);
  private readonly imageField = viewChild<ElementRef<HTMLInputElement>>('imageField');
  /** Keep the parent from changing sources during a submission. */
  readonly started = output<void>();
  /** Ask the parent to restore the form for a different package. */
  readonly editing = output<void>();
  protected readonly phase = InstallPhase;
  protected readonly platform = PackagePlatform;
  protected readonly admissionStatus = AdmissionStatus;
  protected readonly store = new HostedInstallStore(
    this.beginChecks.bind(this), this.returnToForm.bind(this),
  );

  /** Stop the expiry timer when the person leaves the form. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Keep the form open while the server checks the package. */
  protected async submit(event: Event): Promise<void>
  {
    event.preventDefault();
    await this.store.submit();
  }

  /** Keep the source fixed while the server checks the selected image. */
  private beginChecks(): void
  {
    this.started.emit();
  }

  /** Focus the new image field once the parent restores the form. */
  private returnToForm(): void
  {
    this.editing.emit();
    afterNextRender(this.focusImageField.bind(this), { injector: this.injector });
  }

  /** Focus the image reference only while another version can be entered. */
  private focusImageField(): void
  {
    if (this.store.phase() !== InstallPhase.Draft)
      return;
    const image = this.imageField();
    image?.nativeElement.focus();
  }
}
