import { TestBed } from '@angular/core/testing';
import { AddFlowStepsComponent } from './add-flow-steps.component';

it('marks the current step without showing an unavailable connection step', () => {
  const fixture = TestBed.createComponent(AddFlowStepsComponent);
  fixture.componentRef.setInput('current', 3);
  fixture.detectChanges();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Expected steps element');
  const currentStep = root.querySelector('[aria-current="step"]');
  expect(currentStep?.textContent).toContain('Tools & access');
  expect(root.textContent).not.toContain('Connection');
  expect(root.textContent).toContain('Publish');
  expect(root.querySelectorAll('li').length).toBe(4);
  expect(root.textContent).not.toContain('Not available yet');
  expect(root.textContent).not.toMatch(/[✓✔]/u);
});

it('shows the current step and four decorative bars on a phone', () => {
  const fixture = TestBed.createComponent(AddFlowStepsComponent);
  fixture.componentRef.setInput('current', 3);
  fixture.detectChanges();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Expected steps element');
  expect(root.querySelector('.phone-step')?.textContent?.trim())
    .toBe('Step 3 of 4 · Tools & access');
  expect(root.querySelectorAll('.phone-bars span')).toHaveLength(4);
  expect(root.querySelector('.phone-bars')?.getAttribute('aria-hidden')).toBe('true');
});
