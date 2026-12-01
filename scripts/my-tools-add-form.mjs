export async function newToolAddress(page) {
  const address = page.getByLabel('Server URL', { exact: true });
  if (await address.isEnabled()) {
    return address;
  }
  const another = page.getByRole('button', { name: 'Add another server', exact: true });
  if (!await another.isVisible()) {
    const check = page.getByRole('button', { name: 'Check status', exact: true });
    await check.click();
  }
  // Start a separate registration after the earlier discovery has been restored.
  await another.click();
  return address;
}
