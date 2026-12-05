import type { Page } from 'playwright';

export async function approvePersona(page: Page): Promise<void> {
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/welcome/survey`);
  const name = page.locator('#survey-name');
  await name.fill('Sam');
  const continueButtonOptions = { name: 'Continue', exact: true };
  const continueButton = page.getByRole('button', continueButtonOptions);
  await continueButton.click();
  const work = page.locator('#survey-work');
  await work.fill('I prepare clear presentations.');
  await continueButton.click();
  const warmOptions = { name: 'Warm', exact: true };
  const warm = page.getByRole('radio', warmOptions);
  await warm.click();
  const briefOptions = { name: 'Brief', exact: true };
  const brief = page.getByRole('radio', briefOptions);
  await brief.click();
  await continueButton.click();
  const draftDocumentsOptions = { name: 'Draft documents', exact: true };
  const draftDocuments = page.getByRole('button', draftDocumentsOptions);
  await draftDocuments.click();
  const reviewOptions = { name: 'Review persona', exact: true };
  const review = page.getByRole('button', reviewOptions);
  await review.click();
  const savedPersonaOptions = { name: 'Review saved persona', exact: true };
  const savedPersona = page.getByRole('link', savedPersonaOptions);
  await savedPersona.click();
  const editOptions = { name: 'Edit', exact: true };
  const edit = page.getByRole('button', editOptions);
  await edit.click();
  const persona = 'Your name is Aster. Be clear, honest and useful. '
    + 'Use your name in introductions and in the files you make.';
  const personaFieldOptions = { name: 'Persona', exact: true };
  const personaField = page.getByRole('textbox', personaFieldOptions);
  await personaField.fill(persona);
  const saveOptions = { name: 'Save as new revision', exact: true };
  const save = page.getByRole('button', saveOptions);
  await save.click();
  const approveOptions = { name: 'Approve this version', exact: true };
  const approve = page.getByRole('button', approveOptions);
  await approve.click();
  const approvedOptions = { exact: true };
  const approved = page.getByText('Approved revision r2', approvedOptions);
  await approved.waitFor();
}

