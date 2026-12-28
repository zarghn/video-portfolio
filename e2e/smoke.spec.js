import { expect, test } from '@playwright/test';

test('the room and the contact card load', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas').first()).toBeVisible();

  const contact = page.getByRole('navigation', { name: 'Contact' });
  await expect(contact).toBeVisible();
  await expect(contact.getByRole('link', { name: /Zahraghorbanian204@gmail\.com/ })).toHaveAttribute(
    'href',
    'mailto:Zahraghorbanian204@gmail.com',
  );
  await expect(contact.getByRole('link', { name: /\+989058104747/ })).toHaveAttribute('href', 'tel:+989058104747');
});
