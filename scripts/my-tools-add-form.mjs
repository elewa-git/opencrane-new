export async function newToolAddress(page) {
  const address = page.getByLabel('Server URL', { exact: true });
  if (await address.isEnabled()) return address;
  await page.getByRole('button', { name: 'Check status', exact: true }).click();
  return address;
}
